// /api/* すべての入口：認証 → 書き換え要求の確認 → 共通ヘッダ
import { verifyAccessJwt } from '../_lib/auth.js';

const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Type': 'application/json; charset=utf-8'
};
const deny = (status, msg) => new Response(JSON.stringify({ error: msg }), { status, headers: HEADERS });

export async function onRequest(context) {
  const { request, env } = context;
  let user;
  try {
    user = await verifyAccessJwt(request.headers.get('Cf-Access-Jwt-Assertion'), env);
  } catch (e) {
    return deny(401, 'unauthorized');
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    // 他サイトからの書き換え（CSRF）対策：独自ヘッダ必須（他サイトは事前確認なしに付けられない）＋ Origin が同じサイト
    if (request.headers.get('X-Requested-With') !== 'htx') return deny(403, 'forbidden');
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return deny(403, 'forbidden');
    const ct = request.headers.get('Content-Type') || '';
    if (request.method !== 'DELETE' && !ct.startsWith('application/json')) return deny(415, 'json only');
  }

  context.data.user = user;
  const res = await context.next();
  const out = new Response(res.body, res);
  for (const k in HEADERS) out.headers.set(k, HEADERS[k]);
  return out;
}
