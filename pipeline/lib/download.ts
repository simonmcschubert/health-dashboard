interface DownloadOptions {
  maxBytes: number;
  timeoutMs: number;
  accept?: string;
  redirectOrigins?: readonly string[];
}

/** Retrying a blocked destination or oversized download would repeat the same policy violation. */
export class DownloadPolicyError extends Error {}

/** Check each destination before making the request. One timeout covers the whole redirect chain. */
export async function fetchBytes(source: string, options: DownloadOptions): Promise<Buffer> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const headers = { 'user-agent': 'health-dashboard (open data pipeline)', accept: options.accept ?? '*/*' };
  let url = new URL(source);
  const name = url.origin + url.pathname;
  for (let redirects = 0; ; redirects++) {
    if (url.protocol !== 'https:' || url.username || url.password ||
        (redirects > 0 && !options.redirectOrigins?.includes(url.origin))) {
      throw new DownloadPolicyError(`Unexpected download destination for ${name}`);
    }
    const response = await fetch(url.href, { headers, redirect: 'manual', signal });
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel();
      const location = response.headers.get('location');
      if (location && [301, 302, 303, 307, 308].includes(response.status) && redirects < 5) {
        url = new URL(location, url);
        continue;
      }
      throw new Error(`Download failed (HTTP ${response.status}): ${name}`);
    }

    // Content-Length may be missing or describe only the compressed transfer.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > options.maxBytes) throw new DownloadPolicyError(`Download exceeds ${options.maxBytes} bytes: ${name}`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  }
}
