// Shared helpers for the review API (Cloudflare Pages Functions + D1).
// The D1 database is bound to the Pages project as `DB`; the tables are created on first use.
// Admin login, sessions and rate limiting live in auth.js.

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });

let tableReady = false;

/** The D1 database, with all tables guaranteed to exist. */
export async function db(env) {
  if (!env.DB) throw new Error('D1 binding "DB" is missing');
  if (!tableReady) {
    await env.DB.batch([
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS reviews (
          id          TEXT PRIMARY KEY,
          name        TEXT NOT NULL,
          phone       TEXT NOT NULL UNIQUE,
          rating      INTEGER NOT NULL,
          text        TEXT NOT NULL DEFAULT '',
          status      TEXT NOT NULL DEFAULT 'pending',
          created_at  TEXT NOT NULL,
          approved_at TEXT
        )`
      ),
      env.DB.prepare(`CREATE INDEX IF NOT EXISTS reviews_status ON reviews (status, approved_at)`),
      env.DB.prepare(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`),
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS admin_sessions (
          token_hash TEXT PRIMARY KEY,
          created_at INTEGER NOT NULL,
          last_seen  INTEGER NOT NULL
        )`
      ),
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)`
      ),
    ]);
    tableReady = true;
  }
  return env.DB;
}

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

/** Bangladeshi mobile number → "01XXXXXXXXX", or null if invalid. Accepts Bangla digits and +880. */
export function normalizePhone(raw) {
  let d = String(raw || '')
    .replace(/[০-৯]/g, (c) => String(BN_DIGITS.indexOf(c)))
    .replace(/\D/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  else if (d.startsWith('1') && d.length === 10) d = '0' + d;
  return /^01[3-9]\d{8}$/.test(d) ? d : null;
}

export const cleanText = (s, max) =>
  String(s || '')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
