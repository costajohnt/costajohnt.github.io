/**
 * Copies the public file set into _site/ and checks every local link in it.
 * What is listed here is the site's whole public surface: scripts/, docs/,
 * posts/, partials/ and repo metadata are never served.
 *
 * Usage: node scripts/assemble-site.mjs [outDir]   (default: _site)
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'fs';
import { dirname, join, relative } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { CHROME_PAGES } from './lib/pages.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_URL = 'https://jcosta.tech';

export const PUBLIC_FILES = [
  ...CHROME_PAGES,
  'google8b5645778097de7d.html',
  'styles.css', 'animations.js', 'favicon.svg', 'favicon.ico',
  'apple-touch-icon.png', 'robots.txt',
  'feed.xml', 'sitemap.xml', 'llms.txt', 'llms-full.txt',
];
const PUBLIC_DIRS = ['styles', 'assets', 'data', 'writing'];

// Other repos' project sites, served by GitHub Pages under the same domain.
const EXTERNAL_PATHS = ['/groovyfmt/', '/state-machine-blog-post/'];

// Full-size cover sources (40 MB). Pages use the webp/ and og/ variants.
const isCoverSource = (path) => /^assets\/covers\/[^/]+\.(png|jpe?g)$/.test(path);

export function assemble(root, out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const file of PUBLIC_FILES) cpSync(join(root, file), join(out, file));
  for (const dir of PUBLIC_DIRS) {
    cpSync(join(root, dir), join(out, dir), {
      recursive: true,
      filter: (src) => !isCoverSource(relative(root, src)),
    });
  }
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

function localUrls(file, text) {
  if (file.endsWith('.html')) {
    const html = text.replace(/<!--[\s\S]*?-->/g, '');
    const urls = [...html.matchAll(/\s(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1]);
    for (const [, set] of html.matchAll(/\ssrcset="([^"]*)"/g)) urls.push(...set.split(',').map((s) => s.trim().split(/\s+/)[0]));
    urls.push(...[...html.matchAll(/<meta property="og:(?:image|url)" content="([^"]*)"/g)].map((m) => m[1]));
    return urls;
  }
  return [...text.matchAll(/<(?:loc|link)>([^<]*)<|<enclosure url="([^"]*)"/g)].map((m) => m[1] ?? m[2]);
}

/** Every link to this site that has no file behind it, as "page -> url". */
export function brokenLinks(out) {
  const broken = [];
  for (const path of walk(out)) {
    const file = relative(out, path);
    if (!/\.html$|^feed\.xml$|^sitemap\.xml$/.test(file)) continue;
    for (const raw of localUrls(file, readFileSync(path, 'utf8'))) {
      let url;
      try {
        url = new URL(raw.replaceAll('&amp;', '&'), `${SITE_URL}/${file}`);
      } catch {
        broken.push(`${file} -> ${raw}`);
        continue;
      }
      if (url.origin !== SITE_URL || EXTERNAL_PATHS.some((p) => url.pathname.startsWith(p))) continue;
      const target = join(out, decodeURIComponent(url.pathname));
      const ok = existsSync(target) && (statSync(target).isFile() || existsSync(join(target, 'index.html')));
      if (!ok) broken.push(`${file} -> ${raw}`);
    }
  }
  return [...new Set(broken)];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = join(ROOT, process.argv[2] ?? '_site');
  assemble(ROOT, out);
  const broken = brokenLinks(out);
  if (broken.length) {
    console.error(`${broken.length} broken local link(s):\n  ${broken.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`Assembled ${relative(ROOT, out)}; every local link resolves.`);
}
