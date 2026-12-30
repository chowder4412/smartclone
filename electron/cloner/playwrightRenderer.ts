import { Browser, chromium } from 'playwright-core';
import { PageRenderer } from './engine';
import { ProjectConfig } from './types';

export class PlaywrightPageRenderer {
  private browser: Browser | null = null;
  private initPromise: Promise<Browser | null> | null = null;
  private unavailable = false;

  private async getBrowser(config: ProjectConfig): Promise<Browser | null> {
    if (this.unavailable) return null;
    if (this.browser && this.browser.isConnected()) return this.browser;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const proxyHost = config.options.proxy.host.trim();
      const proxyPort = config.options.proxy.port.trim();
      const scheme = config.options.proxy.protocol === 'socks5' ? 'socks5' : 'http';
      const proxy = proxyHost
        ? {
            server: `${scheme}://${proxyHost}${proxyPort ? `:${proxyPort}` : ''}`,
            username: config.options.proxy.username.trim() || undefined,
            password: config.options.proxy.password || undefined,
          }
        : undefined;

      const launchAttempts: Array<Parameters<typeof chromium.launch>[0]> = [
        { headless: true, proxy },
        { headless: true, channel: 'msedge', proxy },
        { headless: true, channel: 'chrome', proxy },
      ];

      for (const opts of launchAttempts) {
        try {
          const b = await chromium.launch(opts);
          this.browser = b;
          return b;
        } catch {
          // Try next browser channel
        }
      }

      this.unavailable = true;
      return null;
    })();

    try {
      return await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  asPageRenderer(): PageRenderer {
    return async (targetUrl, config) => {
      const browser = await this.getBrowser(config);
      if (!browser) return null;

      const timeoutMs = Math.max(8000, (config.options.flowControl.timeoutSeconds || 30) * 1000);
      const waitMs = Math.max(0, Math.min(15000, config.options.spider.browserWaitMs ?? 1500));

      const context = await browser.newContext({
        userAgent: config.options.browserId.userAgent,
        viewport: { width: 1280, height: 800 },
      });

      try {
        if (config.options.spider.cookiesEnabled && Object.keys(config.cookies).length > 0) {
          const parsed = new URL(targetUrl);
          await context.addCookies(
            Object.entries(config.cookies).map(([name, value]) => ({
              name,
              value,
              domain: parsed.hostname,
              path: '/',
            }))
          );
        }

        const page = await context.newPage();
        await page.goto(targetUrl, {
          waitUntil: 'domcontentloaded',
          timeout: timeoutMs,
        });

        await page.waitForLoadState('networkidle', { timeout: Math.min(6000, timeoutMs) }).catch(() => {});
        if (waitMs > 0) {
          await page.waitForTimeout(waitMs);
        }

        // Trigger lazy-loaded images/sections
        await page
          .evaluate(async () => {
            const total = Math.min(document.body ? document.body.scrollHeight : 0, 8000);
            for (let y = 0; y < total; y += 1000) {
              window.scrollTo(0, y);
              await new Promise((r) => setTimeout(r, 100));
            }
            window.scrollTo(0, 0);
          })
          .catch(() => {});

        const html = await page.content();
        return {
          html,
          finalUrl: page.url(),
        };
      } finally {
        await context.close().catch(() => {});
      }
    };
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}
