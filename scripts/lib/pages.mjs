/**
 * Single source of truth for the static "chrome" pages: every hand-authored
 * page that carries the injected NAV/FOOTER/HEAD_COMMON/HEAD_FONTS partials
 * (embed-data.mjs) and belongs in sitemap.xml (generate-feed.mjs, which
 * excludes 404.html).
 *
 * Order matters: generate-feed.mjs emits sitemap entries in this order.
 *
 * assemble-site.mjs (deploy) and publish-post.mjs import this list. The shell
 * consumers, .githooks/pre-commit and build-site.yml, stage every root *.html.
 */
export const CHROME_PAGES = [
  'index.html',
  'writing.html',
  'contributions.html',
  'about.html',
  'now.html',
  'testimonials.html',
  'contact.html',
  'consulting.html',
  'privacy.html',
  '404.html',
];
