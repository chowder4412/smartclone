export type MirrorAction =
  | 'download'
  | 'download_interactive'
  | 'single_pages'
  | 'get_files'
  | 'update'
  | 'continue';

export interface ProxyOptions {
  protocol?: 'http' | 'socks5';
  host: string;
  port: string;
  username: string;
  password: string;
  useForFtp: boolean;
  hidePassword: boolean;
}

export interface ScanRulesOptions {
  rulesText: string;
  stayOnSameDomain: boolean;
  stayOnSameDirectory: boolean;
  canGoDown: boolean;
  canGoUp: boolean;
}

export interface LimitsOptions {
  maxDepth: number;
  maxExternalDepth: number;
  maxBytesTotalMB: number;
  maxFiles: number;
  maxTimeSeconds: number;
  maxRateKBps: number;
}

export interface FlowControlOptions {
  connections: number;
  timeoutSeconds: number;
  retries: number;
  minTransferRateBps: number;
  removeTimeoutHost: boolean;
}

export interface LinksOptions {
  getExternalImagesAndAssets: boolean;
  attemptDetectAllLinks: boolean;
  parseJavaScriptLinks: boolean;
  rewriteLinksForOffline: boolean;
}

export type BuildStructure =
  | 'original'
  | 'html_web_other_images'
  | 'flat'
  | 'domain_folders';

export interface BuildOptions {
  structure: BuildStructure;
  dos83Names: boolean;
  noErrorPages: boolean;
  generateTopIndex: boolean;
}

export type RobotsMode = 'ignore' | 'follow' | 'always_follow';

export interface SpiderOptions {
  robotsMode: RobotsMode;
  cookiesEnabled: boolean;
  parseAllCookiesFromLogin: boolean;
  tolerantRequests: boolean;
  forceOldHttp10: boolean;
  renderJsWithBrowser: boolean;
  browserWaitMs: number;
  discoverSitemaps: boolean;
  usePythonTlsSpoofing: boolean;
  smartWaterfall: boolean;
}

export interface MimeTypesOptions {
  assumeHtmlForUnknown: boolean;
  customMappings: string;
}

export interface BrowserIdOptions {
  preset: string;
  userAgent: string;
  acceptLanguage: string;
  defaultReferer: string;
}

export interface LogIndexCacheOptions {
  saveLogFile: boolean;
  makeIndex: boolean;
  useCacheForUpdates: boolean;
  cacheDirectoryName: string;
}

export interface ExpertsOnlyOptions {
  travelMode: 'stay_on_site' | 'same_address' | 'everywhere';
  debugHeaders: boolean;
  extraHeaders: string;
}

export type AiProvider = 'groq' | 'openrouter' | 'grok' | 'gemini' | 'openai' | 'claude';

export interface AiOptions {
  enabled: boolean;
  provider: AiProvider;
  apiKey: string;
  model: string;
  extractMarkdownAndLinks: boolean;
  rescueOnlyMode: boolean;
}

export interface AiClonePlan {
  action?: MirrorAction;
  urls?: string[];
  rulesText?: string;
  maxDepth?: number;
  renderJsWithBrowser?: boolean;
  usePythonTlsSpoofing?: boolean;
  explanation: string;
}

export interface MirrorOptions {
  proxy: ProxyOptions;
  scanRules: ScanRulesOptions;
  limits: LimitsOptions;
  flowControl: FlowControlOptions;
  links: LinksOptions;
  build: BuildOptions;
  spider: SpiderOptions;
  mimeTypes: MimeTypesOptions;
  browserId: BrowserIdOptions;
  logIndexCache: LogIndexCacheOptions;
  expertsOnly: ExpertsOnlyOptions;
  ai: AiOptions;
}

export interface ProjectConfig {
  name: string;
  category: string;
  basePath: string;
  action: MirrorAction;
  urls: string[];
  urlListFile: string;
  cookies: Record<string, string>;
  options: MirrorOptions;
  updatedAt?: string;
}

export interface ActiveConnectionInfo {
  id: number;
  url: string;
  status: string;
  bytesReceived: number;
}

export interface CrawlProgress {
  status: 'idle' | 'running' | 'paused' | 'completed' | 'stopped' | 'error';
  bytesSaved: number;
  linksScanned: number;
  filesWritten: number;
  filesFailed: number;
  queueLength: number;
  activeConnections: ActiveConnectionInfo[];
  elapsedSeconds: number;
  currentUrl: string;
  errorMessage?: string;
}

export interface CrawlLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  url?: string;
}

export interface FileTreeNode {
  name: string;
  path: string;
  isDirectory: boolean;
  size?: number;
  children?: FileTreeNode[];
}

