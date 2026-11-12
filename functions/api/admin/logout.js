// Admin log out  →  POST /api/admin/logout
// Deletes the session on the server, so the cookie stops working even if it was copied.
import { json } from '../../../server/reviews.js';
import { endSession, sameOrigin } from '../../../server/auth.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    return json({ ok: true }, 200, { 'Set-Cookie': await endSession(request, env) });
  } catch (err) {
    console.error('/api/admin/logout failed', err);
    return json({ error: 'server' }, 500);
  }
}
