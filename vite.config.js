import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Link-preview tags, the canonical link, robots.txt and sitemap.xml need the site's absolute address. When a custom domain is added,
// set SITE_URL (e.g. https://dentoshine.com) under the Pages project's build variables.
const siteUrl = (process.env.SITE_URL || 'https://dent-o-shine.pages.dev').replace(/\/$/, '');

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'site-url',
      // 'pre' so the address is filled in before Vite resolves <link href> URLs
      transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_URL%', siteUrl) },
      // robots.txt and sitemap.xml need the absolute address too
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'robots.txt',
          source: `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${siteUrl}/sitemap.xml
`,
        });
        this.emitFile({
          type: 'asset',
          fileName: 'sitemap.xml',
          source: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${siteUrl}/</loc></url>
</urlset>
`,
        });
      },
      // Same "/admin" address in dev as on Cloudflare Pages
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/admin' || req.url === '/admin/') req.url = '/admin.html';
          next();
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
    },
  },
});
