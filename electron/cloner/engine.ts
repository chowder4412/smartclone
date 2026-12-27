import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ProxyAgent, fetch as undiciFetch } from 'undici';
import { aiDiscoverUrlsAndSummary } from './aiClient';
import { PythonTlsBridge } from './pythonBridge';
import {
  normalizeCrawlUrl,
  processCssContent,
  processHtmlContent,
  resolveRemoteUrl,
  sniffContentTypeFromBuffer,
  urlToLocalRelativePath,
} from './rewriter';
import { discoverSitemapUrls } from './sitemap';
import { CrawlStore, QueueItem } from './store';
import {
  ActiveConnectionInfo,
  CrawlLogEntry,
  CrawlProgress,
  ProjectConfig,
} from './types';

export interface CapturedBrowserAsset {
  url: string;
  contentType: string;
  buffer: Buffer;
}

export type PageRenderer = (
  url: string,
  config: ProjectConfig
) => Promise<{
  html: string;
  finalUrl?: string;
  capturedAssets?: CapturedBrowserAsset[];
} | null>;

const NON_HTML_ASSET_EXT_RE =
  /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|woff2?|ttf|eot|otf|pdf|zip|tar|gz|mp4|webm|mp3|wav|json|xml)$/i;

interface RulePattern {
  include: boolean;
  regex: RegExp;
}