export const DEFAULT_USER_AGENTS: Record<string, string> = {
  'SmartClone / Mozilla 5.0 (Windows NT 10.0; Win64; x64)':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SmartClone/1.0',
  'Chrome 131 (Windows)':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Firefox 133 (Windows)':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'HTTrack 3.52':
    'Mozilla/4.5 (compatible; HTTrack 3.0x; Windows 98)',
  'Googlebot':
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};

export function createDefaultMirrorOptions(): MirrorOptions {
  return {
    proxy: {
      protocol: 'http',
      host: '',
      port: '',
      username: '',
      password: '',
      useForFtp: true,
      hidePassword: false,
    },
    scanRules: {
      rulesText:
        '-*.zip -*.tar.gz -*.exe\n+*.png +*.jpg +*.jpeg +*.gif +*.svg +*.webp +*.css +*.js',
      stayOnSameDomain: true,
      stayOnSameDirectory: false,
      canGoDown: true,
      canGoUp: false,
    },
    limits: {
      maxDepth: 3,
      maxExternalDepth: 0,
      maxBytesTotalMB: 0,
      maxFiles: 500,
      maxTimeSeconds: 0,
      maxRateKBps: 0,
    },
    flowControl: {
      connections: 4,
      timeoutSeconds: 30,
      retries: 2,
      minTransferRateBps: 0,
      removeTimeoutHost: false,
    },
    links: {
      getExternalImagesAndAssets: true,
      attemptDetectAllLinks: true,
      parseJavaScriptLinks: false,
      rewriteLinksForOffline: true,
    },
    build: {
      structure: 'domain_folders',
      dos83Names: false,
      noErrorPages: false,
      generateTopIndex: true,
    },
    spider: {
      robotsMode: 'follow',
      cookiesEnabled: true,
      parseAllCookiesFromLogin: true,
      tolerantRequests: true,
      forceOldHttp10: false,
      renderJsWithBrowser: true,
      browserWaitMs: 1500,
      discoverSitemaps: true,
      usePythonTlsSpoofing: true,
      smartWaterfall: true,
    },
    mimeTypes: {
      assumeHtmlForUnknown: true,
      customMappings: 'php=text/html\nasp=text/html\naspx=text/html\njsp=text/html',
    },
    browserId: {
      preset: 'SmartClone / Mozilla 5.0 (Windows NT 10.0; Win64; x64)',
      userAgent:
        DEFAULT_USER_AGENTS['SmartClone / Mozilla 5.0 (Windows NT 10.0; Win64; x64)'],
      acceptLanguage: 'en-US,en;q=0.9',
      defaultReferer: '',
    },
    logIndexCache: {
      saveLogFile: true,
      makeIndex: true,
      useCacheForUpdates: true,
      cacheDirectoryName: 'hts-cache',
    },
    expertsOnly: {
      travelMode: 'stay_on_site',
      debugHeaders: false,
      extraHeaders: '',
    },
    ai: {
      enabled: false,
      provider: 'groq',
      apiKey: '',
      model: 'llama-3.3-70b-versatile',
      extractMarkdownAndLinks: false,
      rescueOnlyMode: true,
    },
  };
}

export interface SmartCloneAPI {
  getDefaultBasePath: () => Promise<string>;
  readDirectoryTree: (rootPath: string, depth?: number) => Promise<FileTreeNode[]>;
  listProjects: (basePath: string) => Promise<string[]>;
  loadProjectConfig: (basePath: string, name: string) => Promise<ProjectConfig | null>;
  saveProjectConfig: (config: ProjectConfig) => Promise<void>;
  pickDirectory: (defaultPath?: string) => Promise<string | null>;
  pickUrlListFile: () => Promise<{ filePath: string; urls: string[] } | null>;
  openInExplorer: (targetPath: string) => Promise<void>;
  openMirroredSite: (projectDir: string) => Promise<boolean>;
  loginWithBrowser: (url: string) => Promise<Record<string, string>>;
  testAiConnection: (ai: AiOptions) => Promise<{ ok: boolean; message: string }>;
  fetchAiModels: (provider: AiProvider, apiKey: string) => Promise<{ models: string[]; live: boolean }>;
  planAiClone: (ai: AiOptions, prompt: string, existingUrls: string[]) => Promise<AiClonePlan>;
  startMirror: (config: ProjectConfig) => Promise<CrawlProgress>;
  pauseMirror: () => Promise<void>;
  resumeMirror: () => Promise<void>;
  stopMirror: () => Promise<void>;
  checkForUpdates: () => Promise<{ status: string; message: string }>;
  exitApp: () => Promise<void>;
  onMirrorProgress: (cb: (progress: CrawlProgress) => void) => () => void;
  onMirrorLog: (cb: (entry: CrawlLogEntry) => void) => () => void;
}

declare global {
  interface Window {
    smartclone?: SmartCloneAPI;
  }
}
