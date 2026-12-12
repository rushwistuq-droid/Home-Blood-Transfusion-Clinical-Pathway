// 不要なデータは持たない：削除から30日たった症例と、RETENTION_DAYS（既定180日）更新がない症例は完全に消す。
// （操作記録 audit には患者情報がないので残る）
const DAY = 86400e3;

export async function onRequestGet({ env }) {
  const keep = Math.max(30, parseInt(env.RETENTION_DAYS, 10) || 180);
  const now = Date.now();
  await env.DB.prepare('DELETE FROM cases WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(new Date(now - 30 * DAY).toISOString()).run();
  await env.DB.prepare('DELETE FROM cases WHERE updated_at < ?').bind(new Date(now - keep * DAY).toISOString()).run();

  const { results } = await env.DB.prepare(
    'SELECT id, data, rev FROM cases WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500'
  ).all();
  const cases = results.map((r) => ({ id: r.id, rev: r.rev, ...JSON.parse(r.data) }));
  return new Response(JSON.stringify({ cases }));
}
