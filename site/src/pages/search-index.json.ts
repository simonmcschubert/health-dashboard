import { loadSearch } from '../lib/data';

// Every human disease, for the search dialog. Fetched only when search opens.
export function GET() {
  return new Response(JSON.stringify(loadSearch()), {
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
