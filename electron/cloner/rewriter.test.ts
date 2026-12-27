import { describe, expect, it } from 'vitest';
import {
  normalizeCrawlUrl,
  processCssContent,
  processHtmlContent,
  sniffContentTypeFromBuffer,
  urlToLocalRelativePath,
} from './rewriter';

describe('urlToLocalRelativePath', () => {
  it('maps root domain URL to index.html under domain_folders', () => {
    const rel = urlToLocalRelativePath(
      'https://example.com/',
      'text/html; charset=utf-8',
      'domain_folders',
      false
    );
    expect(rel).toBe('example.com/index.html');
  });

  it('maps extensionless path with text/html to .html', () => {
    const rel = urlToLocalRelativePath(
      'https://example.com/docs/getting-started',
      'text/html',
      'domain_folders',
      false
    );
    expect(rel).toBe('example.com/docs/getting-started.html');
  });

  it('separates html and images in html_web_other_images mode', () => {
    expect(
      urlToLocalRelativePath(
        'https://example.com/about.html',
        'text/html',
        'html_web_other_images',
        false
      )
    ).toBe('web/example.com/about.html');

    expect(
      urlToLocalRelativePath(
        'https://example.com/logo.png',
        'image/png',
        'html_web_other_images',
        false
      )
    ).toBe('images/example.com/logo.png');
  });
});

describe('processHtmlContent & processCssContent', () => {
  it('extracts links and rewrites downloaded URLs to relative paths', () => {
    const map = new Map<string, string>([
      ['https://example.com/index.html', 'example.com/index.html'],
      ['https://example.com/about.html', 'example.com/about.html'],
      ['https://example.com/assets/app.css', 'example.com/assets/app.css'],
      ['https://example.com/img/logo.png', 'example.com/img/logo.png'],
    ]);

    const html = `
      <html>
        <head><link rel="stylesheet" href="/assets/app.css"></head>
        <body>
          <a href="/about.html#team">About</a>
          <img src="/img/logo.png" />
        </body>
      </html>
    `;

    const result = processHtmlContent(
      html,
      'https://example.com/index.html',
      'example.com/index.html',
      map,
      { rewrite: true, parseJsLinks: false }
    );

    expect(result.discovered.map((d) => d.url)).toEqual([
      'https://example.com/about.html',
      'https://example.com/assets/app.css',
      'https://example.com/img/logo.png',
    ]);
    expect(result.html).toContain('href="about.html#team"');
    expect(result.html).toContain('href="assets/app.css"');
    expect(result.html).toContain('src="img/logo.png"');
  });

  it('strips crossorigin attributes when rewriting for offline file:// viewing', () => {
    const map = new Map<string, string>([
      ['https://example.com/assets/app.css', 'example.com/assets/app.css'],
    ]);
    const html = `<html><head><link rel="stylesheet" crossorigin="" href="/assets/app.css"></head><body></body></html>`;
    const result = processHtmlContent(
      html,
      'https://example.com/index.html',
      'example.com/index.html',
      map,
      { rewrite: true, parseJsLinks: false }
    );
    expect(result.html).toContain('href="assets/app.css"');
    expect(result.html).not.toContain('crossorigin');
  });

  it('extracts and rewrites CSS url(...) references', () => {
    const map = new Map<string, string>([
      ['https://example.com/img/bg.png', 'example.com/img/bg.png'],
    ]);
    const css = `body { background: url('/img/bg.png'); }`;
    const result = processCssContent(
      css,
      'https://example.com/assets/app.css',
      'example.com/assets/app.css',
      map,
      true
    );
    expect(result.discovered.map((d) => d.url)).toEqual(['https://example.com/img/bg.png']);
    expect(result.css).toContain("url('../img/bg.png')");
  });

  it('extracts lazy-load data-src, poster, og:image, CSS @import, and strips tracking params', () => {
    expect(
      normalizeCrawlUrl('https://example.com/post?id=42&utm_source=twitter&fbclid=abc')
    ).toBe('https://example.com/post?id=42');

    const map = new Map<string, string>([
      ['https://example.com/img/lazy.jpg', 'example.com/img/lazy.jpg'],
      ['https://example.com/img/poster.jpg', 'example.com/img/poster.jpg'],
      ['https://example.com/css/base.css', 'example.com/css/base.css'],
    ]);

    const html = `
      <html>
        <head><meta property="og:image" content="/img/poster.jpg" /></head>
        <body>
          <img data-src="/img/lazy.jpg" />
          <video poster="/img/poster.jpg"></video>
        </body>
      </html>
    `;
    const htmlRes = processHtmlContent(
      html,
      'https://example.com/index.html',
      'example.com/index.html',
      map,
      { rewrite: true, parseJsLinks: false }
    );
    expect(htmlRes.discovered.map((d) => d.url)).toContain('https://example.com/img/lazy.jpg');
    expect(htmlRes.discovered.map((d) => d.url)).toContain('https://example.com/img/poster.jpg');
    expect(htmlRes.html).toContain('data-src="img/lazy.jpg"');
    expect(htmlRes.html).toContain('poster="img/poster.jpg"');

    const cssRes = processCssContent(
      `@import '/css/base.css';`,
      'https://example.com/css/main.css',
      'example.com/css/main.css',
      map,
      true
    );
    expect(cssRes.discovered.map((d) => d.url)).toEqual(['https://example.com/css/base.css']);
    expect(cssRes.css).toContain("@import 'base.css'");
  });

  it('sniffs PNG, JPEG, PDF, and WOFF2 magic bytes when Content-Type is generic', () => {
    expect(
      sniffContentTypeFromBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), 'application/octet-stream')
    ).toBe('image/png');
    expect(
      sniffContentTypeFromBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), '')
    ).toBe('image/jpeg');
    expect(
      sniffContentTypeFromBuffer(Buffer.from('%PDF-1.7'), 'application/octet-stream')
    ).toBe('application/pdf');
    expect(
      sniffContentTypeFromBuffer(Buffer.from('wOF2\x00\x01'), '')
    ).toBe('font/woff2');
  });
});
