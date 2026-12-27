import * as path from 'node:path';
import * as cheerio from 'cheerio';
import { BuildStructure } from './types';

export interface DiscoveredAsset {
  url: string;
  isPageLink: boolean;
}

const MIME_EXTENSION_MAP: Record<string, string> = {
  'text/html': '.html',
  'application/xhtml+xml': '.html',
  'text/css': '.css',
  'application/javascript': '.js',
  'text/javascript': '.js',
  'application/json': '.json',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'image/webp': '.webp',
  'image/x-icon': '.ico',
  'font/woff2': '.woff2',
  'font/woff': '.woff',
  'font/ttf': '.ttf',
  'application/pdf': '.pdf',
};

function sanitizeSegment(segment: string): string {
  return segment.replace(/[<>:"|?*]/g, '_');
}

/**
 * Sniffs common binary file signatures when servers omit Content-Type or return application/octet-stream.
 */
export function sniffContentTypeFromBuffer(
  buffer: Buffer,
  fallbackContentType = ''
): string {
  const mime = fallbackContentType.split(';')[0].trim().toLowerCase();
  if (mime && mime !== 'application/octet-stream' && mime !== 'binary/octet-stream') {
    return fallbackContentType;
  }

  if (buffer.length >= 4) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png';
    }
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
      return 'image/gif';
    }
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'image/webp';
    }
    if (buffer.subarray(0, 4).toString('ascii') === '%PDF') {
      return 'application/pdf';
    }
    if (buffer.subarray(0, 4).toString('ascii') === 'wOF2') {
      return 'font/woff2';
    }
    if (buffer.subarray(0, 4).toString('ascii') === 'wOFF') {
      return 'font/woff';
    }
  }

  return fallbackContentType;
}

/**
 * Maps a remote URL to a relative local file path inside the project output directory.
 */
export function urlToLocalRelativePath(
  rawUrl: string,
  contentType: string | undefined,
  structure: BuildStructure,
  dos83Names: boolean
): string {
  const parsed = new URL(rawUrl);
  const host = sanitizeSegment(parsed.hostname);
  let pathname = decodeURIComponent(parsed.pathname || '/');

  if (pathname.endsWith('/')) {
    pathname += 'index.html';
  }

  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((s) => sanitizeSegment(s));

  if (segments.length === 0) {
    segments.push('index.html');
  }

  let last = segments[segments.length - 1];
  const ext = path.posix.extname(last);
  const mimeBase = (contentType || '').split(';')[0].trim().toLowerCase();

  if (!ext) {
    const inferredExt = MIME_EXTENSION_MAP[mimeBase] || '.html';
    last = `${last}${inferredExt}`;
    segments[segments.length - 1] = last;
  } else if (mimeBase === 'text/html' && !['.html', '.htm'].includes(ext.toLowerCase())) {
    segments[segments.length - 1] = `${last}.html`;
  }

  if (parsed.search) {
    const queryHash = Buffer.from(parsed.search).toString('base64url').slice(0, 8);
    const currentLast = segments[segments.length - 1];
    const currentExt = path.posix.extname(currentLast);
    const stem = currentLast.slice(0, currentLast.length - currentExt.length);
    segments[segments.length - 1] = `${stem}_${queryHash}${currentExt}`;
  }

  if (dos83Names) {
    const currentLast = segments[segments.length - 1];
    const currentExt = path.posix.extname(currentLast).slice(0, 4);
    const stem = currentLast.slice(0, currentLast.length - path.posix.extname(currentLast).length).slice(0, 8);
    segments[segments.length - 1] = `${stem}${currentExt}`;
  }

  if (structure === 'flat') {
    const fileName = segments.join('_');
    return fileName;
  }

  if (structure === 'html_web_other_images') {
    const finalExt = path.posix.extname(segments[segments.length - 1]).toLowerCase();
    const isHtml = finalExt === '.html' || finalExt === '.htm';
    const folder = isHtml ? 'web' : 'images';
    return path.posix.join(folder, host, ...segments);
  }

  if (structure === 'original') {
    return path.posix.join(...segments);
  }

  // 'domain_folders' (default HTTrack style)
  return path.posix.join(host, ...segments);
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'igshid',
]);

