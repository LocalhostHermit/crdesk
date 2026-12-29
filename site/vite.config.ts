import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The site serves the repo's install scripts at /install.sh (curl -fsSL https://crdesk.dev/install.sh | sh)
// and /install.ps1 (irm https://crdesk.dev/install.ps1 | iex), so there is one copy of each.
const INSTALLERS = ['install.sh', 'install.ps1'];
function installScript(): Plugin {
  const read = (name: string) => fs.readFileSync(new URL(`../${name}`, import.meta.url));
  return {
    name: 'install-script',
    configureServer(server) {
      for (const name of INSTALLERS) {
        server.middlewares.use(`/${name}`, (_req, res) => {
          res.setHeader('content-type', 'text/plain; charset=utf-8');
          res.end(read(name));
        });
      }
    },
    generateBundle() {
      for (const name of INSTALLERS) this.emitFile({ type: 'asset', fileName: name, source: read(name) });
    },
  };
}

// The release history, read from GitHub's API when the site is built, so the page makes no
// requests to GitHub itself. GITHUB_TOKEN (set in the workflow) raises the API's rate limit. A build
// fails if the history can't be read; the dev server shows the page without it.
const RELEASES_API = 'https://api.github.com/repos/localhosthermit/crdesk/releases?per_page=100';
// A release's notes group their points under "## New", "## Fixes" and "## Other". Those headings
// become <h3 class="cat-h new|fix|other"> (each release's version is the page's <h2>); any other
// heading is left as GitHub renders it.
const CATEGORIES: Record<string, string> = { New: 'new', Fixes: 'fix', Other: 'other' };
function categorize(html: string) {
  return html.replace(/<h2[^>]*>(New|Fixes|Other)<\/h2>/g, (_, name: string) => `<h3 class="cat-h ${CATEGORIES[name]}">${name}</h3>`);
}

function releases(): Plugin {
  const id = '\0virtual:releases';
  let building = false;
  return {
    name: 'releases',
    configResolved(config) { building = config.command === 'build'; },
    resolveId(source) { return source === 'virtual:releases' ? id : undefined; },
    async load(source) {
      if (source !== id) return;
      let list = [];
      try {
        const res = await fetch(RELEASES_API, {
          headers: {
            accept: 'application/vnd.github.html+json',
            'user-agent': 'crdesk-site-build',
            ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
          },
        });
        if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
        list = (await res.json())
          .filter((r: { draft: boolean }) => !r.draft)
          .map((r: { tag_name: string; name: string; published_at: string; html_url: string; body_html?: string }) => ({
            tag: r.tag_name, name: r.name, date: r.published_at, url: r.html_url, html: categorize(r.body_html ?? ''),
          }));
      } catch (err) {
        if (building) throw new Error(`couldn't read the release history: ${(err as Error).message}`);
        this.warn(`release history not loaded: ${(err as Error).message}`);
      }
      return `export default ${JSON.stringify(list)};`;
    },
  };
}

// The site's address, for the absolute links that link previews need.
const SITE_URL = 'https://crdesk.dev';
/** A built page's full address: index.html is the site's root. */
const pageUrl = (file: string) => `${SITE_URL}/${file === 'index.html' ? '' : file}`;

// Adds to each page its canonical address, and the tags link previews read (Open Graph, and X's
// card) from the page's own <title> and description, so each page states them once. Pages marked
// noindex (the 404) get none. The canonical address tells search engines that www.crdesk.dev and
// the old github.io address are the same pages.
function pageTags(): Plugin {
  return {
    name: 'page-tags',
    transformIndexHtml(html, ctx) {
      if (html.includes('<meta name="robots" content="noindex">')) return html;
      const title = html.match(/<title>([^<]*)<\/title>/)?.[1];
      const description = html.match(/<meta name="description" content="([^"]*)">/)?.[1];
      if (!title || !description) throw new Error(`${ctx.filename} needs a <title> and a description`);
      const url = pageUrl(path.basename(ctx.filename));
      const tags = [
        ['property', 'og:type', 'website'], ['property', 'og:site_name', 'crdesk'], ['property', 'og:url', url],
        ['property', 'og:title', title], ['property', 'og:description', description],
        ['property', 'og:image', `${SITE_URL}/og.png`], ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'],
        ['property', 'og:image:alt', 'crdesk: local code review hub for your coding agent, next to a review in the crdesk hub'],
        ['name', 'twitter:card', 'summary_large_image'],
      ];
      const meta = tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${v}">\n`).join('');
      return html.replace('</head>', `<link rel="canonical" href="${url}">\n${meta}</head>`);
    },
  };
}

// Writes robots.txt and sitemap.xml, listing every page the build writes except those marked
// noindex, so search engines find all of them.
function searchFiles(): Plugin {
  return {
    name: 'search-files',
    apply: 'build',
    // after Vite's own HTML step, which adds the pages to the bundle
    enforce: 'post',
    generateBundle(_, bundle) {
      const pages = Object.values(bundle)
        .filter((f) => f.type === 'asset' && f.fileName.endsWith('.html') && !String(f.source).includes('<meta name="robots" content="noindex">'))
        .map((f) => pageUrl(f.fileName))
        .sort();
      const urls = pages.map((u) => `  <url><loc>${u}</loc></url>`).join('\n');
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n` });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n` });
    },
  };
}

// After the browser build, renders every page to HTML and writes it into the page's <div id="root">,
// so the text is in the HTML for search engines and link previews; React then takes it over
// (main.tsx). The renderer is src/render.tsx, built for Node into a folder that is removed after.
function prerender(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'prerender',
    apply: (_, env) => env.command === 'build' && !env.isSsrBuild,
    configResolved(c) { config = c; },
    async closeBundle() {
      const outDir = path.resolve(config.root, config.build.outDir);
      const tmp = path.resolve(config.root, '.prerender');
      await build({ configFile: config.configFile, root: config.root, logLevel: 'warn', build: { ssr: 'src/render.tsx', outDir: tmp, emptyOutDir: true } });
      try {
        const { render } = await import(pathToFileURL(path.join(tmp, 'render.js')).href);
        for (const file of fs.readdirSync(outDir).filter((f) => f.endsWith('.html'))) {
          const p = path.join(outDir, file);
          const html = fs.readFileSync(p, 'utf8');
          const m = html.match(/<div id="root" data-page="([a-z]+)"><\/div>/);
          if (!m) throw new Error(`${file} has no empty <div id="root" data-page>`);
          fs.writeFileSync(p, html.replace(m[0], `<div id="root" data-page="${m[1]}">${render(m[1])}</div>`));
        }
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  // Relative paths by default, so a local build works from any folder. The Pages workflow sets
  // SITE_BASE to the site's absolute path, which 404.html needs: GitHub serves it at whatever
  // address was asked for, where relative paths would point to the wrong folder.
  base: process.env.SITE_BASE || './',
  plugins: [react(), installScript(), releases(), pageTags(), searchFiles(), prerender()],
  build: {
    rollupOptions: {
      input: { index: 'index.html', releases: 'releases.html', terms: 'terms.html', privacy: 'privacy.html', contact: 'contact.html', notfound: '404.html' },
    },
  },
});
