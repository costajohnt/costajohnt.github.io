#!/usr/bin/env node
/**
 * publish-post.mjs
 *
 * One-command publish workflow: builds the site, pushes to GitHub,
 * and cross-posts to Substack.
 *
 * Usage:
 *   node scripts/publish-post.mjs <slug>                     # build + push + Substack draft
 *   node scripts/publish-post.mjs <slug> --publish           # build + push + Substack publish
 *   node scripts/publish-post.mjs <slug> --cross-post-all    # also post to Dev.to
 *   node scripts/publish-post.mjs <slug> --devto             # same as --cross-post-all
 *   node scripts/publish-post.mjs <slug> --skip-push         # build only, no git push
 *   node scripts/publish-post.mjs <slug> --skip-substack     # build + push, no Substack
 *
 * Environment variables:
 *   SUBSTACK_COOKIE  - Required for Substack cross-posting
 */

import { execFileSync } from 'child_process';
import { existsSync, mkdirSync, copyFileSync, readdirSync, renameSync, readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { homedir } from 'os';
import { parseFrontmatter, flagIsTrue } from './lib/frontmatter.mjs';
import { parsePins, pinMismatches, PY_INSTALLED_VERSIONS } from './lib/pins.mjs';
import { commitsAhead, unpushedReason, strayPostFiles } from './lib/push-state.mjs';
import { matchDrafts } from './lib/vault-drafts.mjs';
import { localAssetRefs } from './lib/assets.mjs';
import { CHROME_PAGES } from './lib/pages.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');

