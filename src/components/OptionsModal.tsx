import React, { useEffect, useState } from 'react';
import { AiProvider, DEFAULT_USER_AGENTS, MirrorOptions } from '../types';

type OptionsTab =
  | 'MIME types'
  | 'Browser ID'
  | 'Log, Index, Cache'
  | 'Experts Only'
  | 'AI / LLM'
  | 'Proxy'
  | 'Scan Rules'
  | 'Limits'
  | 'Flow Control'
  | 'Links'
  | 'Build'
  | 'Spider';

const TOP_TABS: OptionsTab[] = [
  'MIME types',
  'Browser ID',
  'Log, Index, Cache',
  'Experts Only',
  'AI / LLM',
];

const DEFAULT_MODELS_BY_PROVIDER: Record<AiProvider, string> = {
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'openai/gpt-4o-mini',
  grok: 'grok-2-latest',
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  claude: 'claude-3-5-sonnet-latest',
};

const BOTTOM_TABS: OptionsTab[] = [
  'Proxy',
  'Scan Rules',
  'Limits',
  'Flow Control',
  'Links',
  'Build',
  'Spider',
];

interface OptionsModalProps {
  isOpen: boolean;
  options: MirrorOptions;
  onSave: (updated: MirrorOptions) => void;
  onClose: () => void;
}

