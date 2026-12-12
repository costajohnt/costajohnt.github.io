/**
 * Derive the displayed OSS stats (data/oss-stats.json shape) from the
 * merged-PR list. Extracted from update-oss-stats.mjs for testability.
 */

import { formatStars } from './format.mjs';

// The public rule, shared by jcosta.tech and the GitHub profile README
// (which reads jcosta.tech/data/oss-stats.json instead of recounting).
export const MIN_STARS = 100;

/** GraphQL search nodes -> merged-prs.json rows that meet the rule, newest first. */
export function qualifyingPRs(nodes) {
  return nodes
    .filter((n) => n.mergedAt && (n.repository?.stargazerCount ?? 0) >= MIN_STARS)
    .map((n) => ({
      url: n.url,
      title: n.title,
      mergedAt: n.mergedAt,
      repo: n.repository.nameWithOwner,
      number: n.number,
      stars: n.repository.stargazerCount,
      language: n.repository.primaryLanguage?.name ?? '',
    }))
    .sort((a, b) => new Date(b.mergedAt) - new Date(a.mergedAt));
}

// Paging a search whose results shift (a PR merged mid-fetch) can return one
// PR twice and skip another while the row count still matches issueCount.
export function uniqueByUrl(nodes) {
  return [...new Map(nodes.map((n) => [n.url, n])).values()];
}

// GitHub search returns at most 1000 results per query, and all-time merged PRs
// pass that in early 2027. Search one range for everything before SPLIT_FROM,
// one per finished month, and an open-ended one for the current month (UTC).
// Consecutive inclusive ranges leave no gaps; uniqueByUrl drops any overlap.
export const SPLIT_FROM = '2026-01';

export function mergedRanges(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  let [y, m] = SPLIT_FROM.split('-').map(Number);
  const endY = now.getUTCFullYear();
  const endM = now.getUTCMonth() + 1;
  const ranges = [`<${SPLIT_FROM}-01`];
  while (y < endY || (y === endY && m < endM)) {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    ranges.push(`${y}-${pad(m)}-01..${y}-${pad(m)}-${pad(lastDay)}`);
    if (++m > 12) { m = 1; y++; }
  }
  ranges.push(`>=${endY}-${pad(endM)}-01`);
  return ranges;
}

// The count only goes up: a row from the last run that the search no longer
// returns is kept. GitHub search drops PRs that are still merged (pull requests
// disabled repo-wide, e.g. ChromeDevTools/chrome-devtools-mcp; a partly indexed
// repo, e.g. Cygnux-Labs/Tracekit on 2026-12-12). liveRepos (name in the row ->
// { repo, stars } now) moves a kept row to its repo's current name, so a
// renamed repo's PRs are not counted under both names.
export function carryOverPRs(previous, current, liveRepos = new Map()) {
  const seen = new Set(current.map((p) => p.url));
  const kept = previous
    .filter((p) => !seen.has(p.url))
    .map((p) => {
      const live = liveRepos.get(p.repo);
      return live ? { ...p, ...live, url: `https://github.com/${live.repo}/pull/${p.number}` } : p;
    });
  // current last: its row wins when a kept row moved onto a URL the search has.
  return uniqueByUrl([...kept, ...current]).sort((a, b) => new Date(b.mergedAt) - new Date(a.mergedAt));
}

export function deriveOssStats(prs) {
  // Group by repo
  const repoMap = new Map();
  const languages = new Set();

  for (const pr of prs) {
    const entry = repoMap.get(pr.repo) ?? { count: 0, stars: pr.stars, language: pr.language, url: `https://github.com/${pr.repo}` };
    entry.count += 1;
    // Keep the highest star count seen across the repo's PRs: the month-split
    // search can read one repo in two queries seconds apart, with slightly
    // different stargazer counts.
    if (pr.stars > entry.stars) entry.stars = pr.stars;
    repoMap.set(pr.repo, entry);
    if (pr.language) languages.add(pr.language);
  }

  // Sort repos by composite score: stars * sqrt(prCount)
  const sortedRepos = Array.from(repoMap.entries())
    .sort((a, b) => {
      const scoreA = a[1].stars * Math.sqrt(a[1].count || 1);
      const scoreB = b[1].stars * Math.sqrt(b[1].count || 1);
      return scoreB - scoreA;
    });

  const mapContribution = ([repo, data]) => {
    const displayName = data.stars >= 5000 ? repo : repo.split('/')[1];
    const entry = { repo: displayName, url: data.url, stars: formatStars(data.stars) };
    if (data.count >= 2) entry.prs = data.count;
    return entry;
  };

  const allContributions = sortedRepos.map(mapContribution);
  const contributions = allContributions.slice(0, 8);

  return {
    stats: {
      prsMerged: prs.length,
      repos: `${repoMap.size}+`,
      languages: languages.size,
    },
    contributions,
    allContributions,
  };
}