// Load credentials from the first env file found. The canonical location is
// ~/private-unversioned/jcosta-tech.env: this repo's entire tracked tree is
// published, so credentials should not live one .gitignore slip away from it.
// ROOT/.env still works as a fallback for compatibility.
const envPath = [
  join(homedir(), 'private-unversioned', 'jcosta-tech.env'),
  join(ROOT, '.env'),
].find((p) => existsSync(p));
if (envPath) {
  for (const line of readFileSync(envPath, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    // Strip surrounding quotes
    if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

// Everything the generators write.
const GENERATED = ['writing/', 'data/', 'feed.xml', 'sitemap.xml', 'llms.txt', 'llms-full.txt', ...CHROME_PAGES];

function run(cmd, args, label) {
  console.log(`\n  ${label}...`);
  try {
    execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
    return true;
  } catch (err) {
    console.error(`  Failed: ${label}`);
    return false;
  }
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// git exits 0 even when re-applying an autostash conflicts, leaving unmerged
// files that the build and `git add` would ship.
function exitIfUnmerged() {
  const unmerged = git(['diff', '--name-only', '--diff-filter=U']).trim();
  if (!unmerged) return;
  console.error('  Re-applying local changes after the pull conflicted in:');
  for (const file of unmerged.split('\n')) console.error(`    ${file}`);
  console.error('  Resolve them (the changes are also kept in `git stash list`), then re-run.');
  process.exit(1);
}

function main() {
  const args = process.argv.slice(2);
  const flags = args.filter((a) => a.startsWith('--'));
  const slug = args.find((a) => !a.startsWith('--'));
  const usage = 'Usage: node scripts/publish-post.mjs <slug> [--publish] [--skip-push] [--skip-substack] [--cross-post-all | --devto]';

  // A typo like --skip-pus used to be ignored, so the run pushed to main.
  const known = ['--publish', '--skip-push', '--skip-substack', '--cross-post-all', '--devto'];
  const unknown = flags.filter((f) => !known.includes(f));
  if (unknown.length) {
    console.error(`Unknown flag(s): ${unknown.join(' ')}`);
    console.error(usage);
    process.exit(1);
  }

  if (!slug) {
    console.error(usage);
    process.exit(1);
  }

  const postPath = join(ROOT, 'posts', `${slug}.md`);
  if (!existsSync(postPath)) {
    console.error(`Post not found: ${postPath}`);
    process.exit(1);
  }

  // Never publish a draft: the flag keeps the post out of posts.json, the
  // feed, and the sitemap, so publishing now would ship a hidden post.
  if (flagIsTrue(parseFrontmatter(readFileSync(postPath, 'utf8')).meta.draft)) {
    console.error(`Post "${slug}" is marked draft: true in its frontmatter.`);
    console.error(`Remove the draft line from posts/${slug}.md, then re-run.`);
    process.exit(1);
  }

  const stray = strayPostFiles(git(['status', '--porcelain', '--untracked-files=all', '--', 'posts']), slug);
  if (stray.length) {
    console.error('Other post files have uncommitted changes; publishing would build and ship them:');
    for (const file of stray) console.error(`  ${file}`);
    console.error('Commit, stash, or move them out of posts/, then re-run.');
    process.exit(1);
  }

  // Images the post shows must ship in the same commit, or the live page has
  // a broken image that the local build never reveals.
  const postImages = localAssetRefs(readFileSync(postPath, 'utf8').replace(/^cover:.*$/m, ''));
  const missingImages = postImages.filter((f) => !existsSync(join(ROOT, f)));
  if (missingImages.length) {
    console.error(`posts/${slug}.md refers to files that do not exist:`);
    for (const file of missingImages) console.error(`  ${file}`);
    process.exit(1);
  }

  const skipPush = flags.includes('--skip-push');

  // Only main deploys; a push from any other branch would look published.
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  if (!skipPush && branch !== 'main') {
    console.error(`On branch "${branch}", but only main deploys. Switch to main, or use --skip-push to build only.`);
    process.exit(1);
  }

  const devto = flags.includes('--cross-post-all') || flags.includes('--devto');
  if (devto && !skipPush && !process.env.DEVTO_API_KEY) {
    console.error('DEVTO_API_KEY is not set. Set it, or re-run without --devto / --cross-post-all.');
    process.exit(1);
  }
  const skipSubstack = flags.includes('--skip-substack');
  const substackPublish = flags.includes('--publish');

  console.log(`\nPublishing: ${slug}`);
  console.log(`  Push to GitHub: ${skipPush ? 'no' : 'yes'}`);
  console.log(`  Cross-post to Substack: ${skipSubstack ? 'no' : substackPublish ? 'publish' : 'draft'}`);

  // The Substack scripts run only from the repo venv: every pin in
  // scripts/requirements.txt needs Python >= 3.10, and macOS system python3 is
  // 3.9, so a system-python fallback could never pass the pin check.
  const pythonCmd = join(ROOT, '.venv', 'bin', 'python');

  // Check Substack auth before anything ships: an expired cookie used to be
  // found only after the site was already pushed, leaving a half-published post.
  if (!skipSubstack) {
    if (!process.env.SUBSTACK_COOKIE) {
      console.error('\n  SUBSTACK_COOKIE is not set (~/private-unversioned/jcosta-tech.env).');
      console.error('  Set it, or re-run with --skip-substack to publish only to jcosta.tech.');
      process.exit(1);
    }
    if (!existsSync(pythonCmd)) {
      console.error('\n  .venv/bin/python is missing. Create the venv with any Python >= 3.10 (e.g. Homebrew\'s):');
      console.error('    python3.12 -m venv .venv && .venv/bin/pip install -r scripts/requirements.txt');
      console.error('  or re-run with --skip-substack to publish only to jcosta.tech. Nothing was published.');
      process.exit(1);
    }
    // CI tests scripts/requirements.txt; the cookie goes through whatever is
    // installed here. Refuse to publish through versions nobody tested.
    const pins = parsePins(readFileSync(join(ROOT, 'scripts', 'requirements.txt'), 'utf8'));
    const installed = JSON.parse(execFileSync(pythonCmd, ['-c', PY_INSTALLED_VERSIONS, ...Object.keys(pins)], { cwd: ROOT }));
    const drift = pinMismatches(pins, installed);
    if (drift.length) {
      console.error(`\n  ${pythonCmd} does not match scripts/requirements.txt:`);
      for (const line of drift) console.error(`    ${line}`);
      console.error('  Reinstall .venv from scripts/requirements.txt (`uv pip install -r scripts/requirements.txt`'
        + ' or `python -m pip install -r ...`), bump the pins deliberately, or re-run with --skip-substack.');
      process.exit(1);
    }
    if (!run(pythonCmd, [join(ROOT, 'scripts', 'cross-post-substack.py'), '--check-auth'], 'Checking Substack auth')) {
      console.error('  Refresh SUBSTACK_COOKIE, or re-run with --skip-substack. Nothing was published.');
      process.exit(1);
    }
  }

  // Non-fatal step failures collected here; reported at the end with exit 1
  // so a partially failed publish never looks like a clean run.
  const failures = [];

  // A fresh checkout has no node_modules, and the build used to crash on
  // `marked` only after the pull and cover steps had already run.
  if (!existsSync(join(ROOT, 'node_modules', 'marked'))) {
    if (!run('npm', ['ci'], 'Installing npm dependencies')) process.exit(1);
  }

  // Step 0: Pre-sync with remote to reduce diverged-remote race at push time.
  // The daily build-site workflow pushes between local builds, so pulling
  // first bases the regenerated feed.xml/sitemap.xml on the latest remote state.
  // --autostash: a prior --skip-push run leaves regenerated tracked files
  // modified, which a plain rebase refuses; they are rebuilt below anyway.
  if (!skipPush) {
    console.log('\n── Syncing with remote ──');
    if (!run('git', ['pull', '--rebase', '--autostash'], 'Pulling latest from origin')) {
      console.error('  Pre-sync failed. Resolve any local changes and re-run.');
      process.exit(1);
    }
    exitIfUnmerged();
  }

  // Step 1: Build
  console.log('\n── Building site ──');

  // Covers: regenerate webp variants so a new cover can never ship unoptimized
  // (writing.html/index.html would otherwise lazy-load the full-size PNG).
  // Only this slug is re-encoded: re-encoding is not byte-stable, and other
  // posts' outputs would end up modified but never staged.
  const hasMagick = (() => {
    try {
      execFileSync('magick', ['-version'], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();
  if (hasMagick) {
    if (!run('node', ['scripts/optimize-covers.mjs', slug], 'Optimizing cover images')) process.exit(1);
  }
  const coverExt = ['png', 'jpeg', 'jpg'].find((ext) =>
    existsSync(join(ROOT, 'assets', 'covers', `${slug}.${ext}`)));
  const hasCoverSource = Boolean(coverExt);
  if (hasCoverSource) {
    const coverMeta = (() => {
      try {
        return JSON.parse(readFileSync(join(ROOT, 'data', 'cover-meta.json'), 'utf8'));
      } catch {
        return {};
      }
    })();
    if (!coverMeta[slug]) {
      console.error(`\n  Cover for "${slug}" has no entry in data/cover-meta.json, so the site`);
      console.error('  would serve the full-size original as a thumbnail. Install ImageMagick');
      console.error(`  (\`brew install imagemagick\`) and re-run, or run \`node scripts/optimize-covers.mjs ${slug}\`.`);
      process.exit(1);
    }
  }

  if (!run('node', ['scripts/build-posts.mjs'], 'Building post HTML pages')) {
    process.exit(1);
  }

  if (!run('node', ['scripts/generate-feed.mjs'], 'Generating RSS feed')) {
    process.exit(1);
  }

  if (!run('node', ['scripts/embed-data.mjs'], 'Updating homepage and writing page')) {
    process.exit(1);
  }

  // Gate the publish on the test suite so a bad build never reaches main
  // (this script pushes directly, and CI on main runs after the fact).
  if (!run('npm', ['test'], 'Running tests')) {
    process.exit(1);
  }

  if (skipPush) {
    console.log('\n── Done (build only): nothing pushed, cross-posted or moved in the vault ──\n');
    return;
  }

  // Step 2: Push to GitHub
  console.log('\n── Pushing to GitHub ──');

  // Only this slug's cover files, not assets/: everything tracked is served,
  // so a stray file dropped under assets/ must not ride along in the commit.
  const coverFiles = hasCoverSource ? [
    `assets/covers/${slug}.${coverExt}`,
    `assets/covers/webp/${slug}.webp`,
    `assets/covers/webp/${slug}-thumb.webp`,
    `assets/covers/og/${slug}.jpg`,
  ].filter((f) => existsSync(join(ROOT, f))) : [];
  if (!run('git', ['add', `posts/${slug}.md`, ...GENERATED, ...coverFiles, ...postImages], 'Staging files')) {
    console.error('  Staging failed. Aborting before commit.');
    process.exit(1);
  }

  const commitMsg = `Publish: ${slug}`;
  const hasChanges = (() => {
    try {
      execFileSync('git', ['diff', '--staged', '--quiet'], { cwd: ROOT });
      return false;
    } catch {
      return true;
    }
  })();

  if (hasChanges) {
    if (!run('git', ['commit', '-m', commitMsg], 'Committing')) {
      console.error('  Commit failed. Aborting: pushing old HEAD would leave cross-posts pointing at an undeployed page.');
      process.exit(1);
    }
  } else {
    console.log('  No changes to commit.');
  }

  // Push whenever HEAD is ahead of the remote, not only when this run
  // committed: a re-run after a failed push has nothing staged but still
  // holds the unpushed post commit.
  let ahead;
  try {
    ahead = commitsAhead(git);
  } catch {
    ahead = 0; // no upstream: the gate below reports it
  }
  if (ahead > 0) {
    let pushed = run('git', ['push'], 'Pushing to GitHub');
    if (!pushed) {
      // Push rejected: usually the daily build-site workflow pushed during the
      // build window. Pull with rebase, taking our changes for any conflicts in
      // generated files, then regenerate so feed.xml/sitemap.xml reflect the
      // merged state.
      console.log('\n  Push rejected. Pulling latest with rebase (taking our changes on conflicts)...');
      // --autostash: the tree is dirty here (regenerated covers and the like
      // that this publish never stages), and a plain rebase refuses to start.
      if (!run('git', ['pull', '--rebase', '--autostash', '-X', 'theirs'], 'Pulling and rebasing')) {
        console.error('  Rebase failed. Resolve manually then `git push`.');
        process.exit(1);
      }
      exitIfUnmerged();
      // Rebuild everything the publish commit touched: -X theirs keeps our copy
      // of any page the remote also changed, which may now be stale.
      if (!run('node', ['scripts/build-posts.mjs'], 'Rebuilding posts post-rebase')) process.exit(1);
      if (!run('node', ['scripts/generate-feed.mjs'], 'Regenerating feed post-rebase')) process.exit(1);
      if (!run('node', ['scripts/embed-data.mjs'], 'Re-embedding data post-rebase')) process.exit(1);
      // Re-gate: the rebase merged remote commits and -X theirs auto-resolved
      // conflicts, so the tree differs from what the pre-push tests validated.
      if (!run('npm', ['test'], 'Re-running tests post-rebase')) {
        process.exit(1);
      }
      if (!run('git', ['add', ...GENERATED], 'Staging post-rebase regen')) process.exit(1);
      // Commit only what was staged; unrelated dirt in the tree is not ours.
      let staged = false;
      try {
        execFileSync('git', ['diff', '--staged', '--quiet'], { cwd: ROOT });
      } catch {
        staged = true;
      }
      if (staged && !run('git', ['commit', '-m', `${commitMsg} (post-rebase regen)`], 'Committing regen')) process.exit(1);
      pushed = run('git', ['push'], 'Retry push');
      if (!pushed) {
        console.error('  Retry push failed. Resolve manually.');
        process.exit(1);
      }
    }
    console.log('  Site will be live on jcosta.tech shortly.');
  }

  // Cross-posts link to jcosta.tech (Substack --publish emails subscribers),
  // so never send them, or file the vault draft as published, for a page that
  // is not on the remote.
  const reason = unpushedReason(git, slug);
  if (reason) {
    console.error(`  Not cross-posting: ${reason}. Push manually, then re-run.`);
    process.exit(1);
  }

  // Step 3: Cross-post to Substack (draft by default, --publish to go live)
  if (!skipSubstack) {
    console.log('\n── Cross-posting to Substack ──');
    // The preflight already exited without SUBSTACK_COOKIE and ran this script
    // (--check-auth), so neither needs re-checking here.
    const script = join(ROOT, 'scripts', 'cross-post-substack.py');
    const substackArgs = substackPublish ? [script, slug, '--publish'] : [script, slug];
    const label = substackPublish ? 'Publishing to Substack' : 'Creating Substack draft';
    if (!run(pythonCmd, substackArgs, label)) failures.push('Substack cross-post');
  }

  // Step 4: Cross-post to Dev.to (optional)
  if (devto) {
    console.log('\n── Cross-posting to Dev.to ──');
    const devtoScript = join(ROOT, 'scripts', 'cross-post-devto.mjs');
    if (!run('node', [devtoScript, slug, '--publish'], 'Publishing to Dev.to')) failures.push('Dev.to cross-post');
  }

  // Step 5: Move draft to published in Obsidian vault.
  // The vault base differs per machine (the Air keeps it at ~/Documents/notes,
  // iCloud-synced; claude-mbp uses ~/dev/notes). Honor an explicit VAULT_DIR
  // override first, then fall back to the known locations — whichever actually
  // has a blog-posts/ dir wins. Without this the step silently no-ops off-Air.
  const vaultRoot = [
    process.env.VAULT_DIR,
    join(homedir(), 'Documents', 'notes'),
    join(homedir(), 'dev', 'notes'),
  ].filter(Boolean).find((d) => existsSync(join(d, 'blog-posts')));

  if (vaultRoot) {
    console.log('\n── Organizing vault ──');
    try {
      const vaultDrafts = join(vaultRoot, 'blog-posts', 'drafts');
      const vaultPublished = join(vaultRoot, 'blog-posts', 'published', slug);

      mkdirSync(vaultPublished, { recursive: true });

      // Copy canonical post
      copyFileSync(postPath, join(vaultPublished, 'post.md'));

      // Copy cover image if it exists
      const coverPath = join(ROOT, 'assets', 'covers', `${slug}.png`);
      const coverPathJpg = join(ROOT, 'assets', 'covers', `${slug}.jpeg`);
      if (existsSync(coverPath)) {
        copyFileSync(coverPath, join(vaultPublished, `${slug}.png`));
      } else if (existsSync(coverPathJpg)) {
        copyFileSync(coverPathJpg, join(vaultPublished, `${slug}.jpeg`));
      }

      // Move this post's drafts (best-effort, but say so when one fails).
      try {
        const { move, near } = matchDrafts(readdirSync(vaultDrafts), slug);
        for (const file of move) {
          const target = join(vaultPublished, file);
          if (existsSync(target)) {
            console.error(`  Warning: not moving ${file}: published/${slug}/${file} already exists.`);
            continue;
          }
          try {
            renameSync(join(vaultDrafts, file), target);
            console.log(`  Moved draft: ${file}`);
          } catch (err) {
            console.error(`  Warning: could not move ${file}: ${err.message}`);
          }
        }
        for (const file of near) console.log(`  Not moved (name differs from the slug): ${file}`);
      } catch (err) {
        console.error(`  Warning: draft organizing skipped: ${err.message}`);
      }

      console.log(`  Organized in: blog-posts/published/${slug}/`);
    } catch (err) {
      console.error(`  Vault organization failed: ${err.message}`);
      failures.push('Vault organization');
    }
  } else {
    console.log('\n── Organizing vault ──');
    console.log('  Skipping: no vault with blog-posts/ found (set VAULT_DIR to override).');
  }

  if (failures.length) {
    console.error(`\n── Done, with failures: ${failures.join(', ')} ──`);
    console.error('  Fix the failed step and re-run. Git steps are idempotent; Substack');
    console.error('  deduplicates by title and Dev.to by canonical URL, and both refuse');
    console.error('  to post when that check fails.\n');
    process.exit(1);
  }
  console.log('\n── Done ──\n');
}

main();
