// 症例データの検証（サーバー側。画面側の検証は信用しない）
const ID_RE = /^c[0-9a-z]{6,40}$/;
const CHECK_KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const validId = (id) => typeof id === 'string' && ID_RE.test(id);

// 失敗時は null。成功時は保存してよい形に整えたオブジェクト。
export function cleanCase(c) {
  if (!c || typeof c !== 'object') return null;
  const patient = typeof c.patient === 'string' ? c.patient.trim() : '';
  if (patient.length > 40) return null;
  const txDate = typeof c.txDate === 'string' ? c.txDate : '';
  if (txDate && !DATE_RE.test(txDate)) return null;
  if (c.kind !== 'first' && c.kind !== 'repeat') return null;
  if (!['1', '2', '3', '4'].includes(String(c.units))) return null;
  if (!c.checks || typeof c.checks !== 'object' || Array.isArray(c.checks)) return null;
  const keys = Object.keys(c.checks);
  if (keys.length > 200) return null;
  const checks = {};
  for (const k of keys) {
    if (!CHECK_KEY_RE.test(k) || !c.checks[k] || typeof c.checks[k] !== 'object') return null;
    checks[k] = {};
  }
  return { patient, txDate, kind: c.kind, units: String(c.units), checks };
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
