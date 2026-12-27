import { strict as assert } from 'assert';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';
import { tmpdir } from 'os';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { marked } from 'marked';
import { createRenderer, computeRelatedPosts, shouldPruneDir } from './lib/posts.mjs';
import { escapeXml, toRfc822 } from './lib/xml.mjs';
import { deriveOssStats, qualifyingPRs, uniqueByUrl, mergedRanges, carryOverPRs, MIN_STARS } from './lib/oss-stats.mjs';
import { renderWritingListHTML } from './lib/post-list.mjs';
import { parsePins, pinMismatches } from './lib/pins.mjs';
import { commitsAhead, unpushedReason, strayPostFiles } from './lib/push-state.mjs';
import { matchDrafts } from './lib/vault-drafts.mjs';
import { mergeProjectMeta } from './lib/projects.mjs';
import { stampAssetVersions, localAssetRefs } from './lib/assets.mjs';
import { assemble, brokenLinks, PUBLIC_FILES } from './assemble-site.mjs';
import { CHROME_PAGES } from './lib/pages.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// ── Tests ──

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err.message}`);
  }
}

console.log('shouldPruneDir');
const TMP = mkdtempSync(join(tmpdir(), 'pipeline-test-'));
test('deletes a dir carrying the generator fingerprint', () => {
  const dir = join(TMP, 'old-post');
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'),
    '<html><head><link rel="canonical" href="https://jcosta.tech/writing/old-post/"></head></html>');
  assert.equal(shouldPruneDir(dir, 'old-post', new Set()), 'delete');
});
test('keep-warns when index.html is missing', () => {
  const dir = join(TMP, 'no-index');
  mkdirSync(dir);
  assert.equal(shouldPruneDir(dir, 'no-index', new Set()), 'keep-warn');
});
test('keep-warns when the fingerprint is missing', () => {
  const dir = join(TMP, 'hand-made');
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), '<html><body>hand-authored page</body></html>');
  assert.equal(shouldPruneDir(dir, 'hand-made', new Set()), 'keep-warn');
});
test('skips names in validSlugs', () => {
  assert.equal(shouldPruneDir(join(TMP, 'live-post'), 'live-post', new Set(['live-post'])), 'skip');
});
test('skips the tags dir', () => {
  assert.equal(shouldPruneDir(join(TMP, 'tags'), 'tags', new Set()), 'skip');
});
test('tag dirs: deletes on the tag-page fingerprint, keep-warns on a post fingerprint, skips live tags', () => {
  const tagsDir = join(TMP, 'tags-section');
  mkdirSync(join(tagsDir, 'old-tag'), { recursive: true });
  writeFileSync(join(tagsDir, 'old-tag', 'index.html'),
    '<link rel="canonical" href="https://jcosta.tech/writing/tags/old-tag/">');
  assert.equal(shouldPruneDir(join(tagsDir, 'old-tag'), 'old-tag', new Set(), 'writing/tags'), 'delete');
  mkdirSync(join(tagsDir, 'odd'));
  writeFileSync(join(tagsDir, 'odd', 'index.html'), '<link rel="canonical" href="https://jcosta.tech/writing/odd/">');
  assert.equal(shouldPruneDir(join(tagsDir, 'odd'), 'odd', new Set(), 'writing/tags'), 'keep-warn');
  assert.equal(shouldPruneDir(join(tagsDir, 'ai'), 'ai', new Set(['ai']), 'writing/tags'), 'skip');
  // A tag literally named "tags" is a real tag page, not the tags root.
  mkdirSync(join(tagsDir, 'tags'));
  writeFileSync(join(tagsDir, 'tags', 'index.html'), '<link rel="canonical" href="https://jcosta.tech/writing/tags/tags/">');
  assert.equal(shouldPruneDir(join(tagsDir, 'tags'), 'tags', new Set(), 'writing/tags'), 'delete');
});
rmSync(TMP, { recursive: true, force: true });

console.log('\nmarkdown renderer');
marked.setOptions({ renderer: createRenderer(), gfm: true, breaks: false });
test('escapes HTML inside code blocks', () => {
  const html = marked('```js\n<script>alert(1)</script>\n```');
  assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert(!html.includes('<script>'));
  assert(html.includes('data-lang="js"'));
});
test('code blocks without a language get no data-lang attribute', () => {
  const html = marked('```\nplain\n```');
  assert(html.includes('<pre><code>plain'));
});
test('images render lazy-loading with escaped attributes', () => {
  const html = marked('![alt "quoted"](/img/x.png "the title")');
  assert(html.includes('src="/img/x.png"'));
  assert(html.includes('alt="alt &quot;quoted&quot;"'));
  assert(html.includes('title="the title"'));
  assert(html.includes('loading="lazy"'));
});

test('site-relative images get intrinsic width and height', () => {
  marked.setOptions({ renderer: createRenderer({ root: ROOT }), gfm: true, breaks: false });
  const html = marked('![card](/assets/social-card.png)');
  assert(html.includes('width="1200" height="630"'), html);
  assert(!marked('![x](https://example.com/x.png)').includes('width='));
  marked.setOptions({ renderer: createRenderer(), gfm: true, breaks: false });
});

console.log('\ncomputeRelatedPosts');
const POSTS = [
  { slug: 'a', date: '2026-01-05', tags: ['x', 'y'] },
  { slug: 'b', date: '2026-01-04', tags: ['x', 'y'] },
  { slug: 'c', date: '2026-01-03', tags: ['x'] },
  { slug: 'd', date: '2026-01-02', tags: ['y'] },
  { slug: 'e', date: '2026-01-06', tags: ['x', 'y'], archived: true },
  { slug: 'f', date: '2026-01-07', tags: ['z'] },
  { slug: 'g', date: '2025-12-30', tags: ['x'] },
  { slug: 'h', date: '2026-01-08', tags: ['x', 'y'], draft: true },
];
test('ranks by tag overlap then recency, excludes self, caps at 3', () => {
  const related = computeRelatedPosts(POSTS, 'a');
  assert.deepEqual(related.map(p => p.slug), ['b', 'c', 'd']);
});
test('excludes archived posts and posts with no overlap', () => {
  const slugs = computeRelatedPosts(POSTS, 'a', 10).map(p => p.slug);
  assert(!slugs.includes('e'), 'archived post included');
  assert(!slugs.includes('f'), 'zero-overlap post included');
});
test('excludes draft posts', () => {
  // 'h' has the highest overlap and the newest date: it would rank first
  // if the draft filter were broken.
  const slugs = computeRelatedPosts(POSTS, 'a', 10).map(p => p.slug);
  assert(!slugs.includes('h'), 'draft post included');
});
test('respects a custom limit', () => {
  assert.equal(computeRelatedPosts(POSTS, 'a', 1).length, 1);
});
test('returns [] for a post with no tags', () => {
  assert.deepEqual(computeRelatedPosts([{ slug: 'solo', date: '2026-01-01', tags: [] }], 'solo'), []);
});

console.log('\nescapeXml');
test('escapes all five special characters', () => {
  assert.equal(escapeXml(`&<>"'`), '&amp;&lt;&gt;&quot;&apos;');
});
test('passes clean strings through', () => {
  assert.equal(escapeXml('hello world'), 'hello world');
});

