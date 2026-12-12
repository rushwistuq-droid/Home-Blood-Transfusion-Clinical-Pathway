// 実行: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import * as meta from '../functions/api/meta.js';
import '../public/js/crypto.js';
import { verifyAccessJwt, _resetJwksCache } from '../functions/_lib/auth.js';
import { onRequest as mw } from '../functions/api/_middleware.js';
import * as list from '../functions/api/cases/index.js';
import * as one from '../functions/api/cases/[id].js';

const TEAM = 'clinic.cloudflareaccess.com', AUD = 'aud123';
const b64 = (b) => Buffer.from(b).toString('base64url');
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
const fakeFetch = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
globalThis.fetch = fakeFetch;

async function token(over = {}, key = kp.privateKey) {
  const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' }));
  const p = b64(JSON.stringify({ iss: 'https://' + TEAM, aud: [AUD], email: 'Sato@wakasaclinic.com', exp: Math.floor(Date.now() / 1000) + 600, ...over }));
  const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(h + '.' + p))).toString('base64url');
  return h + '.' + p + '.' + sig;
}
const env0 = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_EMAIL_DOMAIN: 'wakasaclinic.com' };

function fakeDb() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_init.sql', '0002_meta.sql']) db.exec(readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8'));
  const prep = (sql) => { let args = []; const st = db.prepare(sql); const o = {
    bind(...a) { args = a; return o; },
    async first() { return st.get(...args) || null; },
    async all() { return { results: st.all(...args) }; },
    async run() { const r = st.run(...args); return { meta: { changes: Number(r.changes) } }; },
    _run() { return st.run(...args); } }; return o; };
  return { prepare: prep, batch: async (arr) => { arr.forEach((s) => s._run()); return []; }, raw: db };
}

// 実際の入口（ミドルウェア→各ハンドラ）を通して呼ぶ
async function call(env, method, path, { body, tok, headers = {} } = {}) {
  const hdr = { ...headers };
  if (tok) hdr['Cf-Access-Jwt-Assertion'] = tok;
  if (method !== 'GET') { hdr['X-Requested-With'] = hdr['X-Requested-With'] ?? 'htx'; if (body !== undefined) hdr['Content-Type'] = 'application/json'; }
  const request = new Request('https://app.example' + path, { method, headers: hdr, body: body === undefined ? undefined : JSON.stringify(body) });
  const parts = path.split('/');
  const params = { id: parts[3] };
  const handler = parts[2] === 'meta' ? (method === 'PUT' ? meta.onRequestPut : meta.onRequestGet)
    : parts.length > 3 ? (method === 'PUT' ? one.onRequestPut : one.onRequestDelete) : list.onRequestGet;
  const context = { request, env, params, data: {}, next: async () => handler({ request, env, params, data: context.data }) };
  const res = await mw(context);
  return { status: res.status, json: await res.json() };
}
const ENC = 'v1.AAAAAAAAAAAAAAAA.' + 'B'.repeat(40);
const C = { enc: ENC, checks: {} };

test('JWT: 正しいものは通り、偽造・期限切れ・別ドメイン・aud違いは拒否', async () => {
  _resetJwksCache();
  assert.equal((await verifyAccessJwt(await token(), env0)).email, 'sato@wakasaclinic.com');
  const other = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign']);
  await assert.rejects(verifyAccessJwt(await token({}, other.privateKey), env0), /signature/);
  await assert.rejects(verifyAccessJwt(await token({ exp: 1 }), env0), /expired/);
  await assert.rejects(verifyAccessJwt(await token({ email: 'x@gmail.com' }), env0), /domain/);
  await assert.rejects(verifyAccessJwt(await token({ email: 'x@wakasaclinic.com.evil.com' }), env0), /domain/);
  await assert.rejects(verifyAccessJwt(await token({ aud: ['zzz'] }), env0), /aud/);
  await assert.rejects(verifyAccessJwt(await token({ iss: 'https://evil.cloudflareaccess.com' }), env0), /iss/);
  await assert.rejects(verifyAccessJwt('', env0), /no token/);
  await assert.rejects(verifyAccessJwt(await token(), { ...env0, ACCESS_AUD: '' }), /not configured/); // 未設定は閉じる
  const t = (await token()).split('.'); // alg=none 偽装
  const none = b64(JSON.stringify({ alg: 'none', kid: 'k1' })) + '.' + t[1] + '.';
  await assert.rejects(verifyAccessJwt(none, env0), /alg/);
});

