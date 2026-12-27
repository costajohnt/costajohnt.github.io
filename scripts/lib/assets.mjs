import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';

// Cloudflare tells browsers to keep CSS and JS for 4 hours but HTML for 10
// minutes, so an unversioned URL pairs new markup with an old stylesheet.
const VERSIONED = /((?:href|src)=")(\/?)(styles\.css|styles\/post\.css|animations\.js)(?:\?v=[0-9a-f]+)?"/g;

/** Append ?v=<content hash> to the site's own stylesheet and script URLs. */
export function stampAssetVersions(html, root) {
  const hash = (file) => createHash('sha256').update(readFileSync(join(root, file))).digest('hex').slice(0, 10);
  return html.replace(VERSIONED, (_, attr, slash, file) => `${attr}${slash}${file}?v=${hash(file)}"`);
}

/** Site-relative /assets/ files a post's markdown refers to, without the leading slash. */
export function localAssetRefs(markdown) {
  const refs = markdown.matchAll(/(?:\]\(|(?:src|href|poster)=")\/(assets\/[^)\s"?#]+)/g);
  return [...new Set([...refs].map((m) => decodeURI(m[1])))];
}
