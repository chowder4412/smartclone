import { gunzipSync } from 'node:zlib';
import * as cheerio from 'cheerio';

export type SitemapFetcher = (url: string) => Promise<Buffer | string | null>;

function decodeSitemapPayload(url: string, payload: Buffer | string): string | null {
  if (typeof payload === 'string') {
    return payload;
  }
  const isGzipMagic = payload.length >= 2 && payload[0] === 0x1f && payload[1] === 0x8b;
  if (isGzipMagic || url.toLowerCase().endsWith('.gz')) {
    try {
      return gunzipSync(payload).toString('utf-8');
    } catch {
      return null;
    }
  }
  return payload.toString('utf-8');
}

/**
 * Discovers page URLs from `/sitemap.xml` (including `.xml.gz` and nested `<sitemapindex>` files)
 * for a given origin, fetching nested sitemaps in small concurrent batches up to `maxUrls`.
 */
export async function discoverSitemapUrls(
  origin: string,
  fetchPayload: SitemapFetcher,
  extraSitemapUrls: string[] = [],
  maxUrls = 500
): Promise<string[]> {
  const toVisit = Array.from(new Set([`${origin}/sitemap.xml`, ...extraSitemapUrls]));
  const seenSitemaps = new Set<string>();
  const discovered: string[] = [];
  const seenPages = new Set<string>();
  const concurrency = 3;

  while (toVisit.length > 0 && discovered.length < maxUrls) {
    const batch: string[] = [];
    while (batch.length < concurrency && toVisit.length > 0) {
      const next = toVisit.shift()!;
      if (!seenSitemaps.has(next)) {
        seenSitemaps.add(next);
        batch.push(next);
      }
    }
    if (batch.length === 0) break;

    const results = await Promise.all(
      batch.map(async (smUrl) => {
        const raw = await fetchPayload(smUrl);
        return raw ? decodeSitemapPayload(smUrl, raw) : null;
      })
    );

    for (const xml of results) {
      if (!xml || discovered.length >= maxUrls) continue;
      const $ = cheerio.load(xml, { xmlMode: true });

      $('sitemap > loc').each((_, el) => {
        const loc = $(el).text().trim();
        if (loc && !seenSitemaps.has(loc) && toVisit.length < 25) {
          toVisit.push(loc);
        }
      });

      $('url > loc').each((_, el) => {
        if (discovered.length >= maxUrls) return;
        const loc = $(el).text().trim();
        if (loc && !seenPages.has(loc)) {
          seenPages.add(loc);
          discovered.push(loc);
        }
      });
    }
  }

  return discovered;
}