function compileScanRules(rulesText: string): RulePattern[] {
  const tokens = rulesText
    .split(/[\s\r\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const compiled: RulePattern[] = [];
  for (const token of tokens) {
    const sign = token[0];
    if (sign !== '+' && sign !== '-') continue;
    const rawGlob = token.slice(1);
    if (!rawGlob) continue;
    const escaped = rawGlob
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    compiled.push({
      include: sign === '+',
      regex: new RegExp(escaped, 'i'),
    });
  }
  return compiled;
}

function matchesScanRules(url: string, rules: RulePattern[]): boolean {
  let allowed = true;
  for (const rule of rules) {
    if (rule.regex.test(url)) {
      allowed = rule.include;
    }
  }
  return allowed;
}

function looksLikeBlockedOrEmptyShell(status: number, contentType: string, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  if (!contentType.toLowerCase().includes('text/html') && !html.trim().startsWith('<')) {
    return false;
  }

  const lower = html.toLowerCase();
  if (
    lower.includes('cf-browser-verification') ||
    lower.includes('checking your browser') ||
    lower.includes('enable javascript and cookies to continue') ||
    lower.includes('<title>just a moment...</title>')
  ) {
    return true;
  }

  // Empty SPA shell heuristic: <div id="root|app|__next"> with almost no visible text
  const hasSpaMount =
    /<div[^>]+id=["'](root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(html);
  if (hasSpaMount) {
    const visibleText = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (visibleText.length < 180) {
      return true;
    }
  }

  return false;
}

export class SmartCloneEngine {
  private config: ProjectConfig;
  private onProgress: (progress: CrawlProgress) => void;
  private onLog: (entry: CrawlLogEntry) => void;
  private pageRenderer?: PageRenderer;

  private store: CrawlStore;
  private pythonBridge: PythonTlsBridge | null = null;
  private urlToLocalMap = new Map<string, string>();
  private htmlFilesToRewrite = new Map<string, { url: string; localRel: string }>();
  private cssFilesToRewrite = new Map<string, { url: string; localRel: string }>();
  private robotsDisallowCache = new Map<string, string[]>();
  private robotsSitemaps = new Map<string, string[]>();

  private activeConnections = new Map<number, ActiveConnectionInfo>();
  private nextConnId = 1;
  private paused = false;
  private stopped = false;
  private pauseWaiters: Array<() => void> = [];

  private startTimeMs = 0;
  private bytesSaved = 0;
  private linksScanned = 0;
  private filesWritten = 0;
  private filesFailed = 0;
  private currentUrl = '';

  private seedHosts = new Set<string>();
  private seedOrigins = new Set<string>();
  private seedBasePaths = new Map<string, string>();
  private scanRules: RulePattern[] = [];
  private proxyUrl: string | undefined;
  private proxyAgent: ProxyAgent | undefined;
  private logLines: string[] = [];

  constructor(
    config: ProjectConfig,
    onProgress: (progress: CrawlProgress) => void,
    onLog: (entry: CrawlLogEntry) => void,
    pageRenderer?: PageRenderer
  ) {
    this.config = config;
    this.onProgress = onProgress;
    this.onLog = onLog;
    this.pageRenderer = pageRenderer;
    this.scanRules = compileScanRules(config.options.scanRules.rulesText);
    this.store = new CrawlStore(this.cacheDir);

    if (config.options.proxy.host.trim()) {
      const { protocol, host, port, username, password } = config.options.proxy;
      const scheme = protocol === 'socks5' ? 'socks5' : 'http';
      const auth = username.trim()
        ? `${encodeURIComponent(username.trim())}:${encodeURIComponent(password)}@`
        : '';
      const portSuffix = port.trim() ? `:${port.trim()}` : '';
      this.proxyUrl = `${scheme}://${auth}${host.trim()}${portSuffix}`;
      if (scheme === 'http') {
        this.proxyAgent = new ProxyAgent(this.proxyUrl);
      }
    }

    if (
      config.options.spider.usePythonTlsSpoofing ||
      config.options.spider.smartWaterfall ||
      config.options.proxy.protocol === 'socks5'
    ) {
      this.pythonBridge = new PythonTlsBridge();
    }
  }

  private get projectDir(): string {
    return path.join(this.config.basePath, this.config.name);
  }

  private get cacheDir(): string {
    const dirName = this.config.options.logIndexCache.cacheDirectoryName || 'hts-cache';
    return path.join(this.projectDir, dirName);
  }

  private log(level: CrawlLogEntry['level'], message: string, url?: string) {
    const timestamp = new Date().toISOString();
    this.logLines.push(
      `[${timestamp}] [${level.toUpperCase()}] ${message}${url ? ` (${url})` : ''}`
    );
    this.onLog({ timestamp, level, message, url });
  }

  private emitProgress(status: CrawlProgress['status'], errorMessage?: string) {
    this.onProgress({
      status,
      bytesSaved: this.bytesSaved,
      linksScanned: this.linksScanned,
      filesWritten: this.filesWritten,
      filesFailed: this.filesFailed,
      queueLength: this.store.getQueueLength(),
      activeConnections: Array.from(this.activeConnections.values()),
      elapsedSeconds: this.startTimeMs
        ? Math.floor((Date.now() - this.startTimeMs) / 1000)
        : 0,
      currentUrl: this.currentUrl,
      errorMessage,
    });
  }

  pause() {
    if (!this.paused && !this.stopped) {
      this.paused = true;
      this.log('info', 'Mirror paused by user');
      this.emitProgress('paused');
    }
  }

  resume() {
    if (this.paused && !this.stopped) {
      this.paused = false;
      this.log('info', 'Mirror resumed by user');
      const waiters = this.pauseWaiters.splice(0);
      for (const resolve of waiters) resolve();
      this.emitProgress('running');
    }
  }

  stop() {
    this.stopped = true;
    this.paused = false;
    const waiters = this.pauseWaiters.splice(0);
    for (const resolve of waiters) resolve();
    this.log('warn', 'Mirror stopped by user');
  }

  private async waitIfPaused(): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve) => {
      this.pauseWaiters.push(resolve);
    });
  }

  private buildRequestHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'User-Agent': this.config.options.browserId.userAgent,
      'Accept-Language': this.config.options.browserId.acceptLanguage || 'en-US,en;q=0.9',
    };
    if (this.config.options.browserId.defaultReferer.trim()) {
      headers['Referer'] = this.config.options.browserId.defaultReferer.trim();
    }
    if (
      this.config.options.spider.cookiesEnabled &&
      Object.keys(this.config.cookies).length > 0
    ) {
      headers['Cookie'] = Object.entries(this.config.cookies)
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }
    if (this.config.options.expertsOnly.extraHeaders.trim()) {
      for (const line of this.config.options.expertsOnly.extraHeaders.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          const key = line.slice(0, idx).trim();
          const val = line.slice(idx + 1).trim();
          if (key) headers[key] = val;
        }
      }
    }
    return headers;
  }

  private async fetchBufferSimple(url: string): Promise<Buffer | null> {
    try {
      if (this.pythonBridge) {
        const pyRes = await this.pythonBridge.fetch(
          url,
          this.buildRequestHeaders(),
          10,
          this.proxyUrl
        );
        if (pyRes && pyRes.ok) {
          return pyRes.buffer;
        }
      }
      const res = await undiciFetch(url, {
        headers: this.buildRequestHeaders(),
        dispatcher: this.proxyAgent,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      return Buffer.from(await res.arrayBuffer());
    } catch {
      return null;
    }
  }

  private async fetchTextSimple(url: string): Promise<string | null> {
    const buf = await this.fetchBufferSimple(url);
    return buf ? buf.toString('utf-8') : null;
  }

  private async isAllowedByRobots(targetUrl: string): Promise<boolean> {
    if (this.config.options.spider.robotsMode === 'ignore') {
      return true;
    }
    try {
      const parsed = new URL(targetUrl);
      const origin = parsed.origin;
      let disallows = this.robotsDisallowCache.get(origin);
      if (!disallows) {
        disallows = [];
        const sitemaps: string[] = [];
        const text = await this.fetchTextSimple(`${origin}/robots.txt`);
        if (text) {
          let inWildcard = false;
          for (const rawLine of text.split(/\r?\n/)) {
            const line = rawLine.split('#')[0].trim();
            if (!line) continue;
            if (/^user-agent:\s*\*/i.test(line)) {
              inWildcard = true;
            } else if (/^user-agent:/i.test(line)) {
              inWildcard = false;
            } else if (inWildcard && /^disallow:\s*/i.test(line)) {
              const pathRule = line.replace(/^disallow:\s*/i, '').trim();
              if (pathRule) disallows.push(pathRule);
            } else if (/^sitemap:\s*/i.test(line)) {
              const sm = line.replace(/^sitemap:\s*/i, '').trim();
              if (sm) sitemaps.push(sm);
            }
          }
        }
        this.robotsDisallowCache.set(origin, disallows);
        if (sitemaps.length > 0) {
          this.robotsSitemaps.set(origin, sitemaps);
        }
      }

      return !disallows.some((rule) => parsed.pathname.startsWith(rule));
    } catch {
      return true;
    }
  }

  private shouldEnqueue(item: QueueItem): boolean {
    if (this.store.hasVisited(item.url)) return false;

    const { limits, scanRules, links, expertsOnly } = this.config.options;
    if (limits.maxDepth > 0 && item.depth > limits.maxDepth) return false;

    let parsed: URL;
    try {
      parsed = new URL(item.url);
    } catch {
      return false;
    }

    const isSeedHost = this.seedHosts.has(parsed.hostname);
    if (!isSeedHost) {
      if (expertsOnly.travelMode === 'stay_on_site' || scanRules.stayOnSameDomain) {
        if (item.isPageLink) {
          if (limits.maxExternalDepth <= 0 || item.externalDepth > limits.maxExternalDepth) {
            return false;
          }
        } else if (!links.getExternalImagesAndAssets) {
          return false;
        }
      }
    } else if (scanRules.stayOnSameDirectory) {
      const seedBase = this.seedBasePaths.get(parsed.hostname) || '/';
      if (!parsed.pathname.startsWith(seedBase)) {
        if (!scanRules.canGoUp) return false;
      }
    }

    if (!matchesScanRules(item.url, this.scanRules)) {
      return false;
    }

    return true;
  }

  private reachedLimits(): boolean {
    const { limits } = this.config.options;
    if (limits.maxFiles > 0 && this.filesWritten >= limits.maxFiles) return true;
    if (limits.maxBytesTotalMB > 0 && this.bytesSaved >= limits.maxBytesTotalMB * 1024 * 1024) {
      return true;
    }
    if (
      limits.maxTimeSeconds > 0 &&
      (Date.now() - this.startTimeMs) / 1000 >= limits.maxTimeSeconds
    ) {
      return true;
    }
    return false;
  }

  private async fetchViaUndici(
    url: string,
    timeoutSeconds: number
  ): Promise<{ ok: boolean; status: number; statusText: string; contentType: string; finalUrl: string; buffer: Buffer } | null> {
    try {
      const res = await undiciFetch(url, {
        headers: this.buildRequestHeaders(),
        dispatcher: this.proxyAgent,
        signal: AbortSignal.timeout(Math.max(5, timeoutSeconds) * 1000),
        redirect: 'follow',
      });
      const arrayBuffer = await res.arrayBuffer();
      return {
        ok: res.ok,
        status: res.status,
        statusText: res.statusText,
        contentType: res.headers.get('content-type') || '',
        finalUrl: res.url || url,
        buffer: Buffer.from(arrayBuffer),
      };
    } catch {
      return null;
    }
  }

  private async fetchRawWithRetries(
    url: string,
    connId: number,
    forcePython = false
  ): Promise<{ ok: boolean; status: number; statusText: string; contentType: string; finalUrl: string; buffer: Buffer } | null> {
    const { retries, timeoutSeconds } = this.config.options.flowControl;
    const headers = this.buildRequestHeaders();
    const usePython =
      forcePython ||
      (this.config.options.spider.usePythonTlsSpoofing && Boolean(this.pythonBridge));

    for (let attempt = 0; attempt <= retries; attempt++) {
      if (this.stopped) return null;
      const conn = this.activeConnections.get(connId);
      if (conn) {
        conn.status =
          attempt === 0
            ? usePython
              ? 'TLS Fetch'
              : 'Downloading'
            : `Retry ${attempt}/${retries}`;
      }

      if (usePython && this.pythonBridge) {
        const pyRes = await this.pythonBridge.fetch(
          url,
          headers,
          Math.max(5, timeoutSeconds),
          this.proxyUrl
        );
        if (pyRes && !pyRes.error) {
          return {
            ok: pyRes.ok,
            status: pyRes.status,
            statusText: pyRes.statusText,
            contentType: pyRes.contentType,
            finalUrl: url,
            buffer: pyRes.buffer,
          };
        }
      }

      const undiciRes = await this.fetchViaUndici(url, timeoutSeconds);
      if (undiciRes) {
        return undiciRes;
      }

      if (attempt === retries) {
        this.log('error', `Failed after ${retries + 1} attempts`, url);
        return null;
      }
    }
    return null;
  }

  private async processItem(item: QueueItem, connId: number): Promise<void> {
    await this.waitIfPaused();
    if (this.stopped || this.reachedLimits()) return;

    const allowedByRobots = await this.isAllowedByRobots(item.url);
    if (!allowedByRobots) {
      this.log('info', 'Skipped due to robots.txt', item.url);
      return;
    }

    if (this.config.action === 'continue') {
      const cached = this.store.getCacheEntry(item.url);
      if (cached) {
        const diskPath = path.join(this.projectDir, cached.localRelPath);
        try {
          await fs.access(diskPath);
          this.log('info', 'Skipped (already cached)', item.url);
          return;
        } catch {
          // Missing on disk, re-fetch
        }
      }
    }

    this.currentUrl = item.url;
    this.activeConnections.set(connId, {
      id: connId,
      url: item.url,
      status: 'Connecting',
      bytesReceived: 0,
    });
    this.emitProgress('running');

    let contentType = '';
    let buffer: Buffer | null = null;
    let effectiveUrl = item.url;
    let capturedAssets: CapturedBrowserAsset[] = [];

    const isPageCandidate =
      item.isPageLink && !NON_HTML_ASSET_EXT_RE.test(new URL(item.url).pathname);
    const shouldTryBrowserRender =
      this.config.options.spider.renderJsWithBrowser &&
      Boolean(this.pageRenderer) &&
      isPageCandidate;

    // Explicit headless browser mode
    if (shouldTryBrowserRender) {
      const conn = this.activeConnections.get(connId);
      if (conn) {
        conn.status = 'Rendering JS';
        this.emitProgress('running');
      }
      try {
        const rendered = await this.pageRenderer!(item.url, this.config);
        if (rendered && rendered.html) {
          contentType = 'text/html; charset=utf-8';
          buffer = Buffer.from(rendered.html, 'utf-8');
          if (rendered.finalUrl) effectiveUrl = rendered.finalUrl;
          if (rendered.capturedAssets) capturedAssets = rendered.capturedAssets;
        }
      } catch (err) {
        this.log(
          'warn',
          `Headless render failed, falling back to HTTP: ${(err as Error).message}`,
          item.url
        );
      }
    }

    if (!buffer) {
      let res = await this.fetchRawWithRetries(item.url, connId);
      const smartWaterfall = this.config.options.spider.smartWaterfall;

      // Smart Waterfall Tier 2: escalate to Python curl_cffi if blocked or empty shell
      if (
        smartWaterfall &&
        isPageCandidate &&
        this.pythonBridge &&
        (!res || !res.ok || looksLikeBlockedOrEmptyShell(res.status, res.contentType, res.buffer.toString('utf-8')))
      ) {
        const pyRes = await this.fetchRawWithRetries(item.url, connId, true);
        if (pyRes && pyRes.ok) {
          res = pyRes;
        }
      }

      // Smart Waterfall Tier 3: escalate to Pooled Headless BrowserWindow if still blocked or empty SPA shell
      if (
        smartWaterfall &&
        isPageCandidate &&
        this.pageRenderer &&
        (!res || !res.ok || looksLikeBlockedOrEmptyShell(res.status, res.contentType, res.buffer.toString('utf-8')))
      ) {
        const conn = this.activeConnections.get(connId);
        if (conn) {
          conn.status = 'Waterfall → JS';
          this.emitProgress('running');
        }
        try {
          const rendered = await this.pageRenderer(item.url, this.config);
          if (rendered && rendered.html) {
            contentType = 'text/html; charset=utf-8';
            buffer = Buffer.from(rendered.html, 'utf-8');
            if (rendered.finalUrl) effectiveUrl = rendered.finalUrl;
            if (rendered.capturedAssets) capturedAssets = rendered.capturedAssets;
            this.log('info', 'Escalated to headless browser render', item.url);
          }
        } catch {
          // Keep HTTP result if browser escalation fails
        }
      }

      if (!buffer) {
        if (!res) {
          this.filesFailed++;
          this.activeConnections.delete(connId);
          return;
        }

        if (!res.ok) {
          this.filesFailed++;
          this.log('warn', `HTTP ${res.status} ${res.statusText}`, item.url);
          this.activeConnections.delete(connId);
          return;
        }

        contentType = res.contentType;
        effectiveUrl = res.finalUrl || item.url;
        buffer = res.buffer;
      }
    }

    // Save any network-captured assets from the headless browser session first
    for (const asset of capturedAssets) {
      await this.saveCapturedBrowserAsset(asset, item);
    }

    contentType = sniffContentTypeFromBuffer(buffer, contentType);

    const conn = this.activeConnections.get(connId);
    if (conn) {
      conn.bytesReceived = buffer.length;
      conn.status = 'Saving';
      this.emitProgress('running');
    }

    const localRelPath = urlToLocalRelativePath(
      item.url,
      contentType,
      this.config.options.build.structure,
      this.config.options.build.dos83Names
    );
    this.urlToLocalMap.set(item.url, localRelPath);
    this.store.setUrlMapping(item.url, localRelPath);

    const diskPath = path.join(this.projectDir, localRelPath);
    await fs.mkdir(path.dirname(diskPath), { recursive: true });

    const mimeLower = contentType.split(';')[0].trim().toLowerCase();
    const isHtml =
      mimeLower.includes('text/html') ||
      mimeLower.includes('application/xhtml+xml') ||
      localRelPath.toLowerCase().endsWith('.html') ||
      localRelPath.toLowerCase().endsWith('.htm');
    const isCss = mimeLower.includes('text/css') || localRelPath.toLowerCase().endsWith('.css');

    let finalBuffer = buffer;
    if (isHtml) {
      const text = buffer.toString('utf-8');
      const { html, discovered } = processHtmlContent(
        text,
        effectiveUrl,
        localRelPath,
        this.urlToLocalMap,
        {
          rewrite: this.config.options.links.rewriteLinksForOffline,
          parseJsLinks: this.config.options.links.parseJavaScriptLinks,
        }
      );
      finalBuffer = Buffer.from(html, 'utf-8');
      this.htmlFilesToRewrite.set(diskPath, { url: effectiveUrl, localRel: localRelPath });
      this.enqueueDiscovered(discovered, item);

      if (
        this.config.options.ai?.enabled &&
        this.config.options.ai.apiKey.trim()
      ) {
        const pageLooksStuck =
          discovered.length < 3 ||
          /__NEXT_DATA__|__NUXT__|window\.__INITIAL_STATE__/i.test(text);
        const shouldRunAi =
          !this.config.options.ai.rescueOnlyMode ||
          pageLooksStuck ||
          this.config.options.ai.extractMarkdownAndLinks;

        if (shouldRunAi) {
          const aiResult = await aiDiscoverUrlsAndSummary(
            this.config.options.ai,
            effectiveUrl,
            text
          );
          if (aiResult.urls.length > 0) {
            const aiDiscovered = aiResult.urls
              .map((u) => resolveRemoteUrl(effectiveUrl, u))
              .filter((u): u is string => Boolean(u))
              .map((url) => ({
                url,
                isPageLink: !NON_HTML_ASSET_EXT_RE.test(new URL(url).pathname),
              }));
            this.enqueueDiscovered(aiDiscovered, item);
          }
          if (this.config.options.ai.extractMarkdownAndLinks && aiResult.markdown.trim()) {
            await fs.writeFile(`${diskPath}.ai.md`, aiResult.markdown, 'utf-8');
          }
        }
      }
    } else if (isCss) {
      const text = buffer.toString('utf-8');
      const { css, discovered } = processCssContent(
        text,
        effectiveUrl,
        localRelPath,
        this.urlToLocalMap,
        this.config.options.links.rewriteLinksForOffline
      );
      finalBuffer = Buffer.from(css, 'utf-8');
      this.cssFilesToRewrite.set(diskPath, { url: effectiveUrl, localRel: localRelPath });
      this.enqueueDiscovered(discovered, item);
    }

    await fs.writeFile(diskPath, finalBuffer);

    this.bytesSaved += finalBuffer.length;
    this.filesWritten++;
    this.store.setCacheEntry({
      url: item.url,
      localRelPath,
      contentType,
      bytes: finalBuffer.length,
    });

    this.log('success', `Saved (${finalBuffer.length} B)`, item.url);
    this.activeConnections.delete(connId);

    if (this.config.options.limits.maxRateKBps > 0) {
      const delayMs = Math.min(
        2000,
        Math.floor((finalBuffer.length / 1024 / this.config.options.limits.maxRateKBps) * 1000)
      );
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }

  private async saveCapturedBrowserAsset(
    asset: CapturedBrowserAsset,
    parent: QueueItem
  ): Promise<void> {
    if (this.config.action === 'get_files' || this.reachedLimits()) return;
    let normalizedUrl: string;
    try {
      normalizedUrl = normalizeCrawlUrl(asset.url);
    } catch {
      return;
    }
    if (this.store.hasVisited(normalizedUrl) || this.urlToLocalMap.has(normalizedUrl)) {
      return;
    }

    const candidate: QueueItem = {
      url: normalizedUrl,
      depth: parent.depth,
      externalDepth: parent.externalDepth,
      isPageLink: false,
    };
    if (!this.shouldEnqueue(candidate)) return;

    const sniffedType = sniffContentTypeFromBuffer(asset.buffer, asset.contentType);
    const localRelPath = urlToLocalRelativePath(
      normalizedUrl,
      sniffedType,
      this.config.options.build.structure,
      this.config.options.build.dos83Names
    );
    const diskPath = path.join(this.projectDir, localRelPath);
    await fs.mkdir(path.dirname(diskPath), { recursive: true });
    await fs.writeFile(diskPath, asset.buffer);

    this.store.markVisitedAndEnqueue(candidate);
    // Dequeue immediately since we already wrote it from the browser response
    this.urlToLocalMap.set(normalizedUrl, localRelPath);
    this.bytesSaved += asset.buffer.length;
    this.filesWritten++;
    this.store.setCacheEntry({
      url: normalizedUrl,
      localRelPath,
      contentType: sniffedType,
      bytes: asset.buffer.length,
    });
  }

  private enqueueDiscovered(
    discovered: Array<{ url: string; isPageLink: boolean }>,
    parent: QueueItem
  ) {
    if (this.config.action === 'get_files') return;

    for (const asset of discovered) {
      this.linksScanned++;
      if (this.config.action === 'single_pages' && asset.isPageLink) {
        continue;
      }
      if (this.store.hasVisited(asset.url)) continue;

      let isSameHost = false;
      try {
        isSameHost = this.seedHosts.has(new URL(asset.url).hostname);
      } catch {
        continue;
      }

      const nextItem: QueueItem = {
        url: asset.url,
        depth: asset.isPageLink ? parent.depth + 1 : parent.depth,
        externalDepth: isSameHost ? parent.externalDepth : parent.externalDepth + 1,
        isPageLink: asset.isPageLink,
      };

      if (this.shouldEnqueue(nextItem)) {
        this.store.markVisitedAndEnqueue(nextItem);
      }
    }
  }

  private async runFinalRewritePass(): Promise<void> {
    if (!this.config.options.links.rewriteLinksForOffline) return;

    for (const [diskPath, info] of this.htmlFilesToRewrite.entries()) {
      if (this.stopped) break;
      try {
        const raw = await fs.readFile(diskPath, 'utf-8');
        const { html } = processHtmlContent(raw, info.url, info.localRel, this.urlToLocalMap, {
          rewrite: true,
          parseJsLinks: false,
        });
        await fs.writeFile(diskPath, html, 'utf-8');
      } catch {
        // Ignore single file rewrite errors
      }
    }

    for (const [diskPath, info] of this.cssFilesToRewrite.entries()) {
      if (this.stopped) break;
      try {
        const raw = await fs.readFile(diskPath, 'utf-8');
        const { css } = processCssContent(raw, info.url, info.localRel, this.urlToLocalMap, true);
        await fs.writeFile(diskPath, css, 'utf-8');
      } catch {
        // Ignore single file rewrite errors
      }
    }
  }

  private async writeTopIndexAndLog(): Promise<void> {
    if (this.config.options.build.generateTopIndex) {
      const seedLinks = this.config.urls
        .map((u) => {
          const withScheme = /^https?:\/\//i.test(u.trim()) ? u.trim() : `https://${u.trim()}`;
          let normalized = withScheme;
          try {
            normalized = new URL(withScheme).toString();
          } catch {
            // keep as-is
          }
          const localRel = this.urlToLocalMap.get(normalized) || this.urlToLocalMap.get(u);
          return localRel
            ? `<li><a href="${localRel.replace(/\\/g, '/')}">${u}</a></li>`
            : `<li>${u} (not downloaded)</li>`;
        })
        .join('\n');

      const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SmartClone Index — ${this.config.name}</title>
  <style>
    body { font-family: Segoe UI, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; color: #1e293b; }
    h1 { font-size: 20px; margin-bottom: 6px; }
    p { color: #475569; font-size: 14px; }
    ul { line-height: 1.8; }
  </style>
</head>
<body>
  <h1>SmartClone Offline Mirror: ${this.config.name}</h1>
  <p>Mirrored on ${new Date().toLocaleString()} (${this.filesWritten} files saved, ${(this.bytesSaved / 1024).toFixed(1)} KB)</p>
  <ul>
    ${seedLinks}
  </ul>
</body>
</html>`;
      await fs.writeFile(path.join(this.projectDir, 'index.html'), indexHtml, 'utf-8');
    }

    if (this.config.options.logIndexCache.saveLogFile) {
      await fs.writeFile(
        path.join(this.projectDir, 'hts-log.txt'),
        this.logLines.join('\n'),
        'utf-8'
      );
    }
  }

  async run(): Promise<CrawlProgress> {
    this.startTimeMs = Date.now();
    await fs.mkdir(this.projectDir, { recursive: true });

    const loadCache =
      this.config.options.logIndexCache.useCacheForUpdates ||
      this.config.action === 'continue' ||
      this.config.action === 'update';
    const cachedCount = await this.store.init(loadCache);
    if (cachedCount > 0) {
      for (const m of this.store.getAllCachedMappings()) {
        this.urlToLocalMap.set(m.url, m.localRelPath);
      }
      this.log(
        'info',
        `Loaded ${cachedCount} cached entries (${this.store.isSqlite ? 'SQLite' : 'JSON'})`
      );
    }

    try {
      for (const rawUrl of this.config.urls) {
        const normalized = rawUrl.trim();
        if (!normalized) continue;
        const withScheme = /^https?:\/\//i.test(normalized)
          ? normalized
          : `https://${normalized}`;
        try {
          const parsed = new URL(withScheme);
          this.seedHosts.add(parsed.hostname);
          this.seedOrigins.add(parsed.origin);
          const dirPath = parsed.pathname.endsWith('/')
            ? parsed.pathname
            : path.posix.dirname(parsed.pathname);
          this.seedBasePaths.set(parsed.hostname, dirPath || '/');
          const cleanUrl = normalizeCrawlUrl(parsed.toString());
          this.store.markVisitedAndEnqueue({
            url: cleanUrl,
            depth: 0,
            externalDepth: 0,
            isPageLink: true,
          });
        } catch {
          this.log('warn', `Invalid seed URL skipped: ${normalized}`);
        }
      }

      if (
        this.config.options.spider.discoverSitemaps &&
        this.config.action !== 'get_files' &&
        this.config.action !== 'single_pages' &&
        this.config.options.limits.maxDepth !== 0
      ) {
        for (const origin of this.seedOrigins) {
          const extra = this.robotsSitemaps.get(origin) || [];
          const sitemapUrls = await discoverSitemapUrls(
            origin,
            (u) => this.fetchBufferSimple(u),
            extra
          );
          let added = 0;
          for (const smUrl of sitemapUrls) {
            const item: QueueItem = {
              url: smUrl,
              depth: 1,
              externalDepth: 0,
              isPageLink: true,
            };
            if (this.shouldEnqueue(item) && this.store.markVisitedAndEnqueue(item)) {
              added++;
            }
          }
          if (added > 0) {
            this.log('info', `Discovered ${added} URLs from sitemap.xml`, origin);
          }
        }
      }

      if (this.store.getQueueLength() === 0) {
        this.log('error', 'No valid URLs provided to mirror.');
        this.emitProgress('error', 'No valid URLs provided.');
        return {
          status: 'error',
          bytesSaved: 0,
          linksScanned: 0,
          filesWritten: 0,
          filesFailed: 0,
          queueLength: 0,
          activeConnections: [],
          elapsedSeconds: 0,
          currentUrl: '',
          errorMessage: 'No valid URLs provided.',
        };
      }

      this.log(
        'info',
        `Starting mirror for "${this.config.name}" (${this.store.getQueueLength()} queued, store: ${this.store.isSqlite ? 'SQLite' : 'Memory'})`
      );
      this.emitProgress('running');

      const maxWorkers = Math.max(
        1,
        Math.min(16, this.config.options.flowControl.connections || 4)
      );
      const heartbeat = setInterval(() => {
        if (!this.stopped) {
          this.emitProgress(this.paused ? 'paused' : 'running');
        }
      }, 1000);

      const worker = async () => {
        while (!this.stopped && !this.reachedLimits()) {
          await this.waitIfPaused();
          if (this.stopped) break;
          const next = this.store.dequeue();
          if (!next) break;
          const connId = this.nextConnId++;
          await this.processItem(next, connId);
          this.emitProgress(this.paused ? 'paused' : 'running');
        }
      };

      try {
        const workers = Array.from({ length: maxWorkers }, () => worker());
        await Promise.all(workers);
      } finally {
        clearInterval(heartbeat);
      }

      if (!this.stopped) {
        await this.runFinalRewritePass();
        await this.writeTopIndexAndLog();
      }

      const finalStatus: CrawlProgress['status'] = this.stopped ? 'stopped' : 'completed';
      this.log(
        'info',
        `Mirror ${finalStatus}: ${this.filesWritten} files written, ${this.filesFailed} failed, ${(this.bytesSaved / 1024).toFixed(1)} KB`
      );
      this.emitProgress(finalStatus);

      return {
        status: finalStatus,
        bytesSaved: this.bytesSaved,
        linksScanned: this.linksScanned,
        filesWritten: this.filesWritten,
        filesFailed: this.filesFailed,
        queueLength: this.store.getQueueLength(),
        activeConnections: [],
        elapsedSeconds: Math.floor((Date.now() - this.startTimeMs) / 1000),
        currentUrl: this.currentUrl,
      };
    } finally {
      this.pythonBridge?.close();
      await this.store.flushAndClose();
    }
  }
}
