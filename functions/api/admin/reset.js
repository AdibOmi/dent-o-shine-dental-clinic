// Forgotten admin password  →  /api/admin/reset
// Requires the ADMIN_RECOVERY_KEY secret (Pages project → Settings → Variables and Secrets).
// Use a long random key and give it to the clinic to keep somewhere safe, e.g. on paper.
//   POST { recoveryKey }            → only checks the key (step 1 of the form)
//   POST { recoveryKey, password }  → saves the new password; the old one stops working
//                                     and every logged-in device is logged out
import { json } from '../../../server/reviews.js';
import { endAllSessions, isAdminPassword, rateLimit, safeEqual, sameOrigin, setAdminPassword } from '../../../server/auth.js';

export async function onRequestPost({ request, env }) {
  try {
    if (!sameOrigin(request)) return json({ error: 'forbidden' }, 403);
    if (!env.ADMIN_RECOVERY_KEY) return json({ error: 'recovery-not-configured' }, 503);
    // 5 attempts per hour per visitor
    const limited = await rateLimit(request, env, 'reset', 5, 60 * 60);
    if (limited) return limited;

    const { recoveryKey, password } = await request.json().catch(() => ({}));
    if (!(await safeEqual(String(recoveryKey || '').trim(), env.ADMIN_RECOVERY_KEY))) {
      // Slow down key guessing
      await new Promise((r) => setTimeout(r, 800));
      return json({ error: 'wrong-recovery-key' }, 401);
    }
    if (password === undefined) return json({ ok: true });
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
      return json({ error: 'weak-password' }, 400);
    }
    if (await isAdminPassword(env, password)) return json({ error: 'same-password' }, 400);
    await setAdminPassword(env, password);
    await endAllSessions(env);
    return json({ ok: true });
  } catch (err) {
    console.error('/api/admin/reset failed', err);
    return json({ error: 'server' }, 500);
  }
}
