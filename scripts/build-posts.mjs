/**
 * build-posts.mjs
 *
 * Converts markdown blog posts in posts/ into standalone HTML pages
 * at writing/{slug}/index.html, and generates data/posts.json from
 * the frontmatter.
 *
 * Usage: node scripts/build-posts.mjs
 */

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, copyFileSync } from 'fs';
import { join, dirname, basename } from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import { parseFrontmatter, flagIsTrue } from './lib/frontmatter.mjs';
import { escapeHtml } from './lib/html.mjs';
import { formatDate, formatISODate, slugifyTag } from './lib/format.mjs';
import { loadCoverMeta, webpCover, webpThumb, ogCover } from './lib/covers.mjs';
import { createRenderer, compareDatesDesc, computeRelatedPosts, shouldPruneDir } from './lib/posts.mjs';
import { renderWritingListHTML } from './lib/post-list.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

const POSTS_DIR = join(ROOT, 'posts');
const WRITING_DIR = join(ROOT, 'writing');
const DATA_DIR = join(ROOT, 'data');

// Shared page chrome; single source of truth in partials/, also injected
// into the static pages by embed-data.mjs via NAV/FOOTER markers.
const NAV_HTML = readFileSync(join(ROOT, 'partials', 'nav.html'), 'utf-8');
const FOOTER_HTML = readFileSync(join(ROOT, 'partials', 'footer.html'), 'utf-8');
// Invariant <head> blocks; embed-data.mjs injects the same partials into the
// static pages via HEAD_COMMON/HEAD_FONTS markers. Stored pre-indented.
const HEAD_COMMON_HTML = readFileSync(join(ROOT, 'partials', 'head-common.html'), 'utf-8').trimEnd();
const HEAD_FONTS_HTML = readFileSync(join(ROOT, 'partials', 'head-fonts.html'), 'utf-8').trimEnd();

const COVER_META = loadCoverMeta(ROOT);

const SITE_NAME = 'John Costa';
// One Person entity for the whole site; partials/person-jsonld.html declares
// it, everything else references it by @id.
const PERSON_REF = {
  '@type': 'Person',
  '@id': 'https://jcosta.tech/#person',
  name: SITE_NAME,
  url: 'https://jcosta.tech',
};
const SOCIAL_CARD = { src: '/assets/social-card.png', width: 1200, height: 630 };

function jsonLd(data) {
  return JSON.stringify(data, null, 2).replace(/<\//g, '<\\/');  // Prevent </script> injection
}

function breadcrumb(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  };
}

// Search results cut titles near 60 characters; drop the brand suffix
// rather than lose the end of the post title.
function pageTitle(title) {
  const full = `${title} | ${SITE_NAME}`;
  return full.length > 60 ? title : full;
}

// /writing/ and /writing/tags/ have no page of their own; send people who
// trim a post URL to the listing instead of a 404.
const REDIRECT_STUB = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Writing | ${SITE_NAME}</title>
  <link rel="canonical" href="https://jcosta.tech/writing.html">
  <meta http-equiv="refresh" content="0; url=/writing.html">
</head>
<body>
  <p><a href="/writing.html">All writing</a></p>
