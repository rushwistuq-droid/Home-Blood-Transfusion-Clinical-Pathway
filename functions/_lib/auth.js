// Cloudflare Access が付ける JWT（Cf-Access-Jwt-Assertion）を自分で検証する。
// Access を外してしまった・設定を誤った場合でも、トークンが無ければデータを返さない（多重防御）。

const enc = new TextEncoder();
let jwksCache = { at: 0, team: '', keys: null };

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64urlJson(s) { return JSON.parse(new TextDecoder().decode(b64urlToBytes(s))); }

async function getJwks(team, fetchImpl) {
  const now = Date.now();
  if (jwksCache.keys && jwksCache.team === team && now - jwksCache.at < 3600e3) return jwksCache.keys;
  const res = await fetchImpl('https://' + team + '/cdn-cgi/access/certs');
  if (!res.ok) throw new Error('jwks fetch failed');
  const j = await res.json();
  jwksCache = { at: now, team, keys: j.keys || [] };
  return jwksCache.keys;
}

// 戻り値: { email } / 失敗時は例外
export async function verifyAccessJwt(token, env, fetchImpl = fetch, nowMs = Date.now()) {
  const team = env.ACCESS_TEAM_DOMAIN;   // 例: example.cloudflareaccess.com
  const aud = env.ACCESS_AUD;
  const domain = (env.ALLOWED_EMAIL_DOMAIN || '').toLowerCase();
  if (!team || !aud || !domain) throw new Error('auth not configured'); // 未設定なら閉じる
  if (!token) throw new Error('no token');
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('bad alg');

  let keys = await getJwks(team, fetchImpl);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { jwksCache.at = 0; keys = await getJwks(team, fetchImpl); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), enc.encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad signature');

  const nowS = Math.floor(nowMs / 1000);
  if (payload.iss !== 'https://' + team) throw new Error('bad iss');
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (auds.indexOf(aud) < 0) throw new Error('bad aud');
  if (typeof payload.exp !== 'number' || payload.exp < nowS) throw new Error('expired');
  if (typeof payload.nbf === 'number' && payload.nbf > nowS + 60) throw new Error('not yet valid');
  const email = String(payload.email || '').toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error('no email');
  if (email.split('@')[1] !== domain) throw new Error('domain not allowed'); // 念のためコード側でもドメインを確認
  return { email };
}

export function _resetJwksCache() { jwksCache = { at: 0, team: '', keys: null }; }
