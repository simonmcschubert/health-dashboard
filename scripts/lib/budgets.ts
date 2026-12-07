// Checks for the built site. Pure functions, so they can be unit-tested.

export const TARGETS = {
  // Cloudflare Workers Free: 20,000 static asset files per Worker version.
  'cloudflare-free': { maxFiles: 20_000 },
  // Cloudflare Workers Paid: 100,000 files. Other static hosts have no file limit.
  full: { maxFiles: 100_000 },
} as const;

export type Target = keyof typeof TARGETS;

export const LIMITS = {
  maxFileBytes: 25 * 1024 * 1024, // Cloudflare's per-file limit
  maxCssGzipTotal: 30 * 1024,
  maxJsGzipPerFile: 10 * 1024,
};

export function isTarget(value: string): value is Target {
  return Object.hasOwn(TARGETS, value);
}

export function checkFileCount(count: number, target: Target): string[] {
  const { maxFiles } = TARGETS[target];
  return count > maxFiles ? [`${count} files exceed the ${target} limit of ${maxFiles}`] : [];
}

export function checkFileSize(file: string, bytes: number): string[] {
  return bytes > LIMITS.maxFileBytes ? [`${file}: ${bytes} bytes exceeds the 25 MiB per-file limit`] : [];
}

export function checkCssTotal(gzipBytes: number): string[] {
  return gzipBytes > LIMITS.maxCssGzipTotal
    ? [`CSS is ${gzipBytes} bytes gzipped, over the ${LIMITS.maxCssGzipTotal} byte budget`]
    : [];
}

export function checkJsFile(file: string, gzipBytes: number): string[] {
  return gzipBytes > LIMITS.maxJsGzipPerFile
    ? [`${file}: ${gzipBytes} bytes gzipped, over the ${LIMITS.maxJsGzipPerFile} byte budget per script`]
    : [];
}

const EXTERNAL_SCRIPT = /<script\b[^>]*\bsrc\s*=/gi;
const INLINE_SCRIPT = /<script\b(?![^>]*\bsrc\s*=)[^>]*>/i;
const STYLE_ATTRIBUTE = /<[a-z][^>]*\sstyle\s*=/i;
const STYLE_ELEMENT = /<style\b/i;
const THIRD_PARTY_SRC = /<(script|img|iframe|source|video|audio|embed)\b[^>]*\bsrc\s*=\s*["']?(https?:)?\/\//i;
const LINK_TAG = /<link\b[^>]*>/gi;
const ABSOLUTE_HREF = /\bhref\s*=\s*["']?(https?:)?\/\//i;
// A canonical link only names the page's public address (set once SITE_URL is); browsers never fetch it.
const CANONICAL = /\brel\s*=\s*["']?canonical["'\s\/>]/i;

function linksToAnotherDomain(html: string): boolean {
  return (html.match(LINK_TAG) ?? []).some((tag) => ABSOLUTE_HREF.test(tag) && !CANONICAL.test(tag));
}

/** Rules every built HTML page must follow. `file` is relative to the build output. */
export function checkHtml(file: string, html: string): string[] {
  const errors: string[] = [];
  const fail = (message: string) => errors.push(`${file}: ${message}`);

  if (!/<html\b[^>]*\blang\s*=\s*["'][a-z]/i.test(html)) fail('missing <html lang>');
  if (!/<title>[^<]+<\/title>/i.test(html)) fail('missing or empty <title>');
  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  if (h1Count !== 1) fail(`expected exactly one <h1>, found ${h1Count}`);

  // Strict CSP: no inline code or styles.
  if (INLINE_SCRIPT.test(html)) fail('inline <script> (scripts must be external files)');
  if (STYLE_ELEMENT.test(html)) fail('inline <style> element');
  if (STYLE_ATTRIBUTE.test(html)) fail('style="" attribute (blocked by the CSP)');

  // Privacy: no requests to other domains.
  if (THIRD_PARTY_SRC.test(html) || linksToAnotherDomain(html)) fail('loads a resource from another domain');

  // One shared script at most (the search dialog); content itself never needs JavaScript.
  const scripts = (html.match(EXTERNAL_SCRIPT) ?? []).length;
  if (scripts > 1) fail(`loads ${scripts} scripts; pages may load at most one (the shared search script)`);

  return errors;
}
