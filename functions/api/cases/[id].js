import { validId, cleanCase, stampChecks } from '../../_lib/cases.js';

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status });

// 保存（新規・更新）。body: { rev, case }。rev は読み込んだときの版（新規は 0）
export async function onRequestPut({ request, env, params, data }) {
  const id = params.id;
  if (!validId(id)) return json({ error: 'bad id' }, 400);
  const raw = await request.text();
  if (raw.length > 30000) return json({ error: 'too large' }, 413);
  let body;
  try { body = JSON.parse(raw); } catch (e) { return json({ error: 'bad json' }, 400); }
  const c = cleanCase(body && body.case);
  if (!c || !Number.isInteger(body.rev) || body.rev < 0) return json({ error: 'bad request' }, 400);

  const email = data.user.email;
  const now = new Date().toISOString();
  const row = await env.DB.prepare('SELECT data, rev, deleted_at FROM cases WHERE id = ?').bind(id).first();

  if (!row) {
    if (body.rev !== 0) return json({ error: 'conflict' }, 409);
    c.checks = stampChecks(c.checks, null, email, now);
    await env.DB.batch([
      env.DB.prepare('INSERT INTO cases (id, data, rev, updated_at, updated_by) VALUES (?, ?, 1, ?, ?)').bind(id, JSON.stringify(c), now, email),
      env.DB.prepare('INSERT INTO audit (at, who, action, case_id) VALUES (?, ?, ?, ?)').bind(now, email, 'create', id)
    ]);
    return json({ case: { id, rev: 1, ...c } });
  }

  if (row.deleted_at || row.rev !== body.rev) {
    return json({ error: 'conflict', case: row.deleted_at ? null : { id, rev: row.rev, ...JSON.parse(row.data) } }, 409);
  }
  const old = JSON.parse(row.data);
  c.checks = stampChecks(c.checks, old.checks, email, now);
  // rev を条件に入れて、同時に別の人が保存していたら更新しない
  const r = await env.DB.prepare(
    'UPDATE cases SET data = ?, rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? AND deleted_at IS NULL'
  ).bind(JSON.stringify(c), now, email, id, row.rev).run();
  if (!r.meta || r.meta.changes !== 1) return json({ error: 'conflict' }, 409);
  await env.DB.prepare('INSERT INTO audit (at, who, action, case_id) VALUES (?, ?, ?, ?)').bind(now, email, 'update', id).run();
  return json({ case: { id, rev: row.rev + 1, ...c } });
}

// 削除（印を付けるだけ。データは残る）
export async function onRequestDelete({ env, params, data }) {
  const id = params.id;
  if (!validId(id)) return json({ error: 'bad id' }, 400);
  const email = data.user.email;
  const now = new Date().toISOString();
  const r = await env.DB.prepare('UPDATE cases SET deleted_at = ?, updated_by = ? WHERE id = ? AND deleted_at IS NULL').bind(now, email, id).run();
  if (r.meta && r.meta.changes === 1) {
    await env.DB.prepare('INSERT INTO audit (at, who, action, case_id) VALUES (?, ?, ?, ?)').bind(now, email, 'delete', id).run();
  }
  return json({ ok: true });
}