console.log('\ntoRfc822');
test('formats a plain date as RFC-822 midnight UTC', () => {
  assert.equal(toRfc822('2026-06-08'), 'Mon, 08 Jun 2026 00:00:00 GMT');
});
test('tolerates a time component (strips it, formats midnight UTC)', () => {
  assert.equal(toRfc822('2026-06-08T10:00:00Z'), 'Mon, 08 Jun 2026 00:00:00 GMT');
});

console.log('\nderiveOssStats');
const PRS = [
  { repo: 'big/repo', stars: 6000, language: 'Go' },
  { repo: 'many/prs', stars: 300, language: 'TypeScript' },
  { repo: 'many/prs', stars: 300, language: 'TypeScript' },
  { repo: 'many/prs', stars: 300, language: 'TypeScript' },
  { repo: 'many/prs', stars: 300, language: 'TypeScript' },
  { repo: 'mid/one', stars: 500, language: 'Rust' },
  { repo: 'small/lib', stars: 100, language: 'JavaScript' },
  { repo: 'small/lib', stars: 120, language: 'JavaScript' },
];
test('counts PRs, repos, and languages', () => {
  const { stats } = deriveOssStats(PRS);
  assert.equal(stats.prsMerged, 8);
  assert.equal(stats.repos, '4+');
  assert.equal(stats.languages, 4);
});
test('ranks by stars * sqrt(prCount), so PR volume can outrank raw stars', () => {
  const { contributions } = deriveOssStats(PRS);
  // Scores: big/repo 6000, many/prs 300*sqrt(4)=600, mid/one 500, small/lib 120*sqrt(2)≈170
  assert.deepEqual(contributions.map(c => c.repo), ['big/repo', 'prs', 'one', 'lib']);
});
test('repos with >= 5000 stars keep their full name, others just the short name', () => {
  const { contributions } = deriveOssStats(PRS);
  assert.equal(contributions[0].repo, 'big/repo');
  assert.equal(contributions[1].repo, 'prs');
});
test('uses the latest star count and formats stars', () => {
  const { contributions } = deriveOssStats(PRS);
  const lib = contributions.find(c => c.repo === 'lib');
  assert.equal(lib.stars, '120');
  assert.equal(contributions[0].stars, '6k');
});
test('includes the prs count only for repos with >= 2 PRs', () => {
  const { contributions } = deriveOssStats(PRS);
  assert.equal(contributions.find(c => c.repo === 'prs').prs, 4);
  assert(!('prs' in contributions.find(c => c.repo === 'one')));
});
test('caps contributions at 8 but keeps allContributions complete', () => {
  const prs = Array.from({ length: 10 }, (_, i) => ({ repo: `owner/repo${i}`, stars: 100 + i, language: 'Go' }));
  const { contributions, allContributions } = deriveOssStats(prs);
  assert.equal(contributions.length, 8);
  assert.equal(allContributions.length, 10);
});

