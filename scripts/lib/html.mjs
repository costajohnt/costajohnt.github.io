/**
 * HTML escaping for generated markup. Sufficient for text nodes and
 * double-quoted attribute values; every generated attribute in this repo
 * uses double quotes, so single quotes are intentionally not escaped.
 */
export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * The shared footer partial with its {{year}} placeholder filled in, so the
 * copyright year follows the build date instead of being hard-coded. The
 * daily site build regenerates every page, which rolls the year over.
 */
export function renderFooter(partial, now = new Date()) {
  return partial.replaceAll('{{year}}', String(now.getUTCFullYear()));
}
