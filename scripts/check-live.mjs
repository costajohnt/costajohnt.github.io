/**
 * Requests every sitemap URL, plus the assets the homepage loads, from the live
 * site after a deploy. A missing page used to ship green: "deployed" only meant
 * that GitHub Pages accepted the artifact.
 */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ATTEMPTS = 6;
const WAIT_MS = 10_000;

const read = (file) => readFileSync(join(ROOT, file), 'utf8');
const assets = [...read('index.html').matchAll(/(?:href|src)="\/?((?:styles|animations)[^"]*\?v=[^"]*)"/g)]
  .map((m) => `https://jcosta.tech/${m[1]}`);
let pending = [...[...read('sitemap.xml').matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]), ...assets]
  .map((url) => ({ url, status: 0 }));
const total = pending.length;
if (total < 10) throw new Error(`only ${total} URLs found; sitemap.xml looks wrong`);

async function statusOf(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'jcosta-deploy-check' }, signal: AbortSignal.timeout(20_000) });
    await res.arrayBuffer();
    return res.status;
  } catch (err) {
    return err.name;
  }
}

for (let attempt = 1; pending.length && attempt <= ATTEMPTS; attempt++) {
  if (attempt > 1) await new Promise((r) => setTimeout(r, WAIT_MS));
  pending = (await Promise.all(pending.map(async ({ url }) => ({ url, status: await statusOf(url) }))))
    .filter((r) => r.status !== 200);
}

// Cloudflare may refuse a CI runner's address; that says nothing about the page.
const refused = pending.filter((r) => r.status === 403 || r.status === 429);
const failed = pending.filter((r) => !refused.includes(r));
for (const r of refused) console.warn(`::warning::not checked (${r.status}): ${r.url}`);
for (const r of failed) console.error(`::error::${r.status}: ${r.url}`);
console.log(`${total - pending.length} of ${total} live URLs returned 200.`);
if (failed.length) process.exit(1);
