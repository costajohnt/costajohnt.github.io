/**
 * Repos shown in the homepage "What I'm building" cards. update-oss-stats
 * fetches their live meta into data/projects.json; embed-data injects it
 * into the matching PROJ:<repo> markers in index.html.
 */
export const PROJECT_REPOS = [
  'costajohnt/oss-autopilot',
  'costajohnt/rbcop',
  'costajohnt/groovyfmt',
  'costajohnt/fleetview',
  'costajohnt/murmur',
  'costajohnt/SoundCompass',
];

/**
 * One entry per repo in `repos` order: fresh meta where the fetch worked,
 * otherwise the last good entry, so one failed fetch does not blank a card.
 * Repos dropped from `repos` fall out.
 */
export function mergeProjectMeta(repos, previous, fetched) {
  const out = {};
  for (const repo of repos) {
    const meta = fetched[repo] ?? previous?.[repo];
    if (meta) out[repo] = meta;
  }
  return out;
}