export function normalizeCrawlUrl(rawUrl: string): string {
  const resolved = new URL(rawUrl);
  resolved.hash = '';
  for (const key of Array.from(resolved.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
      resolved.searchParams.delete(key);
    }
  }
  return resolved.toString();
}

export function resolveRemoteUrl(baseUrl: string, candidate: string): string | null {
  const trimmed = candidate.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('javascript:')
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return normalizeCrawlUrl(resolved.toString());
  } catch {
    return null;
  }
}

function makeRelativeLink(fromLocalRel: string, toLocalRel: string, hash: string): string {
  const fromDir = path.posix.dirname(fromLocalRel);
  let rel = path.posix.relative(fromDir === '.' ? '' : fromDir, toLocalRel);
  if (!rel) {
    rel = path.posix.basename(toLocalRel);
  }
  return hash ? `${rel}${hash}` : rel;
}

function extractHash(rawCandidate: string): string {
  const idx = rawCandidate.indexOf('#');
  return idx >= 0 ? rawCandidate.slice(idx) : '';
}

/**
 * Extracts links/assets from HTML and optionally rewrites them to offline relative paths.
 */
export function processHtmlContent(
  html: string,
  pageUrl: string,
  fromLocalRel: string,
  urlToLocalMap: Map<string, string>,
  options: {
    rewrite: boolean;
    parseJsLinks: boolean;
  }
): { html: string; discovered: DiscoveredAsset[] } {
  const $ = cheerio.load(html);
  const discovered: DiscoveredAsset[] = [];
  const seen = new Set<string>();

  const record = (rawVal: string | undefined, isPageLink: boolean): string | null => {
    if (!rawVal) return null;
    const resolved = resolveRemoteUrl(pageUrl, rawVal);
    if (!resolved) return null;
    if (!seen.has(resolved)) {
      seen.add(resolved);
      discovered.push({ url: resolved, isPageLink });
    }
    return resolved;
  };

  const rewriteAttr = (
    el: cheerio.Cheerio<any>,
    attr: string,
    isPageLink: boolean
  ) => {
    const val = el.attr(attr);
    const resolved = record(val, isPageLink);
    if (options.rewrite && resolved && val) {
      const targetLocal = urlToLocalMap.get(resolved);
      if (targetLocal) {
        el.attr(attr, makeRelativeLink(fromLocalRel, targetLocal, extractHash(val)));
      }
    }
  };

  $('a[href], area[href]').each((_, el) => {
    rewriteAttr($(el), 'href', true);
  });

  $('link[href]').each((_, el) => {
    const rel = ($(el).attr('rel') || '').toLowerCase();
    const isPage = rel === 'canonical' || rel === 'alternate';
    rewriteAttr($(el), 'href', isPage);
  });

  $('script[src], img[src], source[src], video[src], audio[src], iframe[src], embed[src]').each(
    (_, el) => {
      const tag = el.tagName.toLowerCase();
      rewriteAttr($(el), 'src', tag === 'iframe');
    }
  );

  // Lazy-loaded image/media attributes and video posters
  for (const lazyAttr of ['data-src', 'data-lazy-src', 'data-original']) {
    $(`img[${lazyAttr}], source[${lazyAttr}], video[${lazyAttr}]`).each((_, el) => {
      rewriteAttr($(el), lazyAttr, false);
    });
  }

  $('video[poster]').each((_, el) => {
    rewriteAttr($(el), 'poster', false);
  });

  $('meta[property="og:image"], meta[name="twitter:image"]').each((_, el) => {
    rewriteAttr($(el), 'content', false);
  });

  const rewriteSrcsetAttr = (el: cheerio.Cheerio<any>, attrName: string) => {
    const srcset = el.attr(attrName);
    if (!srcset) return;
    const parts = srcset.split(',').map((part) => {
      const trimmed = part.trim();
      if (!trimmed) return trimmed;
      const [u, descriptor] = trimmed.split(/\s+/, 2);
      const resolved = record(u, false);
      if (options.rewrite && resolved) {
        const targetLocal = urlToLocalMap.get(resolved);
        if (targetLocal) {
          const rel = makeRelativeLink(fromLocalRel, targetLocal, extractHash(u));
          return descriptor ? `${rel} ${descriptor}` : rel;
        }
      }
      return trimmed;
    });
    if (options.rewrite) {
      el.attr(attrName, parts.join(', '));
    }
  };

  $('img[srcset], source[srcset]').each((_, el) => rewriteSrcsetAttr($(el), 'srcset'));
  $('img[data-srcset], source[data-srcset]').each((_, el) => rewriteSrcsetAttr($(el), 'data-srcset'));

  // Inline style="background-image: url(...)"
  $('[style]').each((_, el) => {
    const style = $(el).attr('style');
    if (!style) return;
    const processed = processCssContent(style, pageUrl, fromLocalRel, urlToLocalMap, options.rewrite);
    for (const item of processed.discovered) {
      if (!seen.has(item.url)) {
        seen.add(item.url);
        discovered.push(item);
      }
    }
    if (options.rewrite) {
      $(el).attr('style', processed.css);
    }
  });

  // <style> tags
  $('style').each((_, el) => {
    const cssText = $(el).html();
    if (!cssText) return;
    const processed = processCssContent(cssText, pageUrl, fromLocalRel, urlToLocalMap, options.rewrite);
    for (const item of processed.discovered) {
      if (!seen.has(item.url)) {
        seen.add(item.url);
        discovered.push(item);
      }
    }
    if (options.rewrite) {
      $(el).html(processed.css);
    }
  });

  if (options.parseJsLinks) {
    $('script:not([src])').each((_, el) => {
      const scriptText = $(el).html() || '';
      const matches = scriptText.match(/https?:\/\/[^\s"'`<>)]+/g) || [];
      for (const m of matches) {
        record(m, false);
      }
    });
  }

  if (options.rewrite) {
    // `crossorigin` causes Chrome/Edge to block local CSS/assets with CORS errors over file://
    $('[crossorigin]').removeAttr('crossorigin');
    $('meta[http-equiv="Content-Security-Policy"]').remove();
  }

  return {
    html: options.rewrite ? $.html() : html,
    discovered,
  };
}

/**
 * Extracts url(...) and @import links from CSS and optionally rewrites them.
 */
export function processCssContent(
  css: string,
  cssUrl: string,
  fromLocalRel: string,
  urlToLocalMap: Map<string, string>,
  rewrite: boolean
): { css: string; discovered: DiscoveredAsset[] } {
  const discovered: DiscoveredAsset[] = [];
  const seen = new Set<string>();

  let rewritten = css.replace(
    /url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi,
    (fullMatch, quote: string, rawRef: string) => {
      const resolved = resolveRemoteUrl(cssUrl, rawRef);
      if (!resolved) return fullMatch;
      if (!seen.has(resolved)) {
        seen.add(resolved);
        discovered.push({ url: resolved, isPageLink: false });
      }
      if (rewrite) {
        const targetLocal = urlToLocalMap.get(resolved);
        if (targetLocal) {
          const rel = makeRelativeLink(fromLocalRel, targetLocal, extractHash(rawRef));
          return `url(${quote}${rel}${quote})`;
        }
      }
      return fullMatch;
    }
  );

  rewritten = rewritten.replace(
    /@import\s+(['"])([^'"]+)\1/gi,
    (fullMatch, quote: string, rawRef: string) => {
      const resolved = resolveRemoteUrl(cssUrl, rawRef);
      if (!resolved) return fullMatch;
      if (!seen.has(resolved)) {
        seen.add(resolved);
        discovered.push({ url: resolved, isPageLink: false });
      }
      if (rewrite) {
        const targetLocal = urlToLocalMap.get(resolved);
        if (targetLocal) {
          const rel = makeRelativeLink(fromLocalRel, targetLocal, extractHash(rawRef));
          return `@import ${quote}${rel}${quote}`;
        }
      }
      return fullMatch;
    }
  );

  return { css: rewritten, discovered };
}