</body>
</html>
`;

// ── Markdown rendering ──────────────────────────────────────────────

marked.setOptions({
  renderer: createRenderer({ root: ROOT }),
  gfm: true,
  breaks: false,
});

// ── Helpers ─────────────────────────────────────────────────────────

function slugFromFilename(filename) {
  return basename(filename, '.md');
}

// ── Related posts ──────────────────────────────────────────────────

function generateRelatedPostsHTML(relatedPosts) {
  if (relatedPosts.length === 0) return '';

  const items = relatedPosts.map(p => {
    const thumbVariant = p.coverImage ? webpThumb(p.coverImage, COVER_META) : null;
    const thumb = p.coverImage
      ? (thumbVariant
          ? `<img src="${escapeHtml(thumbVariant.src)}" alt="" class="related-post-thumb" loading="lazy" width="${thumbVariant.width}" height="${thumbVariant.height}">`
          : `<img src="${escapeHtml(p.coverImage)}" alt="" class="related-post-thumb" loading="lazy">`)
      : `<div class="related-post-thumb related-post-thumb-empty"></div>`;
    return [
      `          <a href="${escapeHtml(p.url)}" class="related-post-item">`,
      `            ${thumb}`,
      `            <div>`,
      `              <h3>${escapeHtml(p.title)}</h3>`,
      `              <span class="related-post-time">${escapeHtml(p.readTime)}</span>`,
      `            </div>`,
      `          </a>`,
    ].join('\n');
  }).join('\n');

  return [
    `      <div class="related-posts">`,
    `        <h2 class="related-posts-heading">Keep reading</h2>`,
    `        <div class="related-posts-list">`,
    items,
    `        </div>`,
    `      </div>`,
  ].join('\n');
}

// ── Tag pages ───────────────────────────────────────────────────────

// Tag pages listing fewer than this many posts are thin pages: they compete
// with the posts themselves in search and eat crawl budget. Keep them
// reachable for readers, but out of the index and out of sitemap.xml
// (scripts/generate-feed.mjs applies the same threshold).
const MIN_TAG_POSTS_FOR_INDEX = 3;

function buildTagPageHTML(tag, posts) {
  const slug = slugifyTag(tag);
  const canonicalUrl = `https://jcosta.tech/writing/tags/${slug}/`;
  const count = posts.length;
  const noun = `post${count === 1 ? '' : 's'}`;
  // Name a couple of posts so the description says what the tag covers;
  // fall back to the bare count when the titles don't fit.
  const titles = posts.slice(0, 2).map((p) => p.title);
  const withTitles = `${count} ${noun} by John Costa tagged "${tag}", including ${titles.join(' and ')}.`;
  const description = count > 1 && withTitles.length <= 160
    ? withTitles
    : `${count} ${noun} tagged "${tag}" by John Costa.`;
  const structuredData = jsonLd([
    {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: `Posts tagged ${tag}`,
      url: canonicalUrl,
      description,
      author: PERSON_REF,
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: posts.map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          name: p.title,
          url: `https://jcosta.tech${p.url}`,
        })),
      },
    },
    breadcrumb([
      ['Home', 'https://jcosta.tech/'],
      ['Writing', 'https://jcosta.tech/writing.html'],
      [tag, canonicalUrl],
    ]),
  ]);

  const items = renderWritingListHTML(posts, COVER_META);

  return `<!DOCTYPE html>
<html lang="en">
<head>
${HEAD_COMMON_HTML}
  <title>Posts tagged ${escapeHtml(tag)} (${count}) | John Costa</title>
  <meta name="description" content="${escapeHtml(description)}">${count < MIN_TAG_POSTS_FOR_INDEX ? '\n  <meta name="robots" content="noindex, follow">' : ''}
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:title" content="Posts tagged ${escapeHtml(tag)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="https://jcosta.tech/assets/social-card.png">
  <meta property="og:image:width" content="${SOCIAL_CARD.width}">
  <meta property="og:image:height" content="${SOCIAL_CARD.height}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="Posts tagged ${escapeHtml(tag)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="https://jcosta.tech/assets/social-card.png">

  <script type="application/ld+json">
  ${structuredData}
  </script>

  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="alternate" type="application/rss+xml" title="John Costa" href="/feed.xml">
${HEAD_FONTS_HTML}
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to content</a>
  ${NAV_HTML}

  <div class="container">
    <main id="main-content" class="tag-page">
      <p class="tag-page-eyebrow">Tagged</p>
      <h1><span class="sr-only">Posts tagged </span>${escapeHtml(tag)}</h1>
      <p class="tag-page-count">${count} ${noun} &middot; <a href="/writing.html">all writing</a></p>
      <h2 class="sr-only">Posts</h2>
      <div class="writing-list expanded" style="display: grid;">
${items}
      </div>
    </main>
    ${FOOTER_HTML}
  </div>
</body>
</html>
`;
}

