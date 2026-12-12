// 症例データの検証（サーバー側。画面側の検証は信用しない）
// 患者ID・輸血日などは暗号文（enc）としてだけ受け取る。サーバーは中身を読めない。
const ID_RE = /^c[0-9a-z]{6,40}$/;
const CHECK_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ENC_RE = /^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,3000}$/;

export const validId = (id) => typeof id === 'string' && ID_RE.test(id);

// 失敗時は null。成功時は保存してよい形（{ enc, checks }）。
export function cleanCase(c) {
  if (!c || typeof c !== 'object') return null;
  if (typeof c.enc !== 'string' || !ENC_RE.test(c.enc)) return null;   // 平文は受け付けない
  if (!c.checks || typeof c.checks !== 'object' || Array.isArray(c.checks)) return null;
  const keys = Object.keys(c.checks);
  if (keys.length > 200) return null;
  const checks = {};
  for (const k of keys) {
    if (!CHECK_KEY_RE.test(k) || !c.checks[k] || typeof c.checks[k] !== 'object') return null;
    checks[k] = {};
  }
  return { enc: c.enc, checks };
}

// チェックの「誰が・いつ」はサーバーが決める。
// すでに保存されているチェックはそのまま残し、新しく付いたものだけ今のログイン者と時刻を入れる。
export function stampChecks(newChecks, oldChecks, email, nowIso) {
  const out = {};
  for (const k of Object.keys(newChecks)) {
    out[k] = oldChecks && oldChecks[k] ? oldChecks[k] : { by: email, at: nowIso };
  }
  return out;
}
