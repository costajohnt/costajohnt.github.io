# jcosta.tech

Personal portfolio and blog. Vanilla HTML/CSS/JS with an automated data pipeline.

## Architecture

- Static HTML pages with data injected between `<!-- BEGIN:SECTION -->` / `<!-- END:SECTION -->` markers
- `scripts/embed-data.mjs` reads `data/*.json` and injects into `index.html`, `writing.html`, `contributions.html`
- `scripts/build-posts.mjs` generates blog post pages from `posts/*.md`
- GitHub Actions update OSS stats and posts daily

## After editing

- After changing the nav or shared chrome in `partials/`, or `styles.css`, `styles/post.css` or `animations.js` (their URLs carry a content hash), run `node scripts/build-posts.mjs` and `node scripts/embed-data.mjs`. CI fails when committed pages are stale
- After changing `data/*.json`, run `node scripts/embed-data.mjs` to re-embed
- After adding a new post, use `node scripts/publish-post.mjs <slug>`
- After adding or changing a cover image, run `node scripts/optimize-covers.mjs <slug>` (needs ImageMagick locally; no args encodes only covers missing outputs, `--all` re-encodes every cover) and commit the `assets/covers/webp/` outputs + `data/cover-meta.json`

## Blog post slugs

- Keep slugs to 3-5 words max: `/writing/homelab-six-months/` not `/writing/from-raspberry-pi-to-17-container-homelab-in-six-months/`
- Capture the core idea, drop filler words (articles, prepositions, conjunctions)
- Use kebab-case, all lowercase
- Slugs are permanent once published (they become URLs), so get them right before publishing
