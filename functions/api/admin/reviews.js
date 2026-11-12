// Clinic-only review moderation  →  /api/admin/reviews   (needs an admin session, see login.js)
//   GET                       → every review, including phone numbers
//   POST { action, id }       → action: 'approve' | 'unpublish' | 'delete'
import { db, json } from '../../../server/reviews.js';
import { hasSession, sameOrigin } from '../../../server/auth.js';

export async function onRequest({ request, env }) {
  try {
    if (request.method !== 'GET' && request.method !== 'POST') return json({ error: 'method' }, 405);
    if (request.method === 'POST' && !sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    if (!(await hasSession(request, env))) return json({ error: 'unauthorized' }, 401);
    const DB = await db(env);

    if (request.method === 'GET') {
      const { results } = await DB.prepare(
        `SELECT id, name, phone, rating, text, status, created_at AS createdAt
         FROM reviews ORDER BY created_at DESC`
      ).all();
      return json(results);
    }

    const { action, id } = await request.json().catch(() => ({}));
    if (typeof id !== 'string' || !id || id.length > 64) return json({ error: 'invalid' }, 400);
    const queries = {
      approve: [`UPDATE reviews SET status = 'approved', approved_at = ? WHERE id = ?`, new Date().toISOString(), id],
      unpublish: [`UPDATE reviews SET status = 'pending' WHERE id = ?`, id],
      delete: [`DELETE FROM reviews WHERE id = ?`, id],
    };
    if (!Object.hasOwn(queries, action)) return json({ error: 'action' }, 400);
    const [sql, ...args] = queries[action];
    const { meta } = await DB.prepare(sql).bind(...args).run();
    if (!meta.changes) return json({ error: 'not-found' }, 404);
    return json({ ok: true });
  } catch (err) {
    console.error('/api/admin/reviews failed', err);
    return json({ error: 'server' }, 500);
  }
}
