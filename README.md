# Dent-O-Shine — Clinic Website

React + Vite website for **Dent-O-Shine** (Dr. Ayesha Akter, BDS (DU), PGT (OMS, DDC)), with
patient reviews moderated at `/admin`. Hosted on **Cloudflare Pages**; reviews are stored in a
**Cloudflare D1** database.

| Part | Where |
|---|---|
| Website (static) | `index.html`, `src/` → built to `dist/` |
| Admin page | `admin.html`, `src/admin/` → served at `/admin` |
| API (Pages Functions) | `functions/api/` (routes) + `server/` (shared code) |
| Security headers, caching | `public/_headers` |
| 404 page | `public/404.html` |

## Run locally

Requires Node.js 18+.

```bash
npm install
npm run dev         # website only, http://localhost:5173 (reviews/admin API not available)
```

To test reviews and the admin page with a local database:

```bash
cp .dev.vars.example .dev.vars   # then put throwaway test values in .dev.vars
npm run dev:full                 # builds, then serves at http://localhost:8788 with a local D1
```

`.dev.vars` is git-ignored. Never put the live password there.

## Deploy

The Cloudflare Pages project is connected to this Git repository: **every push to `master`
deploys automatically**. Other branches get preview URLs.

Pages project settings (Cloudflare dashboard → Workers & Pages → *dent-o-shine* → Settings):

- Build command: `npm run build` · Output directory: `dist`
- Bindings → D1 database, variable name **`DB`**
- Variables and Secrets → see below

The database tables are created automatically on first use (`server/reviews.js`).

## Environment variables

Set as **encrypted secrets** in the Pages project (Settings → Variables and Secrets), for Production
(and Preview if previews should have a working admin page).

| Name | Kind | Purpose |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | First admin password. Once a password is changed through **Forgot password?**, the new one (stored hashed in D1) replaces it. |
| `ADMIN_RECOVERY_KEY` | Secret | Long random key (e.g. `openssl rand -hex 16`) kept by the clinic on paper. Lets them set a new admin password if they forget it. |
| `SITE_URL` | Build variable (optional) | Public address, e.g. `https://dentoshine.com`. Used for link previews, the canonical link, `robots.txt` and `sitemap.xml`. Defaults to `https://dent-o-shine.pages.dev`. |
| `DB` | D1 binding | The reviews database. |

## Updating content

Everything editable is in [`src/data/content.js`](src/data/content.js):

- **Text**: English (`en`) and Bangla (`bn`) side by side.
- **Photos** (web-optimised copies in `src/assets/`; keep originals outside the repo):
  - `src/assets/clinic/`: "From our clinic" gallery. Any image dropped here appears
    automatically, ordered by filename. With 3 or 4 photos a bento layout is used: the first
    should be a portrait, and (with 4) the last a wide landscape. Other counts use masonry.
  - `src/assets/doctor/`: doctor photo + round avatar used on the hero badge.
  - `src/assets/cases/`: patient cases (Before → During → After), listed in `CASES`.
    Only publish case photos with the patient's consent.
  - The hero and service pictures are stock photos from Unsplash (`IMAGES` in `content.js`).
- **Contact / hours**: the `CONTACT` object (also drives the live "Open now" badge, Dhaka time).

Commit and push to `master`; Cloudflare deploys within a minute or two.

## Backups and restore

D1 keeps a point-in-time history automatically (**Time Travel**: 30 days on Workers Paid,
7 days on the free plan). No setup needed.

```bash
npx wrangler login
npx wrangler d1 list                                         # find the database name
npx wrangler d1 time-travel info <db-name>                   # current bookmark
npx wrangler d1 time-travel restore <db-name> --timestamp=2026-11-01T10:00:00Z
npx wrangler d1 export <db-name> --remote --output=backup.sql  # full SQL copy to keep offline
```

A restore overwrites the live database, so take an `export` first.

## Admin guide (for the clinic)

1. Open **`/admin`** on the website and log in with the admin password.
2. **Waiting for approval**: new patient reviews. Phone numbers are shown only here, so you can
   check the person is a real patient. **Approve** puts the review on the website; **Delete** removes it.
3. **Shown on the website**: approved reviews. **Hide** takes one off the site without deleting it.
4. Click **Log out** when finished. You are logged out automatically after 1 hour without
   activity, and after 12 hours at most.
5. **Forgot the password?** Click *Forgot password?*, enter the recovery key, and choose a new
   password (at least 8 characters). This logs out every device that was logged in.

## Security notes

- Admin sessions use an HttpOnly, Secure, SameSite=Strict cookie; only a hash of the session
  token is stored. Passwords are hashed with PBKDF2-SHA256 (`server/auth.js`).
- Rate limits (per visitor IP, stored in D1): login 10 / 15 min, password reset 5 / hour,
  review submissions 5 / hour (plus 200 / day site-wide).
- State-changing admin requests must come from the site's own origin (CSRF check).
- Security headers (CSP, HSTS, X-Frame-Options, etc.) are in `public/_headers`.

## Third-party services

| Service | Used for | Cost |
|---|---|---|
| Cloudflare Pages + Functions | Hosting, HTTPS, API | Free plan |
| Cloudflare D1 | Reviews database | Free plan |
| GitHub | Code repository, triggers deploys | Free |
| Google Fonts | Plus Jakarta Sans, Hind Siliguri | Free |
| Google Maps embed | Map in the Contact section | Free |
| Unsplash | Hero and service stock photos | Free (Unsplash licence) |
| WhatsApp (`wa.me` links) | "WhatsApp" buttons | Free |
