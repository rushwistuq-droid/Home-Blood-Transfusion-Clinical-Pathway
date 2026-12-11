export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    'SELECT id, data, rev FROM cases WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 500'
  ).all();
  const cases = results.map((r) => ({ id: r.id, rev: r.rev, ...JSON.parse(r.data) }));
  return new Response(JSON.stringify({ cases }));
}
