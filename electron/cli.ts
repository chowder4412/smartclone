#!/usr/bin/env node
import * as fs from 'node:fs';
import * as fsPromises from 'node:fs/promises';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_AI_MODELS, planCloneFromPrompt } from './cloner/aiClient';
import { SmartCloneEngine } from './cloner/engine';
import { PlaywrightPageRenderer } from './cloner/playwrightRenderer';
import { AiProvider, createDefaultMirrorOptions, ProjectConfig } from './cloner/types';

export interface ParsedCliOptions {
  urls: string[];
  out: string;
  name?: string;
  singlePages: boolean;
  depth: number;
  connections: number;
  proxy?: string;
  rules?: string;
  noJs: boolean;
  noTls: boolean;
  noSitemap: boolean;
  ignoreRobots: boolean;
  aiProvider?: AiProvider;
  aiKey?: string;
  aiModel?: string;
  aiPrompt?: string;
  serve: boolean;
  help: boolean;
  version: boolean;
}

function getDefaultBasePath(): string {
  const winDefault = 'C:\\My Web Sites';
  if (process.platform === 'win32' && fs.existsSync(winDefault)) {
    return winDefault;
  }
  return path.join(os.homedir(), 'My Web Sites');
}

export function parseCliArgs(argv: string[]): ParsedCliOptions {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      name: { type: 'string', short: 'n' },
      'single-pages': { type: 'boolean', default: false },
      depth: { type: 'string', short: 'd', default: '3' },
      connections: { type: 'string', short: 'c', default: '4' },
      proxy: { type: 'string' },
      rules: { type: 'string' },
      'no-js': { type: 'boolean', default: false },
      'no-tls': { type: 'boolean', default: false },
      'no-sitemap': { type: 'boolean', default: false },
      'ignore-robots': { type: 'boolean', default: false },
      'ai-provider': { type: 'string' },
      'ai-key': { type: 'string' },
      'ai-model': { type: 'string' },
      'ai-prompt': { type: 'string' },
      serve: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });

  return {
    urls: positionals,
    out: (values.out as string | undefined) || getDefaultBasePath(),
    name: values.name as string | undefined,
    singlePages: Boolean(values['single-pages']),
    depth: Math.max(0, Number(values.depth) || 3),
    connections: Math.max(1, Math.min(16, Number(values.connections) || 4)),
    proxy: values.proxy as string | undefined,
    rules: values.rules as string | undefined,
    noJs: Boolean(values['no-js']),
    noTls: Boolean(values['no-tls']),
    noSitemap: Boolean(values['no-sitemap']),
    ignoreRobots: Boolean(values['ignore-robots']),
    aiProvider: values['ai-provider'] as AiProvider | undefined,
    aiKey: values['ai-key'] as string | undefined,
    aiModel: values['ai-model'] as string | undefined,
    aiPrompt: values['ai-prompt'] as string | undefined,
    serve: Boolean(values.serve),
    help: Boolean(values.help),
    version: Boolean(values.version),
  };
}

function printHelp(): void {
  console.log(`SmartClone CLI — Website Copier (Node + Playwright + Python curl_cffi)

Usage:
  smartclone <url...> [options]

Options:
  -o, --out <dir>            Base output directory (default: ~/My Web Sites)
  -n, --name <project>       Project folder name (default: hostname of first URL)
  --single-pages             Clone only the listed page URL(s) + their assets
  -d, --depth <n>            Max crawl depth (default: 3)
  -c, --connections <n>      Concurrent workers 1-16 (default: 4)
  --proxy <url>              HTTP or SOCKS5 proxy (e.g. socks5://127.0.0.1:1080)
  --rules <rules>            Wildcard scan rules (e.g. "-*.zip +*.png")
  --no-js                    Disable Playwright headless JS rendering
  --no-tls                   Disable Python curl_cffi TLS spoofing
  --no-sitemap               Disable sitemap.xml discovery
  --ignore-robots            Ignore robots.txt rules
  --ai-provider <name>       groq | openrouter | grok | gemini | openai | claude
  --ai-key <key>             API key for AI assistance
  --ai-model <model>         Model ID override
  --ai-prompt <text>         "Tell AI what to clone" plain-English configuration
  --serve                    Start local HTTP preview server after cloning
  -v, --version              Show version
  -h, --help                 Show this help message

Examples:
  smartclone https://example.com
  smartclone https://example.com --name my-site --depth 3 --serve
  smartclone https://example.com/home https://example.com/about --single-pages
  smartclone https://example.com --proxy socks5://127.0.0.1:1080 --no-tls
  smartclone --ai-provider groq --ai-key gsk_xxx --ai-prompt "Clone /docs of https://example.com"
`);
}

async function startCliPreviewServer(projectDir: string, primaryHost: string): Promise<number> {
  const primaryRoot = fs.existsSync(path.join(projectDir, primaryHost))
    ? path.join(projectDir, primaryHost)
    : projectDir;

  const mimeMap: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.woff2': 'font/woff2',
    '.json': 'application/json; charset=utf-8',
  };

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '') || 'index.html';
    const candidates = [path.resolve(primaryRoot, relPath), path.resolve(projectDir, relPath)];
    const found = candidates.find(
      (c) => c.startsWith(path.resolve(projectDir)) && fs.existsSync(c) && fs.statSync(c).isFile()
    );
    const target = found || path.join(primaryRoot, 'index.html');
    if (!fs.existsSync(target)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'application/octet-stream' });
    res.end(await fsPromises.readFile(target));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  return (server.address() as { port: number }).port;
}

