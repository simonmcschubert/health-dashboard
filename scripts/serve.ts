// Serves the built site like Cloudflare would (same URLs, 404 page and _headers).
// Usage: npm run preview   (PORT=4322 by default)
import { existsSync } from 'node:fs';
import { startServer } from './lib/static-server.ts';

if (!existsSync('site/dist')) {
  console.error('No build found in site/dist. Run npm run build first.');
  process.exit(1);
}
const server = await startServer({ root: 'site/dist', port: Number(process.env.PORT ?? 4322) });
console.log(`Serving site/dist at ${server.url}/ with production headers. Ctrl+C to stop.`);
