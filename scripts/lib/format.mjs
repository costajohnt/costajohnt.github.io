/**
 * Shared display formatting for dates and star counts.
 */

/** "2026-06-08" or "2026-06-08T10:00:00Z" → "2026-06-08". Throws on any
 * other shape ("2026-6-8", "2026-06-08 10:00") so a frontmatter typo fails the
 * build instead of shipping "Invalid Date" into the feed and sitemap. */
export function formatISODate(dateStr) {
  const str = String(dateStr);
  if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(str)) {
    throw new Error(`Invalid date "${str}": expected YYYY-MM-DD or an ISO timestamp`);
  }
  return str.slice(0, 10);
}

/** "2026-06-08" (time component tolerated) → "Jun 8, 2026" */
export function formatDate(dateStr) {
  const [year, month, day] = formatISODate(dateStr).split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Claude Code" → "claude-code". Tag values are already kebab-case in
 * practice; this normalizes anything that isn't. */
export function slugifyTag(tag) {
  return String(tag).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** 83950 → "84k", 35600 → "35.6k", 999 → "999". Round before the integer
 * check so x.0 never renders (the old order produced "84.0k"). */
export function formatStars(count) {
  if (count >= 1000) {
    const k = Math.round((count / 1000) * 10) / 10;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(count);
}