test('API: トークン無しは401。データは一切返らない', async () => {
  const env = { ...env0, DB: fakeDb() };
  assert.equal((await call(env, 'GET', '/api/cases')).status, 401);
  assert.equal((await call(env, 'PUT', '/api/cases/cabc1234', { body: { rev: 0, case: C } })).status, 401);
});

test('API: 新規→更新→競合→削除、誰がチェックしたかはサーバーが決める', async () => {
  const env = { ...env0, DB: fakeDb() };
  const a = await token({ email: 'sato@wakasaclinic.com' }), b = await token({ email: 'ito@wakasaclinic.com' });
  let r = await call(env, 'PUT', '/api/cases/cabc1234', { tok: a, body: { rev: 0, case: { ...C, checks: { t1: { by: 'なりすまし', at: '2000-01-01' } } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.case.checks.t1.by, 'sato@wakasaclinic.com'); // 送られた by は無視される
  const at1 = r.json.case.checks.t1.at;
  // 別の人が更新（既存チェックの記録は保たれ、新しいチェックだけ自分の名前）
  r = await call(env, 'PUT', '/api/cases/cabc1234', { tok: b, body: { rev: 1, case: { ...C, checks: { t1: {}, t2: {} } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.case.checks.t1.by, 'sato@wakasaclinic.com');
  assert.equal(r.json.case.checks.t1.at, at1);
  assert.equal(r.json.case.checks.t2.by, 'ito@wakasaclinic.com');
  // 古い版での上書きは409
  r = await call(env, 'PUT', '/api/cases/cabc1234', { tok: a, body: { rev: 1, case: C } });
  assert.equal(r.status, 409); assert.equal(r.json.case.rev, 2);
  // 一覧
  r = await call(env, 'GET', '/api/cases', { tok: a });
  assert.equal(r.json.cases.length, 1);
  // 削除は印だけ。操作記録に残り、患者IDは入らない
  assert.equal((await call(env, 'DELETE', '/api/cases/cabc1234', { tok: a })).status, 200);
  assert.equal((await call(env, 'GET', '/api/cases', { tok: a })).json.cases.length, 0);
  const audit = env.DB.raw.prepare('SELECT who, action, case_id FROM audit ORDER BY seq').all();
  assert.deepEqual(audit.map((x) => x.action), ['create', 'update', 'delete']);
  assert.ok(!JSON.stringify(audit).includes(ENC));
  assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM cases').get().n, 1); // 消えていない
});

test('API: 不正な入力・CSRFは拒否', async () => {
  const env = { ...env0, DB: fakeDb() };
  const a = await token();
  const bad = [
    { rev: 0, case: { patient: '7788', txDate: '2026-12-18', kind: 'first', units: '2', checks: {} } }, // 平文は受け付けない
    { rev: 0, case: { ...C, enc: 'v1.short.x' } },
    { rev: 0, case: { ...C, enc: 'v2.AAAAAAAAAAAAAAAA.' + 'B'.repeat(40) } },
    { rev: 0, case: { ...C, checks: { 'a b': {} } } },
    { rev: -1, case: C }
  ];
  for (const body of bad) assert.equal((await call(env, 'PUT', '/api/cases/cabc1234', { tok: a, body })).status, 400);
  assert.equal((await call(env, 'PUT', '/api/cases/bad!id', { tok: a, body: { rev: 0, case: C } })).status, 400);
  assert.equal((await call(env, 'PUT', '/api/cases/cabc1234', { tok: a, body: { rev: 0, case: C }, headers: { 'X-Requested-With': '' } })).status, 403);
  assert.equal((await call(env, 'PUT', '/api/cases/cabc1234', { tok: a, body: { rev: 0, case: C }, headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM cases').get().n, 0);
});

test('サーバーに保存されるのは暗号文だけ（平文の患者IDは入らない）', async () => {
  const { HTXCrypto } = globalThis;
  const env = { ...env0, DB: fakeDb() };
  const a = await token();
  const salt = (await call(env, 'GET', '/api/meta', { tok: a })).json.salt;
  const key = await HTXCrypto.deriveKey('ただしい合言葉です-1234', salt);
  const enc = await HTXCrypto.encrypt(key, { patient: '7788', txDate: '2026-12-18', kind: 'first', units: '2' }, 'cabc9999');
  assert.equal((await call(env, 'PUT', '/api/cases/cabc9999', { tok: a, body: { rev: 0, case: { enc, checks: {} } } })).status, 200);
  const raw = JSON.stringify(env.DB.raw.prepare('SELECT * FROM cases').all()) + JSON.stringify(env.DB.raw.prepare('SELECT * FROM audit').all());
  assert.ok(!raw.includes('7788') && !raw.includes('2026-12-18'));
  const got = (await call(env, 'GET', '/api/cases', { tok: a })).json.cases[0];
  assert.deepEqual(await HTXCrypto.decrypt(key, got.enc, got.id), { patient: '7788', txDate: '2026-12-18', kind: 'first', units: '2' });
});

test('暗号：違う合言葉・すり替え・改ざんは復号できない', async () => {
  const { HTXCrypto } = globalThis;
  const salt = 'AAAAAAAAAAAAAAAAAAAAAA';
  const k1 = await HTXCrypto.deriveKey('ただしい合言葉です-1234', salt);
  const k2 = await HTXCrypto.deriveKey('ちがう合言葉です-5678', salt);
  const enc = await HTXCrypto.encrypt(k1, { patient: '7788' }, 'cA');
  assert.deepEqual(await HTXCrypto.decrypt(k1, enc, 'cA'), { patient: '7788' });
  await assert.rejects(HTXCrypto.decrypt(k2, enc, 'cA'));          // 違う鍵
  await assert.rejects(HTXCrypto.decrypt(k1, enc, 'cB'));          // 別の症例にすり替え
  const p = enc.split('.'); p[2] = (p[2][0] === 'A' ? 'B' : 'A') + p[2].slice(1);
  await assert.rejects(HTXCrypto.decrypt(k1, p.join('.'), 'cA'));  // 改ざん
  assert.notEqual(enc, await HTXCrypto.encrypt(k1, { patient: '7788' }, 'cA')); // 毎回ちがう暗号文
  const chk = await HTXCrypto.makeCheck(k1);
  assert.equal(await HTXCrypto.verifyCheck(k1, chk), true);
  assert.equal(await HTXCrypto.verifyCheck(k2, chk), false);
});

test('合言葉の確認用データは最初の1回だけ登録できる（上書き不可）', async () => {
  const env = { ...env0, DB: fakeDb() };
  const a = await token();
  const m0 = (await call(env, 'GET', '/api/meta', { tok: a })).json;
  assert.equal(m0.check, null); assert.ok(m0.salt.length >= 20);
  const c1 = 'v1.AAAAAAAAAAAAAAAA.' + 'C'.repeat(40), c2 = 'v1.AAAAAAAAAAAAAAAA.' + 'D'.repeat(40);
  assert.equal((await call(env, 'PUT', '/api/meta', { tok: a, body: { check: c1 } })).json.check, c1);
  assert.equal((await call(env, 'PUT', '/api/meta', { tok: a, body: { check: c2 } })).json.check, c1); // 先勝ち
  assert.equal((await call(env, 'GET', '/api/meta', { tok: a })).json.salt, m0.salt);               // salt は変わらない
  assert.equal((await call(env, 'PUT', '/api/meta', { tok: a, body: { check: 'zzz' } })).status, 400);
  assert.equal((await call(env, 'GET', '/api/meta')).status, 401);
});

test('古いデータは自動で完全に消える（削除後30日／無更新180日）', async () => {
  const env = { ...env0, DB: fakeDb() };
  const a = await token();
  const old = (d) => new Date(Date.now() - d * 86400e3).toISOString();
  const ins = env.DB.raw.prepare('INSERT INTO cases (id, data, rev, updated_at, updated_by, deleted_at) VALUES (?, ?, 1, ?, ?, ?)');
  const data = JSON.stringify({ enc: ENC, checks: {} });
  ins.run('cfresh01', data, old(1), 'x', null);
  ins.run('cstale01', data, old(200), 'x', null);          // 180日超 → 消える
  ins.run('cdel0001', data, old(5), 'x', old(10));         // 削除10日 → まだ残る（戻せる）
  ins.run('cdel0002', data, old(5), 'x', old(40));         // 削除40日 → 消える
  const r = await call(env, 'GET', '/api/cases', { tok: a });
  assert.deepEqual(r.json.cases.map((c) => c.id), ['cfresh01']);
  assert.deepEqual(env.DB.raw.prepare('SELECT id FROM cases ORDER BY id').all().map((x) => x.id), ['cdel0001', 'cfresh01']);
});