// ── HTML template ───────────────────────────────────────────────────

function buildPostHTML(meta, bodyHTML, slug, relatedPosts = []) {
  const title = (meta.title || 'Untitled').trim();
  // Drafts still build as unlisted noindex previews. Note: a COMMITTED
  // draft's page (and its .md) is publicly reachable by URL — the flag
  // hides it from listings, it does not make it private.
  const draft = flagIsTrue(meta.draft);
  const archived = flagIsTrue(meta.archived);
  const subtitle = meta.subtitle || '';
  const date = meta.date ? formatDate(meta.date) : '';
  const isoDate = meta.date ? formatISODate(meta.date) : '';
  const readTime = meta.readTime ? `${meta.readTime} min read` : '';
  const cover = meta.cover || '';
  const tags = Array.isArray(meta.tags) ? meta.tags : [];
  const seoTitle = meta.seoTitle || title;
  const seoDescription = meta.seoDescription || subtitle || '';
  const canonicalUrl = `https://jcosta.tech/writing/${slug}/`;
  const ogVariant = cover ? ogCover(cover, COVER_META) : null;
  const coverUrl = cover
    ? `https://jcosta.tech${ogVariant ? ogVariant.src : cover}`
    : `https://jcosta.tech${SOCIAL_CARD.src}`;
  // Dimensions are only known for the generated share-card variant and the
  // default card; an unoptimized cover goes out without them.
  const ogSize = ogVariant || (cover ? null : SOCIAL_CARD);
  // `updated:` only counts when later than `date:` (same rule as the sitemap
  // lastmod), so a stale leftover never puts dateModified before datePublished.
  const updatedISO = meta.updated ? formatISODate(meta.updated) : '';
  const modifiedDate = updatedISO > isoDate ? updatedISO : isoDate;

  // Serve the 720px WebP variant when one exists (og:image uses the
  // 1200px JPEG variant instead; some crawlers skip WebP). width/height prevent
  // the article shifting down when the cover loads.
  const coverVariant = cover ? webpCover(cover, COVER_META) : null;
  const coverHTML = cover
    ? (coverVariant
        ? `<img class="post-cover" src="${escapeHtml(coverVariant.src)}" alt="${escapeHtml(title)}" width="${coverVariant.width}" height="${coverVariant.height}" fetchpriority="high">`
        : `<img class="post-cover" src="${escapeHtml(cover)}" alt="${escapeHtml(title)}" fetchpriority="high">`)
    : '';

  const subtitleHTML = subtitle
    ? `<p class="post-subtitle">${escapeHtml(subtitle)}</p>`
    : '';

  const tagsHTML = tags.length > 0
    ? `<div class="post-tags">${tags.map(t => `<a class="post-tag" href="/writing/tags/${slugifyTag(t)}/">${escapeHtml(t.trim())}</a>`).join('\n          ')}</div>`
    : '';

  const SEP = '<span class="post-meta-sep">&middot;</span>';
  // Only show "Updated" when it is later than the publication date.
  const updatedHTML = updatedISO > isoDate
    ? `<span class="post-updated">Updated <time datetime="${updatedISO}">${formatDate(updatedISO)}</time></span>`
    : '';
  const metaHTML = [
    '<a class="post-author" href="/about.html" rel="author">John Costa</a>',
    date ? `<time class="post-date" datetime="${isoDate}">${date}</time>` : '',
    readTime ? `<span class="post-read-time">${readTime}</span>` : '',
    updatedHTML,
  ].filter(Boolean).join(`\n          ${SEP}\n          `);
  // The search snippet doubles as a visible summary: a reader (or an answer
  // engine) gets the point of the post before the story starts.
  const ledeHTML = meta.seoDescription && meta.seoDescription !== subtitle
    ? `<p class="post-lede">${escapeHtml(meta.seoDescription)}</p>\n        `
    : '';

  const structuredData = jsonLd([{
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: title,
    description: seoDescription,
    image: coverUrl,
    datePublished: isoDate,
    // a later `updated:` overrides; defaults to the publication date
    dateModified: modifiedDate,
    author: PERSON_REF,
    publisher: PERSON_REF,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
  }, breadcrumb([
    ['Home', 'https://jcosta.tech/'],
    ['Writing', 'https://jcosta.tech/writing.html'],
    [title, canonicalUrl],
  ])]);

  return `<!DOCTYPE html>
<html lang="en">
<head>
${HEAD_COMMON_HTML}
  <title>${escapeHtml(pageTitle(seoTitle))}</title>

  <meta name="description" content="${escapeHtml(seoDescription)}">${draft ? '\n  <meta name="robots" content="noindex, nofollow">' : archived ? '\n  <meta name="robots" content="noindex, follow">' : ''}
  <link rel="canonical" href="${canonicalUrl}">
  <meta property="og:title" content="${escapeHtml(seoTitle)}">
  <meta property="og:description" content="${escapeHtml(seoDescription)}">
  <meta property="og:image" content="${escapeHtml(coverUrl)}">${ogSize ? `\n  <meta property="og:image:width" content="${ogSize.width}">\n  <meta property="og:image:height" content="${ogSize.height}">` : ''}
  <meta property="og:image:alt" content="${escapeHtml(title)}">
  <meta property="og:url" content="${canonicalUrl}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${SITE_NAME}">${isoDate ? `\n  <meta property="article:published_time" content="${isoDate}">\n  <meta property="article:modified_time" content="${modifiedDate}">` : ''}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(seoTitle)}">
  <meta name="twitter:description" content="${escapeHtml(seoDescription)}">
  <meta name="twitter:image" content="${escapeHtml(coverUrl)}">

  <script type="application/ld+json">
  ${structuredData}
  </script>

  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="alternate" type="application/rss+xml" title="John Costa" href="/feed.xml">
  <link rel="alternate" type="text/markdown" href="index.md">
${HEAD_FONTS_HTML}
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/styles/post.css">
</head>
<body>
  <a href="#main-content" class="skip-link">Skip to content</a>
  ${NAV_HTML}

  <main id="main-content" class="container">
    <article>
      <header class="post-hero">
        ${coverHTML}
        <div class="post-meta">
          ${metaHTML}
        </div>
        <h1 class="post-title">${escapeHtml(title)}</h1>
        ${subtitleHTML}
        ${tagsHTML}
      </header>

      <div class="post-body">
        ${ledeHTML}${bodyHTML}
      </div>
    </article>

    <div class="post-endmatter">
      <div class="post-share">
        <button type="button" class="copy-link-btn" id="copy-link-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
          <span>Copy link</span>
        </button>
      </div>

      <div class="subscribe-embed">
        <p class="subscribe-desc">Enjoyed this? Get new posts by email:</p>
        <form class="subscribe-form" action="https://johncosta514750.substack.com/subscribe" method="get" target="_blank" rel="noopener">
          <input type="email" name="email" required placeholder="you@example.com" autocomplete="email" aria-label="Email address">
          <button type="submit" class="btn btn-primary">Subscribe</button>
        </form>
        <p class="subscribe-note">Delivered via Substack. Unsubscribe anytime.</p>
      </div>

${generateRelatedPostsHTML(relatedPosts)}
    </div>

    <div class="post-footer">
      <a href="/writing.html" class="post-back-link">&larr; All writing</a>
    </div>
    ${FOOTER_HTML}
  </main>

  <script>
    (function () {
      var btn = document.getElementById('copy-link-btn');
      if (!btn) return;
      var label = btn.querySelector('span');
      btn.addEventListener('click', function () {
        if (!navigator.clipboard || !navigator.clipboard.writeText) {
          label.textContent = 'Copy failed';
          setTimeout(function () { label.textContent = 'Copy link'; }, 2000);
          return;
        }
        navigator.clipboard.writeText(window.location.href).then(function () {
          label.textContent = 'Copied!';
          setTimeout(function () { label.textContent = 'Copy link'; }, 2000);
        }).catch(function () {
          label.textContent = 'Copy failed';
          setTimeout(function () { label.textContent = 'Copy link'; }, 2000);
        });
      });
    })();
  </script>
</body>
</html>`;
}

