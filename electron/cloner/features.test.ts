import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { SecretStore } from './secretStore';
import { discoverSitemapUrls } from './sitemap';
import { CrawlStore } from './store';
import { createDefaultMirrorOptions, ProjectConfig } from './types';

describe('CrawlStore (SQLite)', () => {
  let tempDir = '';

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('persists queue, visited, and cache entries across restarts', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smartclone-store-'));
    const store = new CrawlStore(tempDir);
    await store.init(false);

    expect(store.isSqlite).toBe(true);
    expect(
      store.markVisitedAndEnqueue({
        url: 'https://example.com/',
        depth: 0,
        externalDepth: 0,
        isPageLink: true,
      })
    ).toBe(true);
    // Duplicate should be ignored
    expect(
      store.markVisitedAndEnqueue({
        url: 'https://example.com/',
        depth: 0,
        externalDepth: 0,
        isPageLink: true,
      })
    ).toBe(false);

    expect(store.getQueueLength()).toBe(1);
    const dequeued = store.dequeue();
    expect(dequeued?.url).toBe('https://example.com/');
    expect(store.getQueueLength()).toBe(0);

    store.setCacheEntry({
      url: 'https://example.com/',
      localRelPath: 'example.com/index.html',
      contentType: 'text/html',
      bytes: 1234,
    });
    await store.flushAndClose();

    const reopened = new CrawlStore(tempDir);
    const count = await reopened.init(true);
    expect(count).toBe(1);
    expect(reopened.getCacheEntry('https://example.com/')?.localRelPath).toBe(
      'example.com/index.html'
    );
    await reopened.flushAndClose();
  });
});

describe('discoverSitemapUrls', () => {
  it('parses sitemapindex and urlset XML documents', async () => {
    const pages = await discoverSitemapUrls(
      'https://example.com',
      async (url) => {
        if (url === 'https://example.com/sitemap.xml') {
          return `<?xml version="1.0" encoding="UTF-8"?>
            <sitemapindex>
              <sitemap><loc>https://example.com/sitemap-docs.xml</loc></sitemap>
            </sitemapindex>`;
        }
        if (url === 'https://example.com/sitemap-docs.xml') {
          return `<?xml version="1.0" encoding="UTF-8"?>
            <urlset>
              <url><loc>https://example.com/docs/intro</loc></url>
              <url><loc>https://example.com/docs/api</loc></url>
            </urlset>`;
        }
        return null;
      }
    );

    expect(pages).toEqual([
      'https://example.com/docs/intro',
      'https://example.com/docs/api',
    ]);
  });

  it('decompresses and parses gzipped .xml.gz sitemaps', async () => {
    const gzBuffer = gzipSync(
      Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>
         <urlset><url><loc>https://example.com/gz-page</loc></url></urlset>`,
        'utf-8'
      )
    );

    const pages = await discoverSitemapUrls(
      'https://example.com',
      async (url) => {
        if (url === 'https://example.com/sitemap.xml') {
          return `<sitemapindex><sitemap><loc>https://example.com/sitemap-1.xml.gz</loc></sitemap></sitemapindex>`;
        }
        if (url === 'https://example.com/sitemap-1.xml.gz') {
          return gzBuffer;
        }
        return null;
      }
    );

    expect(pages).toEqual(['https://example.com/gz-page']);
  });

  it('SecretStore strips secrets from project config and hydrates them back', async () => {
    const tmpVault = await fs.mkdtemp(path.join(os.tmpdir(), 'smartclone-vault-'));
    try {
      const store = new SecretStore(tmpVault, {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(`ENC:${s}`, 'utf-8'),
        decryptString: (b) => b.toString('utf-8').replace(/^ENC:/, ''),
      });

      const cfg: ProjectConfig = {
        name: 'secure-proj',
        category: '',
        basePath: tmpVault,
        action: 'download',
        urls: ['https://example.com'],
        urlListFile: '',
        cookies: {},
        options: createDefaultMirrorOptions(),
      };
      cfg.options.ai.apiKey = 'gsk_secret_123';
      cfg.options.proxy.password = 'proxy_pwd_456';

      const sanitized = await store.saveAndStripSecrets(cfg);
      expect(sanitized.options.ai.apiKey).toBe('');
      expect(sanitized.options.proxy.password).toBe('');

      const hydrated = await store.hydrateSecrets(sanitized);
      expect(hydrated.options.ai.apiKey).toBe('gsk_secret_123');
      expect(hydrated.options.proxy.password).toBe('proxy_pwd_456');
    } finally {
      await fs.rm(tmpVault, { recursive: true, force: true });
    }
  });
});
