// Admin log in  →  POST /api/admin/login { password }
// On success sets an HttpOnly session cookie (see server/auth.js).
import { json } from '../../../server/reviews.js';
import { adminConfigured, createSession, isAdminPassword, rateLimit, sameOrigin } from '../../../server/auth.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    if (!(await adminConfigured(env))) return json({ error: 'not-configured' }, 503);
    // 10 attempts per 15 minutes per visitor
    const limited = await rateLimit(request, env, 'login', 10, 15 * 60);
    if (limited) return limited;

    const { password } = await request.json().catch(() => ({}));
    if (!(await isAdminPassword(env, password))) {
      // Slow down password guessing
      await new Promise((r) => setTimeout(r, 800));
      return json({ error: 'unauthorized' }, 401);
    }
    return json({ ok: true }, 200, { 'Set-Cookie': await createSession(env) });
  } catch (err) {
    console.error('/api/admin/login failed', err);
    return json({ error: 'server' }, 500);
  }
}
