// Which vault drafts belong to a published post. A draft belongs when its name,
// minus a leading YYYY-MM-DD- and everything from the first dot, equals the
// slug, so `2026-12-06-foo.md`, `foo.linkedin.md` and `foo.meta.md` all move.
// Drafts that only share the slug's first two words are reported, never moved:
// a fuzzy prefix match once swept sibling drafts like `hardening-murmur-*`.
export function matchDrafts(files, slug) {
  const stem = (file) => file.replace(/^\d{4}-\d{2}-\d{2}-/, '').split('.')[0];
  const head = slug.split('-').slice(0, 2).join('-');
  const move = files.filter((file) => stem(file) === slug);
  const near = files.filter((file) => !move.includes(file) && (stem(file) === head || stem(file).startsWith(`${head}-`)));
  return { move, near };
}