// ── Build ───────────────────────────────────────────────────────────

function buildPosts() {
  const files = readdirSync(POSTS_DIR).filter(f => f.endsWith('.md')).sort();

  if (files.length === 0) {
    console.log('No markdown files found in posts/');
    return;
  }

  // First pass: parse all posts and collect metadata (needed for related posts)
  const allPosts = [];
  for (const file of files) {
    const slug = slugFromFilename(file);
    const raw = readFileSync(join(POSTS_DIR, file), 'utf-8');
    const { meta, content } = parseFrontmatter(raw);
    const bodyHTML = marked(content);
    const tags = Array.isArray(meta.tags) ? meta.tags : [];
    allPosts.push({ slug, meta, bodyHTML, tags });
  }

  // Build metadata for related post lookups and posts.json
  const postsMeta = allPosts.map(p => ({
    slug: p.slug,
    title: (p.meta.title || '').trim(),
    subtitle: p.meta.subtitle || '',
    date: p.meta.date ? formatISODate(p.meta.date) : '',
    readTime: p.meta.readTime ? `${p.meta.readTime} min` : '',
    url: `/writing/${p.slug}/`,
    coverImage: p.meta.cover || '',
    tags: p.tags,
    archived: flagIsTrue(p.meta.archived),
    // draft: true — the page still builds (local preview, noindex) but the
    // post stays out of posts.json, tag pages, and related posts.
    draft: flagIsTrue(p.meta.draft),
  }));

  postsMeta.sort(compareDatesDesc);

  // Second pass: render HTML pages with related posts
  for (const post of allPosts) {
    const relatedPosts = computeRelatedPosts(postsMeta, post.slug);
    const html = buildPostHTML(post.meta, post.bodyHTML, post.slug, relatedPosts);

    const outDir = join(WRITING_DIR, post.slug);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'index.html'), html, 'utf-8');
    // Raw-markdown endpoint (llms.txt points here): /writing/<slug>/index.md
    copyFileSync(join(POSTS_DIR, `${post.slug}.md`), join(outDir, 'index.md'));
    console.log(`  built: writing/${post.slug}/index.html`);
  }

  // Tag landing pages: /writing/tags/<tag>/ listing visible posts.
  const TAGS_DIR = join(WRITING_DIR, 'tags');
  const tagMap = new Map();
  for (const p of postsMeta) {
    if (p.archived || p.draft) continue;
    for (const t of p.tags || []) {
      const key = String(t).trim();
      if (!key) continue;
      if (!tagMap.has(key)) tagMap.set(key, []);
      tagMap.get(key).push(p);
    }
  }
  // Merge spellings that collide on the same slug (first spelling wins,
  // posts merged) so tag pages and tags.json agree on names and counts.
  const tagsBySlug = new Map();
  for (const [tag, posts] of tagMap) {
    const slug = slugifyTag(tag);
    if (!slug) continue;
    if (!tagsBySlug.has(slug)) tagsBySlug.set(slug, { tag, posts: [...posts] });
    else tagsBySlug.get(slug).posts.push(...posts);
  }
  for (const entry of tagsBySlug.values()) {
    // A post tagged with two spellings of the same tag lands twice in the
    // merged list; keep the first occurrence per slug.
    const seen = new Set();
    entry.posts = entry.posts.filter((p) => !seen.has(p.slug) && !!seen.add(p.slug));
    entry.posts.sort(compareDatesDesc);
  }

  const validTagSlugs = new Set(tagsBySlug.keys());
  for (const [slug, { tag, posts }] of tagsBySlug) {
    const dir = join(TAGS_DIR, slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), buildTagPageHTML(tag, posts), 'utf-8');
  }
  console.log(`  built: ${validTagSlugs.size} tag pages under writing/tags/`);

  writeFileSync(join(WRITING_DIR, 'index.html'), REDIRECT_STUB, 'utf-8');
  mkdirSync(TAGS_DIR, { recursive: true });
  writeFileSync(join(TAGS_DIR, 'index.html'), REDIRECT_STUB, 'utf-8');

  // Tag frequencies for the writing-page tag cloud (visible posts only)
  const tagsJSON = JSON.stringify({
    tags: [...tagsBySlug.entries()]
      .map(([slug, { tag, posts }]) => ({ tag, slug, count: posts.length }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
  }, null, 2) + '\n';
  writeFileSync(join(DATA_DIR, 'tags.json'), tagsJSON, 'utf-8');

  // Prune generated pages whose source post was deleted or renamed, so the
  // old URL doesn't stay live with a stale canonical. Only pages carrying
  // this generator's fingerprint (the canonical link the template always
  // emits) are deleted; anything else gets a loud warning instead.
  //
  // validSlugs comes from allPosts, so it includes drafts: a draft's preview
  // dir must survive this prune. Caveat: CI's daily build only sees committed
  // files, so a committed preview dir whose draft .md was never committed
  // WOULD be pruned there — commit the .md alongside the dir (or neither).
  const validSlugs = new Set(allPosts.map((p) => p.slug));
  for (const entry of readdirSync(WRITING_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(WRITING_DIR, entry.name);
    const decision = shouldPruneDir(dir, entry.name, validSlugs);
    if (decision === 'skip') continue;
    if (decision === 'keep-warn') {
      console.warn(`  warning: writing/${entry.name}/ has no posts/ source but doesn't look generated; leaving it alone`);
      continue;
    }
    rmSync(dir, { recursive: true });
    console.log(`  pruned: writing/${entry.name}/ (no posts/${entry.name}.md)`);
  }

  // Prune tag pages whose tag disappeared from every visible post.
  if (existsSync(TAGS_DIR)) {
    for (const entry of readdirSync(TAGS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || validTagSlugs.has(entry.name)) continue;
      const dir = join(TAGS_DIR, entry.name);
      const indexPath = join(dir, 'index.html');
      const fingerprint = `<link rel="canonical" href="https://jcosta.tech/writing/tags/${entry.name}/">`;
      if (!existsSync(indexPath) || !readFileSync(indexPath, 'utf-8').includes(fingerprint)) {
        console.warn(`  warning: writing/tags/${entry.name}/ doesn't look generated; leaving it alone`);
        continue;
      }
      rmSync(dir, { recursive: true });
      console.log(`  pruned: writing/tags/${entry.name}/ (tag no longer used)`);
    }
  }

  // Write data/posts.json (strip tags, slug, archived, draft — not needed downstream)
  const visiblePosts = postsMeta.filter(p => !p.archived && !p.draft);
  const postsJSON = JSON.stringify({
    posts: visiblePosts.map(({ tags, slug, archived, draft, ...rest }) => rest),
  }, null, 2) + '\n';
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(join(DATA_DIR, 'posts.json'), postsJSON, 'utf-8');

  console.log(`\n  wrote: data/posts.json (${visiblePosts.length} posts, ${postsMeta.length - visiblePosts.length} archived/draft)`);
  console.log('  done.');
}

buildPosts();
