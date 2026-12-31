import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'fs';
import { join, basename, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseFrontmatter, flagIsTrue } from './lib/frontmatter.mjs';
import { formatISODate } from './lib/format.mjs';
import { MIN_TAG_POSTS_FOR_INDEX, postTagSlugs } from './lib/tags.mjs';
import { escapeXml, toRfc822 } from './lib/xml.mjs';
import { CHROME_PAGES } from './lib/pages.mjs';
import { loadCoverMeta, ogCover } from './lib/covers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const POSTS_DIR = join(ROOT, 'posts');
const OUTPUT = join(ROOT, 'feed.xml');
const SITEMAP_OUTPUT = join(ROOT, 'sitemap.xml');
const LLMS_OUTPUT = join(ROOT, 'llms.txt');
const LLMS_FULL_OUTPUT = join(ROOT, 'llms-full.txt');
const COVER_META = loadCoverMeta(ROOT);

const SITE_URL = 'https://jcosta.tech';
const FEED_URL = `${SITE_URL}/feed.xml`;
const FEED_TITLE = 'John Costa';
const FEED_DESCRIPTION = 'Writing on AI-augmented engineering, open source, and building in public.';

function loadPosts() {
  const files = readdirSync(POSTS_DIR).filter(f => f.endsWith('.md'));
  const posts = [];

  for (const file of files) {
    const content = readFileSync(join(POSTS_DIR, file), 'utf-8');
    const { meta } = parseFrontmatter(content);
    if (!meta.date || !meta.title) continue;
    // Same normalization as build-posts.mjs: archived posts stay reachable at
    // their URL but leave the feed, matching posts.json and writing.html.
    // Drafts are local previews only: out of feed, sitemap, and llms.txt.
    if (flagIsTrue(meta.archived) || flagIsTrue(meta.draft)) continue;

    const slug = basename(file, '.md');
    // Validate once here so feed, sitemap, sort, and llms.txt all see YYYY-MM-DD.
    posts.push({
      ...meta,
      slug,
      date: formatISODate(meta.date),
      updated: meta.updated ? formatISODate(meta.updated) : null,
    });
  }

  // Sort by date descending
  posts.sort((a, b) => new Date(b.date) - new Date(a.date));
  return posts;
}

