// Admin authentication, sessions and rate limiting (Cloudflare Pages Functions + D1).
import { db, json } from './reviews.js';

const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => crypto.subtle.digest('SHA-256', enc.encode(String(s)));
const randomHex = (bytes) => toHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** Constant-time string comparison. */
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(x, y);
}

// ── Password hashing ─────────────────────────────────────────
// PBKDF2-SHA256 (built into the Workers runtime; bcrypt/Argon2 are not, and are too slow
// in pure JS for the free plan's ~10 ms CPU budget). The iteration count is stored with
// each hash, so it can be raised later (e.g. to 100000 on Workers Paid) without breaking
// existing passwords: they are re-hashed at the next successful login.
const PBKDF2_ITERATIONS = 20000;

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, key, 256));
}

const hashPassword = async (password) => {
  const salt = randomHex(16);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${salt}$${await pbkdf2(password, salt, PBKDF2_ITERATIONS)}`;
};

/** Checks a stored hash. Also accepts the older "salt:sha256" format so existing passwords keep working. */
async function verifyHash(stored, password) {
  if (stored.startsWith('pbkdf2$')) {
    const [, iterations, salt, hash] = stored.split('$');
    return safeEqual(await pbkdf2(password, salt, Number(iterations)), hash);
  }
  const [salt] = stored.split(':');
  return safeEqual(`${salt}:${toHex(await sha256(salt + password))}`, stored);
}

const needsRehash = (stored) => !stored.startsWith(`pbkdf2$${PBKDF2_ITERATIONS}$`);

/** Saves a new admin password. From then on it replaces the ADMIN_PASSWORD secret. */
export async function setAdminPassword(env, password) {
  await (await db(env))
    .prepare(`INSERT OR REPLACE INTO settings (key, value) VALUES ('admin_password', ?)`)
    .bind(await hashPassword(password))
    .run();
}

/** Whether a password has been configured at all (the secret or one set through the reset flow). */
export async function adminConfigured(env) {
  if (env.ADMIN_PASSWORD) return true;
  return Boolean(await (await db(env)).prepare(`SELECT 1 FROM settings WHERE key = 'admin_password'`).first());
}

/**
 * Whether `given` is the admin password. A password set through the reset flow
 * (stored hashed in D1) wins; otherwise the ADMIN_PASSWORD secret is used.
 */
export async function isAdminPassword(env, given) {
  if (typeof given !== 'string' || !given || given.length > 200) return false;
  const row = await (await db(env)).prepare(`SELECT value FROM settings WHERE key = 'admin_password'`).first();
  if (row) {
    const ok = await verifyHash(row.value, given);
    if (ok && needsRehash(row.value)) await setAdminPassword(env, given);
    return ok;
  }
  return Boolean(env.ADMIN_PASSWORD) && safeEqual(given, env.ADMIN_PASSWORD);
}

// ── Sessions ─────────────────────────────────────────────────
// A random token in an HttpOnly cookie; only its SHA-256 is stored in D1.
const COOKIE = 'dos_admin';
const IDLE_MS = 60 * 60 * 1000; // logged out after 1 hour without activity
const MAX_MS = 12 * 60 * 60 * 1000; // and after 12 hours at most

const cookie = (value, maxAge) =>
  `${COOKIE}=${value}; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

const readToken = (request) => {
  const m = (request.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`));
  return m ? m[1] : null;
};

/** Creates a session and returns the Set-Cookie header value. */
export async function createSession(env) {
  const token = randomHex(32);
  const now = Date.now();
  const DB = await db(env);
  await DB.batch([
    DB.prepare(`DELETE FROM admin_sessions WHERE last_seen < ? OR created_at < ?`).bind(now - IDLE_MS, now - MAX_MS),
    DB.prepare(`INSERT INTO admin_sessions (token_hash, created_at, last_seen) VALUES (?, ?, ?)`).bind(toHex(await sha256(token)), now, now),
  ]);
  return cookie(token, MAX_MS / 1000);
}

/** Whether the request carries a valid, unexpired admin session. Refreshes its idle timer. */
export async function hasSession(request, env) {
  const token = readToken(request);
  if (!token) return false;
  const DB = await db(env);
  const hash = toHex(await sha256(token));
  const row = await DB.prepare(`SELECT created_at, last_seen FROM admin_sessions WHERE token_hash = ?`).bind(hash).first();
  if (!row) return false;
  const now = Date.now();
  if (row.last_seen < now - IDLE_MS || row.created_at < now - MAX_MS) {
    await DB.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).bind(hash).run();
    return false;
  }
  if (now - row.last_seen > 60_000) {
    await DB.prepare(`UPDATE admin_sessions SET last_seen = ? WHERE token_hash = ?`).bind(now, hash).run();
  }
  return true;
}

/** Ends this session. Returns the Set-Cookie header value that clears the cookie. */
export async function endSession(request, env) {
  const token = readToken(request);
  if (token) {
    await (await db(env)).prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).bind(toHex(await sha256(token))).run();
  }
  return cookie('', 0);
}

/** Logs out every device (used after a password reset). */
export async function endAllSessions(env) {
  await (await db(env)).prepare(`DELETE FROM admin_sessions`).run();
}

// ── CSRF ─────────────────────────────────────────────────────
/** Rejects state-changing requests that don't come from this site's own pages. */
export function sameOrigin(request) {
  return request.headers.get('origin') === new URL(request.url).origin;
}

// ── Rate limiting ────────────────────────────────────────────
const clientIp = (request) => request.headers.get('cf-connecting-ip') || 'unknown';

/**
 * Counts one request against `bucket` (per visitor IP unless `global`).
 * Returns a 429 response once more than `limit` requests arrive within `windowSec`, else null.
 */
export async function rateLimit(request, env, bucket, limit, windowSec, { global = false } = {}) {
  const key = global ? bucket : `${bucket}:${clientIp(request)}`;
  const now = Date.now();
  const DB = await db(env);
  const row = await DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
     ON CONFLICT(key) DO UPDATE SET
       count    = CASE WHEN reset_at <= ?3 THEN 1  ELSE count + 1 END,
       reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at  END
     RETURNING count, reset_at`
  )
    .bind(key, now + windowSec * 1000, now)
    .first();
  // Tidy up old counters now and then
  if (Math.random() < 0.02) await DB.prepare(`DELETE FROM rate_limits WHERE reset_at < ?`).bind(now).run();
  if (row.count <= limit) return null;
  const retryAfter = Math.max(1, Math.ceil((row.reset_at - now) / 1000));
  return json({ error: 'too-many' }, 429, { 'Retry-After': String(retryAfter) });
}