console.log('\nqualifyingPRs');
test('keeps merged PRs to repos at or above MIN_STARS, newest first, flattened', () => {
  const node = (url, stars, mergedAt, lang) => ({
    url, title: 't', number: 1, mergedAt,
    repository: { nameWithOwner: 'o/r', stargazerCount: stars, primaryLanguage: lang ? { name: lang } : null },
  });
  const rows = qualifyingPRs([
    node('a', MIN_STARS, '2026-01-01T00:00:00Z', 'Go'),
    node('b', MIN_STARS - 1, '2026-02-01T00:00:00Z', 'Go'),
    node('c', 5000, '2026-03-01T00:00:00Z', null),
    node('d', 5000, null, 'Go'),
  ]);
  assert.deepEqual(rows.map(r => r.url), ['c', 'a']);
  assert.deepEqual(rows[0], { url: 'c', title: 't', mergedAt: '2026-03-01T00:00:00Z', repo: 'o/r', number: 1, stars: 5000, language: '' });
});

test('uniqueByUrl drops a row the search returned twice, keeping first-seen order', () => {
  // ab54141 shipped 500 rows with only 499 unique URLs; the count check must see 499.
  const rows = uniqueByUrl([{ url: 'a', n: 1 }, { url: 'b' }, { url: 'a', n: 2 }, { url: 'c' }]);
  assert.deepEqual(rows.map((r) => r.url), ['a', 'b', 'c']);
  assert.equal(rows[0].n, 2);
});

test('strayPostFiles flags every changed post except the one being published', () => {
  const porcelain = [
    ' M posts/this-post.md',
    '?? posts/next-draft.md',
    ' D posts/old.md',
    'R  posts/a.md -> posts/b.md',
  ].join('\n') + '\n';
  assert.deepEqual(strayPostFiles(porcelain, 'this-post'), ['posts/next-draft.md', 'posts/old.md', 'posts/b.md']);
  assert.deepEqual(strayPostFiles('?? posts/this-post.md\n', 'this-post'), []);
});