export const OptionsModal: React.FC<OptionsModalProps> = ({
  isOpen,
  options,
  onSave,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<OptionsTab>('Proxy');
  const [draft, setDraft] = useState<MirrorOptions>(options);
  const [showHelp, setShowHelp] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState('');
  const [availableModels, setAvailableModels] = useState<string[]>([
    DEFAULT_MODELS_BY_PROVIDER[options.ai?.provider || 'groq'],
  ]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [aiPromptModalOpen, setAiPromptModalOpen] = useState(false);
  const [promptedForKey, setPromptedForKey] = useState('');

  const loadModelsForProvider = async (provider: AiProvider, apiKey: string) => {
    if (!window.smartclone) return;
    setLoadingModels(true);
    try {
      const res = await window.smartclone.fetchAiModels(provider, apiKey);
      if (res.models.length > 0) {
        setAvailableModels(res.models);
        setDraft((prev) => ({
          ...prev,
          ai: {
            ...prev.ai,
            model: res.models.includes(prev.ai.model) ? prev.ai.model : res.models[0],
          },
        }));
      }
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const cloned = JSON.parse(JSON.stringify(options)) as MirrorOptions;
      setDraft(cloned);
      setShowHelp(false);
      setAiStatusMsg('');
      setAiPromptModalOpen(false);
      setPromptedForKey(cloned.ai.apiKey.trim());
      loadModelsForProvider(cloned.ai.provider, cloned.ai.apiKey);
    }
  }, [isOpen, options]);

  if (!isOpen) return null;

  const renderTabContent = () => {
    switch (activeTab) {
      case 'Proxy':
        return (
          <div>
            <div className="form-row" style={{ marginBottom: 10 }}>
              <label className="form-label">Proxy Type:</label>
              <select
                className="select"
                value={draft.proxy.protocol || 'http'}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    proxy: {
                      ...draft.proxy,
                      protocol: e.target.value as 'http' | 'socks5',
                    },
                  })
                }
              >
                <option value="http">HTTP / HTTPS</option>
                <option value="socks5">SOCKS5</option>
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <label style={{ width: 65 }}>Proxy:</label>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="proxy.example.com"
                value={draft.proxy.host}
                onChange={(e) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, host: e.target.value } })
                }
              />
              <span>:</span>
              <input
                className="input"
                style={{ width: 76 }}
                placeholder="8080"
                value={draft.proxy.port}
                onChange={(e) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, port: e.target.value } })
                }
              />
            </div>

            <div className="form-row">
              <label className="form-label">Username:</label>
              <input
                className="input"
                placeholder="(optional)"
                value={draft.proxy.username}
                onChange={(e) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, username: e.target.value } })
                }
              />
            </div>

            <div className="form-row">
              <label className="form-label">Password:</label>
              <input
                type={draft.proxy.hidePassword ? 'password' : 'text'}
                className="input"
                placeholder="(optional)"
                value={draft.proxy.password}
                onChange={(e) =>
                  setDraft({ ...draft, proxy: { ...draft.proxy, password: e.target.value } })
                }
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.proxy.useForFtp}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proxy: { ...draft.proxy, useForFtp: e.target.checked },
                    })
                  }
                />
                Use proxy for ftp transfers
              </label>

              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.proxy.hidePassword}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proxy: { ...draft.proxy, hidePassword: e.target.checked },
                    })
                  }
                />
                Hide password
              </label>
            </div>
          </div>
        );

      case 'Scan Rules':
        return (
          <div>
            <div style={{ marginBottom: 6, color: 'var(--text-secondary)', fontSize: 12 }}>
              Include (+) or exclude (-) wildcard filters (space or newline separated):
            </div>
            <textarea
              className="textarea"
              rows={6}
              value={draft.scanRules.rulesText}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  scanRules: { ...draft.scanRules, rulesText: e.target.value },
                })
              }
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.scanRules.stayOnSameDomain}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scanRules: { ...draft.scanRules, stayOnSameDomain: e.target.checked },
                    })
                  }
                />
                Stay on same domain
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.scanRules.stayOnSameDirectory}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scanRules: { ...draft.scanRules, stayOnSameDirectory: e.target.checked },
                    })
                  }
                />
                Stay on same directory
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.scanRules.canGoDown}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scanRules: { ...draft.scanRules, canGoDown: e.target.checked },
                    })
                  }
                />
                Can go down subdirectories
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.scanRules.canGoUp}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      scanRules: { ...draft.scanRules, canGoUp: e.target.checked },
                    })
                  }
                />
                Can go up parent directories
              </label>
            </div>
          </div>
        );

      case 'Limits':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Max mirroring depth:</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxDepth}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxDepth: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Max external depth:</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxExternalDepth}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxExternalDepth: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Max total size (MB):</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxBytesTotalMB}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxBytesTotalMB: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Max files (0 = unlimited):</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxFiles}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxFiles: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Max time (seconds):</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxTimeSeconds}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxTimeSeconds: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Max transfer rate (KB/s):</label>
              <input
                type="number"
                min={0}
                className="input"
                value={draft.limits.maxRateKBps}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    limits: { ...draft.limits, maxRateKBps: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
          </div>
        );

      case 'Flow Control':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Number of connections:</label>
              <input
                type="number"
                min={1}
                max={16}
                className="input"
                value={draft.flowControl.connections}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    flowControl: {
                      ...draft.flowControl,
                      connections: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                    },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Timeout (seconds):</label>
              <input
                type="number"
                min={5}
                className="input"
                value={draft.flowControl.timeoutSeconds}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    flowControl: {
                      ...draft.flowControl,
                      timeoutSeconds: Number(e.target.value) || 30,
                    },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Retries on error:</label>
              <input
                type="number"
                min={0}
                max={10}
                className="input"
                value={draft.flowControl.retries}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    flowControl: { ...draft.flowControl, retries: Number(e.target.value) || 0 },
                  })
                }
              />
            </div>
            <label className="checkbox-label" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={draft.flowControl.removeTimeoutHost}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    flowControl: { ...draft.flowControl, removeTimeoutHost: e.target.checked },
                  })
                }
              />
              Cancel remaining requests to host after persistent timeout
            </label>
          </div>
        );

      case 'Links':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.links.getExternalImagesAndAssets}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    links: { ...draft.links, getExternalImagesAndAssets: e.target.checked },
                  })
                }
              />
              Get non-HTML files related to a link (external images, CSS, scripts)
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.links.attemptDetectAllLinks}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    links: { ...draft.links, attemptDetectAllLinks: e.target.checked },
                  })
                }
              />
              Attempt to detect all links (srcset, inline styles, iframes)
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.links.parseJavaScriptLinks}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    links: { ...draft.links, parseJavaScriptLinks: e.target.checked },
                  })
                }
              />
              Parse URLs inside inline JavaScript blocks
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.links.rewriteLinksForOffline}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    links: { ...draft.links, rewriteLinksForOffline: e.target.checked },
                  })
                }
              />
              Rewrite links to relative local paths for offline browsing
            </label>
          </div>
        );

      case 'Build':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Local structure type:</label>
              <select
                className="select"
                value={draft.build.structure}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    build: {
                      ...draft.build,
                      structure: e.target.value as MirrorOptions['build']['structure'],
                    },
                  })
                }
              >
                <option value="domain_folders">Site-structure (domain/path)</option>
                <option value="html_web_other_images">HTML in web/, images/other in images/</option>
                <option value="original">Original path without domain folder</option>
                <option value="flat">All files in single flat folder</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.build.generateTopIndex}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      build: { ...draft.build, generateTopIndex: e.target.checked },
                    })
                  }
                />
                Generate top-level project index.html
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.build.dos83Names}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      build: { ...draft.build, dos83Names: e.target.checked },
                    })
                  }
                />
                Use short DOS 8.3 filenames
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.build.noErrorPages}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      build: { ...draft.build, noErrorPages: e.target.checked },
                    })
                  }
                />
                Do not save HTTP error pages
              </label>
            </div>
          </div>
        );

      case 'Spider':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Spider / robots.txt:</label>
              <select
                className="select"
                value={draft.spider.robotsMode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    spider: {
                      ...draft.spider,
                      robotsMode: e.target.value as MirrorOptions['spider']['robotsMode'],
                    },
                  })
                }
              >
                <option value="follow">Follow robots.txt rules</option>
                <option value="ignore">Ignore robots.txt rules</option>
                <option value="always_follow">Strict robots.txt enforcement</option>
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.cookiesEnabled}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, cookiesEnabled: e.target.checked },
                    })
                  }
                />
                Accept and send cookies (including browser login cookies)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.tolerantRequests}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, tolerantRequests: e.target.checked },
                    })
                  }
                />
                Tolerant requests (ignore minor SSL/header quirks)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.smartWaterfall}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, smartWaterfall: e.target.checked },
                    })
                  }
                />
                Smart auto-escalation waterfall (Fast HTTP → TLS Spoofing → Headless Browser)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.discoverSitemaps}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, discoverSitemaps: e.target.checked },
                    })
                  }
                />
                Auto-discover pages from sitemap.xml
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.usePythonTlsSpoofing}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, usePythonTlsSpoofing: e.target.checked },
                    })
                  }
                />
                Use Python curl_cffi TLS fingerprint spoofing (anti-bot bypass)
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.spider.renderJsWithBrowser}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      spider: { ...draft.spider, renderJsWithBrowser: e.target.checked },
                    })
                  }
                />
                Render JavaScript pages with headless browser (for React/Vue/SPA sites)
              </label>
              {draft.spider.renderJsWithBrowser && (
                <div className="form-row" style={{ marginTop: 4, marginBottom: 0 }}>
                  <label className="form-label">JS settle wait (ms):</label>
                  <input
                    type="number"
                    min={0}
                    max={15000}
                    step={250}
                    className="input"
                    value={draft.spider.browserWaitMs}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        spider: {
                          ...draft.spider,
                          browserWaitMs: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                  />
                </div>
              )}
            </div>
          </div>
        );

      case 'MIME types':
        return (
          <div>
            <label className="checkbox-label" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={draft.mimeTypes.assumeHtmlForUnknown}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    mimeTypes: { ...draft.mimeTypes, assumeHtmlForUnknown: e.target.checked },
                  })
                }
              />
              Assume text/html for extensionless pages when MIME type is unknown
            </label>
            <div style={{ marginBottom: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
              File type associations (extension=mime/type):
            </div>
            <textarea
              className="textarea"
              rows={7}
              value={draft.mimeTypes.customMappings}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  mimeTypes: { ...draft.mimeTypes, customMappings: e.target.value },
                })
              }
            />
          </div>
        );

      case 'Browser ID':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Browser identity:</label>
              <select
                className="select"
                value={draft.browserId.preset}
                onChange={(e) => {
                  const preset = e.target.value;
                  setDraft({
                    ...draft,
                    browserId: {
                      ...draft.browserId,
                      preset,
                      userAgent: DEFAULT_USER_AGENTS[preset] || draft.browserId.userAgent,
                    },
                  });
                }}
              >
                {Object.keys(DEFAULT_USER_AGENTS).map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <label className="form-label">User-Agent string:</label>
              <input
                className="input"
                value={draft.browserId.userAgent}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    browserId: { ...draft.browserId, userAgent: e.target.value },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Accept-Language:</label>
              <input
                className="input"
                value={draft.browserId.acceptLanguage}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    browserId: { ...draft.browserId, acceptLanguage: e.target.value },
                  })
                }
              />
            </div>
            <div className="form-row">
              <label className="form-label">Default Referer:</label>
              <input
                className="input"
                placeholder="(optional)"
                value={draft.browserId.defaultReferer}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    browserId: { ...draft.browserId, defaultReferer: e.target.value },
                  })
                }
              />
            </div>
          </div>
        );

      case 'Log, Index, Cache':
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.logIndexCache.saveLogFile}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    logIndexCache: { ...draft.logIndexCache, saveLogFile: e.target.checked },
                  })
                }
              />
              Store log file (hts-log.txt) in project folder
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.logIndexCache.makeIndex}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    logIndexCache: { ...draft.logIndexCache, makeIndex: e.target.checked },
                  })
                }
              />
              Make an index for the mirrored site
            </label>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={draft.logIndexCache.useCacheForUpdates}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    logIndexCache: {
                      ...draft.logIndexCache,
                      useCacheForUpdates: e.target.checked,
                    },
                  })
                }
              />
              Use cache for updates and resuming partial downloads
            </label>
            <div className="form-row" style={{ marginTop: 6 }}>
              <label className="form-label">Cache directory name:</label>
              <input
                className="input"
                value={draft.logIndexCache.cacheDirectoryName}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    logIndexCache: {
                      ...draft.logIndexCache,
                      cacheDirectoryName: e.target.value || 'hts-cache',
                    },
                  })
                }
              />
            </div>
          </div>
        );

      case 'Experts Only':
        return (
          <div>
            <div className="form-row">
              <label className="form-label">Travel mode:</label>
              <select
                className="select"
                value={draft.expertsOnly.travelMode}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    expertsOnly: {
                      ...draft.expertsOnly,
                      travelMode: e.target.value as MirrorOptions['expertsOnly']['travelMode'],
                    },
                  })
                }
              >
                <option value="stay_on_site">Can go down & stay on site</option>
                <option value="same_address">Stay on exact starting address</option>
                <option value="everywhere">Go everywhere on the web (use limits!)</option>
              </select>
            </div>
            <label className="checkbox-label" style={{ margin: '10px 0' }}>
              <input
                type="checkbox"
                checked={draft.expertsOnly.debugHeaders}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    expertsOnly: { ...draft.expertsOnly, debugHeaders: e.target.checked },
                  })
                }
              />
              Log detailed HTTP request/response headers
            </label>
            <div style={{ marginBottom: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
              Additional HTTP headers (Header-Name: Value):
            </div>
            <textarea
              className="textarea"
              rows={5}
              placeholder="X-Custom-Header: value"
              value={draft.expertsOnly.extraHeaders}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  expertsOnly: { ...draft.expertsOnly, extraHeaders: e.target.value },
                })
              }
            />
          </div>
        );

      case 'AI / LLM': {
        return (
          <div>
            <label className="checkbox-label" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={draft.ai.enabled}
                onChange={(e) =>
                  setDraft({ ...draft, ai: { ...draft.ai, enabled: e.target.checked } })
                }
              />
              Enable optional AI-assisted link discovery &amp; &quot;Tell AI what to clone&quot;
            </label>

            <div className="form-row">
              <label className="form-label">AI Provider:</label>
              <select
                className="select"
                value={draft.ai.provider}
                onChange={(e) => {
                  const provider = e.target.value as AiProvider;
                  setAiStatusMsg('');
                  setDraft({
                    ...draft,
                    ai: {
                      ...draft.ai,
                      provider,
                      model: DEFAULT_MODELS_BY_PROVIDER[provider],
                    },
                  });
                  loadModelsForProvider(provider, draft.ai.apiKey);
                }}
              >
                <option value="groq">Groq (Fast Inference)</option>
                <option value="openrouter">OpenRouter (Multi-Model)</option>
                <option value="grok">Grok (xAI)</option>
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI / ChatGPT</option>
                <option value="claude">Anthropic Claude</option>
              </select>
            </div>

            <div className="form-row">
              <label className="form-label">API Key:</label>
              <input
                type="password"
                className="input"
                placeholder={`Enter ${draft.ai.provider.toUpperCase()} API key`}
                value={draft.ai.apiKey}
                onChange={(e) =>
                  setDraft({ ...draft, ai: { ...draft.ai, apiKey: e.target.value } })
                }
                onBlur={() => {
                  const trimmedKey = draft.ai.apiKey.trim();
                  loadModelsForProvider(draft.ai.provider, trimmedKey);
                  if (trimmedKey && !draft.ai.enabled && trimmedKey !== promptedForKey) {
                    setPromptedForKey(trimmedKey);
                    setAiPromptModalOpen(true);
                  }
                }}
              />
            </div>

            <div className="form-row">
              <label className="form-label">Model:</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  className="select"
                  style={{ flex: 1 }}
                  value={
                    availableModels.includes(draft.ai.model)
                      ? draft.ai.model
                      : availableModels[0] || draft.ai.model
                  }
                  onChange={(e) =>
                    setDraft({ ...draft, ai: { ...draft.ai, model: e.target.value } })
                  }
                >
                  {!availableModels.includes(draft.ai.model) && draft.ai.model && (
                    <option value={draft.ai.model}>{draft.ai.model}</option>
                  )}
                  {availableModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn"
                  disabled={loadingModels}
                  onClick={() => loadModelsForProvider(draft.ai.provider, draft.ai.apiKey)}
                >
                  {loadingModels ? 'Loading...' : 'Load Models'}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={draft.ai.rescueOnlyMode}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      ai: { ...draft.ai, rescueOnlyMode: e.target.checked },
                    })
                  }
                />
                Background Rescue Mode (only run AI when a page looks stuck or has hidden JS routes)
              </label>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={draft.ai.extractMarkdownAndLinks}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        ai: { ...draft.ai, extractMarkdownAndLinks: e.target.checked },
                      })
                    }
                  />
                  Save clean Markdown summary (.ai.md) per page
                </label>

                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    if (!window.smartclone) return;
                    setAiStatusMsg('Testing connection...');
                    const res = await window.smartclone.testAiConnection(draft.ai);
                    setAiStatusMsg(res.ok ? `✓ ${res.message}` : `✕ ${res.message}`);
                    if (res.ok && !draft.ai.enabled && draft.ai.apiKey.trim() !== promptedForKey) {
                      setPromptedForKey(draft.ai.apiKey.trim());
                      setAiPromptModalOpen(true);
                    }
                  }}
                >
                  Test Connection
                </button>
              </div>
            </div>

            {aiStatusMsg && (
              <div style={{ marginTop: 8, fontSize: 12, color: aiStatusMsg.startsWith('✓') ? 'var(--success)' : 'var(--text-secondary)' }}>
                {aiStatusMsg}
              </div>
            )}
          </div>
        );
      }
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-titlebar">
          <span>SmartClone — Preferences and mirror options</span>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15 }}
          >
            ✕
          </button>
        </div>

        <div className="modal-tabs">
          <div className="modal-tab-row">
            {TOP_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className={`modal-tab ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="modal-tab-row">
            {BOTTOM_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                className={`modal-tab ${activeTab === tab ? 'active' : ''}`}
                onClick={() => setActiveTab(tab)}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-tab-content">
          {renderTabContent()}
          {showHelp && (
            <div
              style={{
                marginTop: 14,
                padding: '10px 12px',
                background: 'var(--accent-soft)',
                border: '1px solid #bfdbfe',
                borderRadius: 5,
                fontSize: 12,
                color: '#1e3a8a',
              }}
            >
              <strong>{activeTab} Help:</strong> Configure these settings before starting the
              mirror. Changes apply to the current project and are saved in <code>.smartclone.json</code>.
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            OK
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn" onClick={() => setShowHelp((prev) => !prev)}>
            Help
          </button>
        </div>
      </div>

      {aiPromptModalOpen && (
        <div className="modal-backdrop" style={{ zIndex: 120 }}>
          <div className="modal-window" style={{ width: 430 }}>
            <div className="modal-titlebar">
              <span>Enable AI Assistance?</span>
              <button
                type="button"
                onClick={() => setAiPromptModalOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: 18, lineHeight: 1.55 }}>
              <p style={{ margin: '0 0 10px' }}>
                You configured an API key for{' '}
                <strong>{draft.ai.provider.toUpperCase()}</strong>. Would you like to enable{' '}
                <strong>AI-assisted link discovery</strong> and{' '}
                <strong>&quot;Tell AI what to clone&quot;</strong>?
              </p>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                If you choose &quot;Not now&quot;, the checkbox will remain unchecked until you
                enable it.
              </p>
              <div className="modal-footer" style={{ padding: '14px 0 0' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setDraft((prev) => ({
                      ...prev,
                      ai: { ...prev.ai, enabled: true },
                    }));
                    setAiPromptModalOpen(false);
                  }}
                >
                  Enable AI
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setAiPromptModalOpen(false)}
                >
                  Not now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
