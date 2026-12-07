/**
 * Tag rules shared by build-posts.mjs (tag pages) and generate-feed.mjs
 * (sitemap), so both count tags the same way.
 */
import { slugifyTag } from './format.mjs';

// Tag pages listing fewer than this many posts are thin pages: they compete
// with the posts themselves in search and eat crawl budget. Keep them
// reachable for readers, but noindex and out of sitemap.xml.
export const MIN_TAG_POSTS_FOR_INDEX = 3;

/** A post's tags as a Map of slug → spelling, one entry per slug (first
 * spelling wins), so a post tagged ["AI", "ai"] counts once toward "ai". */
export function postTagSlugs(tags) {
  const bySlug = new Map();
  for (const t of Array.isArray(tags) ? tags : []) {
    const tag = String(t).trim();
    const slug = slugifyTag(tag);
    if (slug && !bySlug.has(slug)) bySlug.set(slug, tag);
  }
  return bySlug;
}