async function main(): Promise<void> {
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.version) {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf-8')
    ) as { version: string };
    console.log(`smartclone v${pkg.version}`);
    return;
  }

  if (opts.help || (opts.urls.length === 0 && !opts.aiPrompt)) {
    printHelp();
    process.exitCode = opts.help ? 0 : 1;
    return;
  }

  const mirrorOptions = createDefaultMirrorOptions();
  mirrorOptions.limits.maxDepth = opts.depth;
  mirrorOptions.flowControl.connections = opts.connections;
  mirrorOptions.spider.renderJsWithBrowser = !opts.noJs;
  mirrorOptions.spider.usePythonTlsSpoofing = !opts.noTls;
  mirrorOptions.spider.discoverSitemaps = !opts.noSitemap;
  if (opts.ignoreRobots) {
    mirrorOptions.spider.robotsMode = 'ignore';
  }
  if (opts.rules) {
    mirrorOptions.scanRules.rulesText = opts.rules;
  }
  if (opts.proxy) {
    const parsedProxy = new URL(
      /^[a-z0-9]+:\/\//i.test(opts.proxy) ? opts.proxy : `http://${opts.proxy}`
    );
    mirrorOptions.proxy.protocol = parsedProxy.protocol.startsWith('socks5') ? 'socks5' : 'http';
    mirrorOptions.proxy.host = parsedProxy.hostname;
    mirrorOptions.proxy.port = parsedProxy.port;
    mirrorOptions.proxy.username = decodeURIComponent(parsedProxy.username);
    mirrorOptions.proxy.password = decodeURIComponent(parsedProxy.password);
  }

  if (opts.aiKey && opts.aiProvider) {
    mirrorOptions.ai.enabled = true;
    mirrorOptions.ai.provider = opts.aiProvider;
    mirrorOptions.ai.apiKey = opts.aiKey;
    mirrorOptions.ai.model = opts.aiModel || DEFAULT_AI_MODELS[opts.aiProvider];
  }

  let targetUrls = opts.urls;
  let action: ProjectConfig['action'] = opts.singlePages ? 'single_pages' : 'download';

  if (opts.aiPrompt && mirrorOptions.ai.enabled) {
    console.log(`Asking ${mirrorOptions.ai.provider} to plan clone...`);
    const plan = await planCloneFromPrompt(mirrorOptions.ai, opts.aiPrompt, targetUrls);
    console.log(`AI Plan: ${plan.explanation}`);
    if (plan.action) action = plan.action;
    if (plan.urls && plan.urls.length > 0) targetUrls = plan.urls;
    if (plan.rulesText) mirrorOptions.scanRules.rulesText = plan.rulesText;
    if (typeof plan.maxDepth === 'number') mirrorOptions.limits.maxDepth = plan.maxDepth;
    if (typeof plan.renderJsWithBrowser === 'boolean') {
      mirrorOptions.spider.renderJsWithBrowser = plan.renderJsWithBrowser;
    }
    if (typeof plan.usePythonTlsSpoofing === 'boolean') {
      mirrorOptions.spider.usePythonTlsSpoofing = plan.usePythonTlsSpoofing;
    }
  }

  if (targetUrls.length === 0) {
    console.error('Error: No target URLs provided.');
    process.exitCode = 1;
    return;
  }

  const firstNormalized = /^https?:\/\//i.test(targetUrls[0])
    ? targetUrls[0]
    : `https://${targetUrls[0]}`;
  const primaryHost = new URL(firstNormalized).hostname;
  const projectName = opts.name || primaryHost;

  const config: ProjectConfig = {
    name: projectName,
    category: 'cli',
    basePath: opts.out,
    action,
    urls: targetUrls,
    urlListFile: '',
    cookies: {},
    options: mirrorOptions,
  };

  const pwRenderer = new PlaywrightPageRenderer();
  const engine = new SmartCloneEngine(
    config,
    () => {},
    (entry) => {
      const prefix =
        entry.level === 'error' ? 'ERR' : entry.level === 'warn' ? 'WRN' : 'INF';
      console.log(`[${prefix}] ${entry.message}${entry.url ? ` (${entry.url})` : ''}`);
    },
    pwRenderer.asPageRenderer()
  );

  try {
    const result = await engine.run();
    const projectDir = path.join(opts.out, projectName);
    console.log(
      `\nDone (${result.status}): ${result.filesWritten} files written, ${(result.bytesSaved / 1024).toFixed(1)} KB -> ${projectDir}`
    );

    if (opts.serve) {
      const port = await startCliPreviewServer(projectDir, primaryHost);
      console.log(`Preview server running at http://127.0.0.1:${port}/ (Press Ctrl+C to stop)`);
      await new Promise(() => {});
    }
  } finally {
    await pwRenderer.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fatal error:', (err as Error).message);
    process.exitCode = 1;
  });
}