test('matchDrafts moves only drafts named for the slug and reports siblings', () => {
  const files = [
    '2026-08-28-hardening-murmur-against-crashes.md',
    'hardening-murmur-against-crashes.linkedin.md',
    '2026-08-28-hardening-murmur-against-real-hardware.md',
    '2026-08-28-hardening-murmurs-audio-engine.md',
    'unrelated-post.md',
  ];
  assert.deepEqual(matchDrafts(files, 'hardening-murmur-against-crashes'), {
    move: ['2026-08-28-hardening-murmur-against-crashes.md', 'hardening-murmur-against-crashes.linkedin.md'],
    near: ['2026-08-28-hardening-murmur-against-real-hardware.md'],
  });
});

test('mergedRanges covers all time with no gaps: before 2026, each finished month, then the current month open-ended', () => {
  assert.deepEqual(mergedRanges(new Date('2026-01-10T00:00:00Z')), ['<2026-01-01', '>=2026-01-01']);
  assert.deepEqual(mergedRanges(new Date('2026-03-15T12:00:00Z')),
    ['<2026-01-01', '2026-01-01..2026-01-31', '2026-02-01..2026-02-28', '>=2026-03-01']);
  const y27 = mergedRanges(new Date('2027-01-05T00:00:00Z'));
  assert.equal(y27.length, 14);
  assert.deepEqual(y27.slice(-2), ['2026-12-01..2026-12-31', '>=2027-01-01']);
});

test('publish-post exits 1 on an unknown flag before doing anything', () => {
  // A typo like --skip-pus used to be ignored, so the run pushed to main.
  assert.throws(
    () => execFileSync('node', [join(ROOT, 'scripts', 'publish-post.mjs'), 'no-such-slug', '--skip-pus'], { stdio: 'pipe' }),
    (err) => err.status === 1 && /Unknown flag\(s\): --skip-pus/.test(err.stderr.toString()),
  );
});

test('carryOverPRs keeps every vanished PR and follows a renamed repo', () => {
  const row = (repo, number, mergedAt, stars = 500) => ({ url: `https://github.com/${repo}/pull/${number}`, repo, number, mergedAt, stars });
  const previous = [row('o/unindexed', 1, '2026-11-03T00:00:00Z'), row('o/gone', 2, '2026-11-04T00:00:00Z'), row('o/old', 3, '2026-11-05T00:00:00Z'), row('o/old', 4, '2026-11-06T00:00:00Z')];
  const current = [row('o/new', 4, '2026-11-06T00:00:00Z', 900), row('o/live', 5, '2026-12-01T00:00:00Z')];
  const live = new Map([['o/unindexed', { repo: 'o/unindexed', stars: 61452 }], ['o/old', { repo: 'o/new', stars: 40 }]]);
  const rows = carryOverPRs(previous, current, live);
  // o/old#4 is the search's o/new#4: one row, the search's. o/gone (404) stays as it was.
  assert.deepEqual(rows.map((r) => `${r.repo}#${r.number}`), ['o/live#5', 'o/new#4', 'o/new#3', 'o/gone#2', 'o/unindexed#1']);
  assert.deepEqual(rows.map((r) => r.stars), [500, 900, 40, 500, 61452]);
  assert.equal(carryOverPRs(previous, []).length, previous.length);
});

console.log('\nrenderWritingListHTML');
test('renders a writing-item per post, escaped, with empty-thumb fallback', () => {
  const html = renderWritingListHTML([
    { url: '/writing/x/', title: 'A & B', subtitle: 'sub', date: '2026-03-14', readTime: '5 min', coverImage: '' },
  ], {});
  assert(html.includes('class="writing-item"'));
  assert(html.includes('A &amp; B'));
  assert(html.includes('Mar 14, 2026'));
  assert(html.includes('writing-thumb-empty'));
});
test('uses the webp thumb variant when cover meta has one', () => {
  const html = renderWritingListHTML([
    { url: '/writing/x/', title: 't', subtitle: 's', date: '2026-03-14', readTime: '5 min', coverImage: '/assets/covers/x.png' },
  ], { x: { thumbWidth: 300, thumbHeight: 150 } });
  assert(html.includes('src="/assets/covers/webp/x-thumb.webp"'));
  assert(html.includes('width="300" height="150"'));
});

