/** These values become public links. A scheme prefix alone doesn't identify the publisher. */
export function sourceUrl(value: unknown): URL | null {
  if (typeof value !== 'string' || !value.startsWith('https://') || /[\s\\]/.test(value)) return null;
  const url = URL.parse(value);
  return url && !url.username && !url.password ? url : null;
}

export function isEmaUrl(value: unknown): boolean {
  return sourceUrl(value)?.origin === 'https://www.ema.europa.eu';
}