function buildFeed(posts) {
  const now = new Date().toUTCString();

  const items = posts.map(post => {
    const url = `${SITE_URL}/writing/${post.slug}/`;
    const description = post.subtitle || post.seoDescription || '';
    const pubDate = toRfc822(post.date);

    // RSS enclosures require the real byte length; covers are local files, so
    // stat them. A missing file means no enclosure rather than a broken one.
    let enclosure = '';
    if (post.cover) {
      const og = ogCover(post.cover, COVER_META);
      const coverPath = og ? og.src : post.cover;
      const coverUrl = `${SITE_URL}${coverPath}`;
      const coverFile = join(ROOT, coverPath);
      if (existsSync(coverFile)) {
        let imageType = 'image/png';
        if (coverUrl.endsWith('.jpg') || coverUrl.endsWith('.jpeg')) imageType = 'image/jpeg';
        else if (coverUrl.endsWith('.webp')) imageType = 'image/webp';
        const length = statSync(coverFile).size;
        enclosure = `\n      <enclosure url="${escapeXml(coverUrl)}" type="${imageType}" length="${length}" />`;
      } else {
        console.warn(`  Warning: cover not found for ${post.slug}: ${post.cover} (enclosure omitted)`);
      }
    }

    return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(url)}</link>
      <guid isPermaLink="true">${escapeXml(url)}</guid>
      <description>${escapeXml(description)}</description>
      <pubDate>${pubDate}</pubDate>${enclosure}
    </item>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(FEED_TITLE)}</title>
    <link>${SITE_URL}</link>
    <description>${escapeXml(FEED_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${now}</lastBuildDate>
    <atom:link href="${escapeXml(FEED_URL)}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

function buildSitemap(posts) {
  // `updated:` frontmatter overrides the publication date for lastmod, so an
  // edited older post can carry the newest date. data/merged-prs.json is
  // sorted by date descending.
  // Normalize both dates and never let a stale `updated:` regress lastmod
  // below the publication date.
  const lastmodOf = (p) => {
    const date = formatISODate(p.date);
    const updated = p.updated ? formatISODate(p.updated) : null;
    return updated && updated > date ? updated : date;
  };
  const newestPostDate = posts.length
    ? posts.map(lastmodOf).sort().pop()
    : null;
  let newestPrDate = null;
  try {
    const prs = JSON.parse(readFileSync(join(ROOT, 'data', 'merged-prs.json'), 'utf-8')).prs || [];
    if (prs.length && prs[0].mergedAt) newestPrDate = prs[0].mergedAt.slice(0, 10);
  } catch (err) {
    console.warn(`  Warning: could not read merged-prs.json for sitemap lastmod: ${err.message}`);
  }
  const homeLastmod = [newestPostDate, newestPrDate].filter(Boolean).sort().pop() || null;

  // lastmod reflects when content actually changed: post pages use their
  // updated (or publication) date, the listing pages use the newest item they show, and
  // rarely-edited static pages carry no lastmod rather than a fake one.
  const entry = (path, lastmod) =>
    `  <url>\n    <loc>${escapeXml(SITE_URL + path)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`;

  // Tag landing pages: lastmod = newest post carrying the tag. Tags with fewer
  // than MIN_TAG_POSTS_FOR_INDEX posts are thin pages that outrank the posts
  // they link to, so they stay out of the sitemap and carry noindex
  // (scripts/build-posts.mjs applies the same threshold).
  const tagDates = new Map();
  const tagCounts = new Map();
  for (const p of posts) {
    for (const slug of postTagSlugs(p.tags).keys()) {
      if (!tagDates.has(slug) || lastmodOf(p) > tagDates.get(slug)) tagDates.set(slug, lastmodOf(p));
      tagCounts.set(slug, (tagCounts.get(slug) || 0) + 1);
    }
  }
  const tagEntries = [...tagDates.entries()]
    .filter(([slug]) => tagCounts.get(slug) >= MIN_TAG_POSTS_FOR_INDEX)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([slug, date]) => entry(`/writing/tags/${slug}/`, date));

  // Static pages come from the shared CHROME_PAGES inventory (its order is
  // the sitemap order); 404.html never belongs in a sitemap. Pages whose
  // content changes with data carry an honest lastmod, the rest carry none.
  const staticLastmod = {
    'index.html': homeLastmod,
    'writing.html': newestPostDate,
    'contributions.html': newestPrDate,
  };
  const urls = [
    ...CHROME_PAGES
      .filter((page) => page !== '404.html')
      .map((page) => entry(page === 'index.html' ? '/' : `/${page}`, staticLastmod[page] ?? null)),
    ...posts.map((p) => entry(`/writing/${p.slug}/`, lastmodOf(p))),
    ...tagEntries,
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

// Skip the write when nothing but volatile fields changed, so daily rebuilds
// with unchanged content produce no git diff (and therefore no churn commit).
function writeIfChanged(path, content, { ignore } = {}) {
  let existing = null;
  try {
    existing = readFileSync(path, 'utf-8');
  } catch {
    // Missing file: always write.
  }
  if (existing !== null) {
    const norm = (s) => (ignore ? s.replace(ignore, '') : s);
    if (norm(existing) === norm(content)) return false;
  }
  writeFileSync(path, content, 'utf-8');
  return true;
}

function buildLlmsTxt(posts) {
  let stats = null;
  try {
    stats = JSON.parse(readFileSync(join(ROOT, 'data', 'oss-stats.json'), 'utf-8')).stats;
  } catch (err) {
    console.warn(`  Warning: could not read oss-stats.json for llms.txt: ${err.message}`);
  }

  const statsLine = stats
    ? ` ${stats.prsMerged} merged pull requests across ${stats.repos} open source repositories in ${stats.languages} languages, tracked live at /contributions.html.`
    : '';

  const postLines = posts.map((p) => {
    const desc = p.subtitle || p.seoDescription || '';
    // Square brackets in a title would break the markdown link syntax
    const title = String(p.title).replace(/([[\]])/g, '\\$1');
    return `- [${title}](${SITE_URL}/writing/${p.slug}/): ${desc} (${p.date}; raw markdown at ${SITE_URL}/writing/${p.slug}/index.md)`;
  });

  return `# John Costa (jcosta.tech)

> Personal site of John Costa, a principal cloud engineer at HPE in Oakland, CA, who builds developer tools with AI agents. Writing on AI-assisted engineering, open source, and building in public.${statsLine}

Every blog post is also available as raw markdown: append index.md to the post URL.

## Writing

${postLines.join('\n')}

## Key pages

- [Home](${SITE_URL}/): bio, live OSS stats, recent merged PRs, selected writing
- [Writing index](${SITE_URL}/writing.html): all posts
- [Open source contributions](${SITE_URL}/contributions.html): every merged PR with repo, stars, language
- [About](${SITE_URL}/about.html)
- [Now](${SITE_URL}/now.html): what I'm working on right now
- [Testimonials](${SITE_URL}/testimonials.html)
- [Consulting](${SITE_URL}/consulting.html): short advisory engagements on AI adoption and code review
- [Contact](${SITE_URL}/contact.html): open source collaboration and getting in touch
- [Privacy](${SITE_URL}/privacy.html): analytics, hosting logs and the email signup
- [RSS feed](${SITE_URL}/feed.xml)
- [All posts in one file](${SITE_URL}/llms-full.txt): full markdown of every post
`;
}

// Every post body in one file, newest first, for one-fetch ingestion.
function buildLlmsFullTxt(posts) {
  const parts = posts.map((p) => {
    const { content } = parseFrontmatter(readFileSync(join(POSTS_DIR, `${p.slug}.md`), 'utf-8'));
    return `# ${p.title}

URL: ${SITE_URL}/writing/${p.slug}/
Author: John Costa
Published: ${formatISODate(p.date)}

${content.trim()}
`;
  });
  return `# John Costa (jcosta.tech): full text of all posts

> ${posts.length} posts by John Costa on AI-assisted engineering, open source, and building in public. Index with summaries: ${SITE_URL}/llms.txt

${parts.join('\n---\n\n')}`;
}

const posts = loadPosts();

const feedChanged = writeIfChanged(OUTPUT, buildFeed(posts), {
  ignore: /<lastBuildDate>[^<]*<\/lastBuildDate>/,
});
console.log(
  feedChanged
    ? `Generated ${OUTPUT} with ${posts.length} posts`
    : `Feed unchanged (${posts.length} posts); skipped write`
);

const sitemapContent = buildSitemap(posts);
const sitemapUrlCount = (sitemapContent.match(/<loc>/g) || []).length;
const sitemapChanged = writeIfChanged(SITEMAP_OUTPUT, sitemapContent);
console.log(
  sitemapChanged
    ? `Generated ${SITEMAP_OUTPUT} with ${sitemapUrlCount} URLs`
    : `Sitemap unchanged (${sitemapUrlCount} URLs); skipped write`
);

const llmsFullChanged = writeIfChanged(LLMS_FULL_OUTPUT, buildLlmsFullTxt(posts));
console.log(
  llmsFullChanged
    ? `Generated ${LLMS_FULL_OUTPUT} with ${posts.length} posts`
    : `llms-full.txt unchanged (${posts.length} posts); skipped write`
);

const llmsChanged = writeIfChanged(LLMS_OUTPUT, buildLlmsTxt(posts));
console.log(
  llmsChanged
    ? `Generated ${LLMS_OUTPUT} with ${posts.length} posts`
    : `llms.txt unchanged (${posts.length} posts); skipped write`
);