console.log('\nrequirements pins vs venv');
test('parsePins reads name==version and skips comments and blanks', () => {
  assert.deepEqual(parsePins('# c\n\npython-substack==0.1.21\nmarkdown-it-py==4.0.0\nrequests\n'),
    { 'python-substack': '0.1.21', 'markdown-it-py': '4.0.0' });
});
test('parsePins reads the hashed uv lock and skips --hash and # via lines', () => {
  const lock = [
    '# This file was autogenerated by uv via the following command:',
    '#    uv pip compile scripts/requirements.in --universal --generate-hashes -o scripts/requirements.txt',
    'certifi==2026.11.20 \\',
    '    --hash=sha256:0cf3cae568d36aa9576b28dfb35f11328f1cb974ca7647d9475ebb86c75ac6e3 \\',
    '    --hash=sha256:63bf2ead4c879426ebf22ef2a781eeb4aa3b4ae798a0435506f8687fd5bb9b63',
    '    # via requests',
    'markdown-it-py==4.2.0 \\',
    '    --hash=sha256:0cf3cae568d36aa9576b28dfb35f11328f1cb974ca7647d9475ebb86c75ac6e3',
    '    # via',
    '    #   -r scripts/requirements.in',
    '    #   python-substack',
    '',
  ].join('\n');
  assert.deepEqual(parsePins(lock), { certifi: '2026.11.20', 'markdown-it-py': '4.2.0' });
});
test('parsePins sees every package in the committed lock, top-level pins included', () => {
  const pins = parsePins(readFileSync(join(ROOT, 'scripts', 'requirements.txt'), 'utf-8'));
  for (const name of ['python-substack', 'python-frontmatter', 'markdown-it-py', 'requests', 'urllib3']) {
    assert(pins[name], `${name} missing from parsed lock`);
  }
  assert(Object.values(pins).every((v) => /^[0-9][0-9A-Za-z.+!-]*$/.test(v)), 'a parsed version is not a bare version');
});
test('pinMismatches reports drifted and missing packages, nothing when they match', () => {
  const pins = { 'python-substack': '0.1.21', 'python-frontmatter': '1.1.0' };
  assert.deepEqual(pinMismatches(pins, { 'python-substack': '0.1.21', 'python-frontmatter': '1.1.0' }), []);
  assert.deepEqual(pinMismatches(pins, { 'python-substack': '0.10.0', 'python-frontmatter': null }), [
    'python-substack: pinned 0.1.21, installed 0.10.0',
    'python-frontmatter: pinned 1.1.0, installed none',
  ]);
});

console.log('\npush state (stubbed git)');
// Fake git: `ahead` is the @{u}..HEAD count (null = no upstream), `onRemote`
// is whether the post page exists in the upstream tree.
const fakeGit = ({ ahead, onRemote }) => (args) => {
  if (args[0] === 'rev-list') {
    if (ahead === null) throw new Error('no upstream');
    return `${ahead}\n`;
  }
  if (args[0] === 'cat-file') {
    if (!onRemote) throw new Error('missing');
    return '';
  }
  throw new Error(`unexpected git ${args.join(' ')}`);
};
test('commitsAhead reads rev-list @{u}..HEAD', () => {
  assert.equal(commitsAhead(fakeGit({ ahead: 2, onRemote: true })), 2);
});
test('already-committed but unpushed post blocks cross-posts', () => {
  assert.match(unpushedReason(fakeGit({ ahead: 1, onRemote: false }), 'x'), /not on the remote/);
});
test('missing upstream blocks cross-posts', () => {
  assert.match(unpushedReason(fakeGit({ ahead: null, onRemote: true }), 'x'), /no upstream/);
});
test('in sync but page absent upstream blocks cross-posts', () => {
  assert.match(unpushedReason(fakeGit({ ahead: 0, onRemote: false }), 'x'), /writing\/x\/index\.html/);
});
test('pushed post allows cross-posts', () => {
  assert.equal(unpushedReason(fakeGit({ ahead: 0, onRemote: true }), 'x'), null);
});

