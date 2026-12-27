import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SmartCloneEngine } from './engine';
import { createDefaultMirrorOptions, ProjectConfig } from './types';

describe('SmartCloneEngine headless pageRenderer integration', () => {
  let tempDir = '';

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
      tempDir = '';
    }
  });

  it('uses pageRenderer for HTML pages when renderJsWithBrowser is enabled', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smartclone-test-'));
    const options = createDefaultMirrorOptions();
    options.spider.renderJsWithBrowser = true;
    options.spider.usePythonTlsSpoofing = false;
    options.spider.discoverSitemaps = false;
    options.spider.robotsMode = 'ignore';
    options.limits.maxDepth = 1;

    const config: ProjectConfig = {
      name: 'spa-test',
      category: '',
      basePath: tempDir,
      action: 'download',
      urls: ['https://spa.example.com/'],
      urlListFile: '',
      cookies: {},
      options,
    };

    const renderedUrls: string[] = [];
    const engine = new SmartCloneEngine(
      config,
      () => {},
      () => {},
      async (url) => {
        renderedUrls.push(url);
        if (url === 'https://spa.example.com/') {
          return {
            html: '<html><body><div id="root"><a href="/dashboard">Dashboard</a></div></body></html>',
          };
        }
        if (url === 'https://spa.example.com/dashboard') {
          return {
            html: '<html><body><h1>Dashboard</h1></body></html>',
          };
        }
        return null;
      }
    );

    const progress = await engine.run();
    expect(progress.status).toBe('completed');
    expect(progress.filesWritten).toBe(2);
    expect(renderedUrls).toEqual([
      'https://spa.example.com/',
      'https://spa.example.com/dashboard',
    ]);

    const indexContent = await fs.readFile(
      path.join(tempDir, 'spa-test', 'spa.example.com', 'index.html'),
      'utf-8'
    );
    expect(indexContent).toContain('href="dashboard.html"');
  });

  it('single_pages mode downloads multiple specific URLs + assets without crawling other pages', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smartclone-single-'));
    const options = createDefaultMirrorOptions();
    options.spider.renderJsWithBrowser = true;
    options.spider.usePythonTlsSpoofing = false;
    options.spider.discoverSitemaps = false;
    options.spider.robotsMode = 'ignore';

    const config: ProjectConfig = {
      name: 'selected-pages',
      category: '',
      basePath: tempDir,
      action: 'single_pages',
      urls: ['https://spa.example.com/home', 'https://spa.example.com/about'],
      urlListFile: '',
      cookies: {},
      options,
    };

    const renderedUrls: string[] = [];
    const engine = new SmartCloneEngine(
      config,
      () => {},
      () => {},
      async (url) => {
        renderedUrls.push(url);
        if (url === 'https://spa.example.com/home') {
          return {
            html: '<html><body><h1>Home</h1><a href="/contact">Contact</a></body></html>',
          };
        }
        if (url === 'https://spa.example.com/about') {
          return {
            html: '<html><body><h1>About</h1><a href="/pricing">Pricing</a></body></html>',
          };
        }
        return null;
      }
    );

    const progress = await engine.run();
    expect(progress.status).toBe('completed');
    expect(progress.filesWritten).toBe(2);
    expect(renderedUrls.sort()).toEqual([
      'https://spa.example.com/about',
      'https://spa.example.com/home',
    ]);

    const topIndex = await fs.readFile(path.join(tempDir, 'selected-pages', 'index.html'), 'utf-8');
    expect(topIndex).toContain('spa.example.com/home.html');
    expect(topIndex).toContain('spa.example.com/about.html');
  });

  it('smartWaterfall auto-escalates from empty SPA shell HTTP response to headless pageRenderer', async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'smartclone-waterfall-'));

    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><body><div id="root"></div><script src="/app.js"></script></body></html>');
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${address.port}/`;

    try {
      const options = createDefaultMirrorOptions();
      options.spider.renderJsWithBrowser = false;
      options.spider.smartWaterfall = true;
      options.spider.discoverSitemaps = false;
      options.spider.robotsMode = 'ignore';

      const config: ProjectConfig = {
        name: 'waterfall-test',
        category: '',
        basePath: tempDir,
        action: 'single_pages',
        urls: [baseUrl],
        urlListFile: '',
        cookies: {},
        options,
      };

      let escalated = false;
      const engine = new SmartCloneEngine(
        config,
        () => {},
        () => {},
        async () => {
          escalated = true;
          return {
            html: '<html><body><div id="root"><h1>Hydrated Content</h1></div></body></html>',
          };
        }
      );

      const progress = await engine.run();
      expect(progress.status).toBe('completed');
      expect(escalated).toBe(true);

      const savedHtml = await fs.readFile(
        path.join(tempDir, 'waterfall-test', '127.0.0.1', 'index.html'),
        'utf-8'
      );
      expect(savedHtml).toContain('Hydrated Content');
    } finally {
      server.close();
    }
  });
});
