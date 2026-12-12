// 暗号化の設定。合言葉や鍵そのものは、ここには来ない。
const CHECK_RE = /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,200}$/;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s });

async function read(env) {
  let salt = await env.DB.prepare("SELECT v FROM meta WHERE k = 'salt'").first();
  if (!salt) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    const v = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await env.DB.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('salt', ?)").bind(v).run(); // 同時に来ても先勝ち
    salt = await env.DB.prepare("SELECT v FROM meta WHERE k = 'salt'").first();
  }
  const check = await env.DB.prepare("SELECT v FROM meta WHERE k = 'check'").first();
  return { salt: salt.v, check: check ? check.v : null };
}

export async function onRequestGet({ env }) { return json(await read(env)); }

// 初回の合言葉設定：確認用の文を1回だけ登録できる（登録済みなら上書きしない）
export async function onRequestPut({ request, env, data }) {
  let body;
  try { body = JSON.parse(await request.text()); } catch (e) { return json({ error: 'bad json' }, 400); }
  if (!body || typeof body.check !== 'string' || !CHECK_RE.test(body.check)) return json({ error: 'bad request' }, 400);
  await read(env);
  const r = await env.DB.prepare("INSERT OR IGNORE INTO meta (k, v) VALUES ('check', ?)").bind(body.check).run();
  if (r.meta && r.meta.changes === 1) {
    await env.DB.prepare('INSERT INTO audit (at, who, action, case_id) VALUES (?, ?, ?, ?)')
      .bind(new Date().toISOString(), data.user.email, 'set-passphrase', '-').run();
  }
  return json(await read(env));
}