// ── Draft mechanism, end to end ──
// Drops a real draft post into posts/, runs the generators, and asserts the
// draft builds a noindex preview page while staying out of every listing.
// The finally block removes the draft and re-runs the generators, which
// restores (and prunes) everything even when an assertion failed.
console.log('\ndraft posts (integration)');
{
  const DRAFT_SLUG = 'zz-pipeline-test-draft';
  const DRAFT_TAG = 'zz-pipeline-test-draft-tag';
  const draftMd = join(ROOT, 'posts', `${DRAFT_SLUG}.md`);
  const run = (script) =>
    execFileSync('node', [join(ROOT, 'scripts', script)], { cwd: ROOT, stdio: 'pipe' });
  // Self-heal residue from a run killed before its finally block (SIGKILL
  // skips finally): remove any leftover draft before starting.
  rmSync(draftMd, { force: true });
  rmSync(join(ROOT, 'writing', DRAFT_SLUG), { recursive: true, force: true });
  try {
    writeFileSync(draftMd, [
      '---',
      'title: "ZZ Pipeline Test Draft"',
      'subtitle: "Temporary post written by pipeline.test.mjs"',
      'date: 2026-01-01',
      'readTime: 1',
      `tags: ["${DRAFT_TAG}"]`,
      'draft: true',
      '---',
      'Draft body. If this file is committed, a test crashed; delete it.',
      '',
    ].join('\n'), 'utf-8');
    run('build-posts.mjs');
    run('generate-feed.mjs');

    test('draft still builds a preview page, with noindex', () => {
      const page = readFileSync(join(ROOT, 'writing', DRAFT_SLUG, 'index.html'), 'utf-8');
      assert(page.includes('<meta name="robots" content="noindex, nofollow">'), 'missing noindex');
      assert(page.includes(`https://jcosta.tech/writing/${DRAFT_SLUG}/`), 'missing canonical');
    });
    test('draft stays out of posts.json and tags.json', () => {
      assert(!readFileSync(join(ROOT, 'data', 'posts.json'), 'utf-8').includes(DRAFT_SLUG));
      assert(!readFileSync(join(ROOT, 'data', 'tags.json'), 'utf-8').includes(DRAFT_TAG));
    });
    test('every published post is in the feed, sitemap, llms.txt and llms-full.txt', () => {
      const { posts } = JSON.parse(readFileSync(join(ROOT, 'data', 'posts.json'), 'utf-8'));
      for (const f of ['feed.xml', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
        const text = readFileSync(join(ROOT, f), 'utf-8');
        for (const p of posts) assert(text.includes(`https://jcosta.tech${p.url}`), `${f} is missing ${p.url}`);
      }
    });
    test('every page is in the sitemap and llms.txt', () => {
      for (const f of ['sitemap.xml', 'llms.txt']) {
        const text = readFileSync(join(ROOT, f), 'utf-8');
        for (const page of CHROME_PAGES.filter((p) => p !== '404.html')) {
          assert(text.includes(`https://jcosta.tech/${page === 'index.html' ? '' : page}`), `${f} is missing ${page}`);
        }
      }
    });
    test('draft creates no tag page', () => {
      assert(!existsSync(join(ROOT, 'writing', 'tags', DRAFT_TAG)));
    });
    test('draft stays out of feed.xml, sitemap.xml, and llms.txt', () => {
      for (const f of ['feed.xml', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
        assert(!readFileSync(join(ROOT, f), 'utf-8').includes(DRAFT_SLUG), `${f} contains draft`);
      }
    });
  } finally {
    rmSync(draftMd, { force: true });
    // Regenerate without the draft: prunes the preview dir and undoes any
    // listing leak a failed assertion just reported.
    run('build-posts.mjs');
    run('generate-feed.mjs');
  }
  test('cleanup: preview dir pruned once the draft .md is gone', () => {
    assert(!existsSync(join(ROOT, 'writing', DRAFT_SLUG)));
  });
}

console.log('\nsite assembly');
{
  const out = mkdtempSync(join(tmpdir(), 'site-test-'));
  try {
    assemble(ROOT, out);
    test('every CHROME_PAGES page and public file is deployed', () => {
      for (const file of [...CHROME_PAGES, ...PUBLIC_FILES]) assert(existsSync(join(out, file)), `${file} is not deployed`);
    });
    test('repo internals and full-size covers are not deployed', () => {
      for (const path of ['scripts', 'posts', 'partials', 'CLAUDE.md', 'package.json', 'assets/covers/code-review-canon.png']) {
        assert(!existsSync(join(out, path)), `${path} is deployed`);
      }
      assert(existsSync(join(out, 'assets/covers/og/code-review-canon.jpg')));
    });
    test('no local link is broken', () => assert.deepEqual(brokenLinks(out), []));
    test('brokenLinks reports a missing page and a missing image', () => {
      writeFileSync(join(out, 'about.html'), '<a href="/gone.html">x</a><img src="assets/gone.png"><a href="/groovyfmt/">y</a><a href="/#x">z</a>');
      assert.deepEqual(brokenLinks(out), ['about.html -> /gone.html', 'about.html -> assets/gone.png']);
    });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

console.log('\nassets');
test('stampAssetVersions adds one hash and replaces an old one', () => {
  const once = stampAssetVersions('<link href="styles.css"><script src="/animations.js">', ROOT);
  assert.match(once, /href="styles\.css\?v=[0-9a-f]{10}".*src="\/animations\.js\?v=[0-9a-f]{10}"/);
  assert.equal(stampAssetVersions(once, ROOT), once);
  assert.equal(stampAssetVersions(once.replace(/v=[0-9a-f]+/, 'v=0'), ROOT), once);
});
test('localAssetRefs finds each markdown and HTML image once, not external ones', () => {
  assert.deepEqual(
    localAssetRefs('![a](/assets/post-images/x/0.png) ![b](/assets/post-images/x/0.png "t")\n<img src="/assets/y.gif">\n![c](https://e.com/assets/z.png) [d](/writing/a/)'),
    ['assets/post-images/x/0.png', 'assets/y.gif']);
});

console.log('\nloadCoverMeta');
{
  const { loadCoverMeta } = await import('./lib/covers.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'cover-meta-test-'));
  try {
    test('returns {} when cover-meta.json is missing', () => {
      assert.deepEqual(loadCoverMeta(dir), {});
    });
    test('throws on a corrupt cover-meta.json instead of returning {}', () => {
      mkdirSync(join(dir, 'data'));
      writeFileSync(join(dir, 'data', 'cover-meta.json'), '<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> main\n');
      assert.throws(() => loadCoverMeta(dir), SyntaxError);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log('\npostTagSlugs');
{
  const { postTagSlugs } = await import('./lib/tags.mjs');
  test('one entry per slug, first spelling wins, blanks dropped', () => {
    assert.deepEqual([...postTagSlugs(['AI', 'ai', ' Claude Code ', '  ', 'claude-code'])],
      [['ai', 'AI'], ['claude-code', 'Claude Code']]);
  });
  test('tolerates a missing tags list', () => {
    assert.equal(postTagSlugs(undefined).size, 0);
  });
}

console.log('\nmergeProjectMeta');
test('keeps the last good entry for a repo whose fetch failed, in repo order', () => {
  const previous = { 'o/a': { stars: 1, pushedAt: '2026-01-01' }, 'o/b': { stars: 2, pushedAt: '2026-01-02' }, 'o/gone': { stars: 9, pushedAt: '2026-01-09' } };
  const fetched = { 'o/b': { stars: 3, pushedAt: '2026-02-02' } };
  const merged = mergeProjectMeta(['o/a', 'o/b', 'o/new'], previous, fetched);
  assert.deepEqual(merged, { 'o/a': { stars: 1, pushedAt: '2026-01-01' }, 'o/b': { stars: 3, pushedAt: '2026-02-02' } });
  assert.deepEqual(Object.keys(mergeProjectMeta(['o/b', 'o/a'], {}, { 'o/a': {}, 'o/b': {} })), ['o/b', 'o/a']);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
