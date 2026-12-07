/**
 * Shared renderer for the writing-list items (<a class="writing-item">),
 * used by embed-data.mjs (index.html POSTS + writing.html ALL_POSTS) and
 * build-posts.mjs (tag pages). The two copies it replaced were identical.
 */
import { escapeHtml } from './html.mjs';
import { formatDate } from './format.mjs';
import { webpThumb } from './covers.mjs';

/**
 * Cover thumbnail for a post list item: the webp thumb variant when cover
 * meta has one, the original cover otherwise, an empty `<cls>-empty` box
 * when the post has no cover. Shared with build-posts' related posts.
 */
export function thumbHTML(coverImage, coverMeta, cls) {
  if (!coverImage) return `<div class="${cls} ${cls}-empty"></div>`;
  const v = webpThumb(coverImage, coverMeta);
  return v
    ? `<img src="${escapeHtml(v.src)}" alt="" class="${cls}" loading="lazy" width="${v.width}" height="${v.height}">`
    : `<img src="${escapeHtml(coverImage)}" alt="" class="${cls}" loading="lazy">`;
}

export function renderWritingListHTML(posts, coverMeta) {
  return posts
    .map((p) => {
      return [
        `        <a href="${escapeHtml(p.url)}" class="writing-item">`,
        `          <span class="writing-date">${formatDate(p.date)}</span>`,
        `          ${thumbHTML(p.coverImage, coverMeta, 'writing-thumb')}`,
        `          <div>`,
        `            <h3>${escapeHtml(p.title)}</h3>`,
        `            <p class="subtitle">${escapeHtml(p.subtitle)}</p>`,
        `          </div>`,
        `          <span class="writing-time">${escapeHtml(p.readTime)}</span>`,
        `        </a>`,
      ].join('\n');
    })
    .join('\n');
}
