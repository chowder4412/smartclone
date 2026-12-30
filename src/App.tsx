import { useCallback, useEffect, useState } from 'react';
import {
  ExternalLink,
  FolderOpen,
  Globe,
  Pause,
  Play,
  Plus,
  Settings,
  Sparkles,
  Square,
} from 'lucide-react';
import smartcloneLogo from './assets/smartclone-logo.png';
import smartcloneIcon from './assets/smartclone-icon.png';
import { AddUrlModal } from './components/AddUrlModal';
import { MenuBar } from './components/MenuBar';
import { OptionsModal } from './components/OptionsModal';
import { SidebarTree } from './components/SidebarTree';
import {
  AiClonePlan,
  createDefaultMirrorOptions,
  CrawlLogEntry,
  CrawlProgress,
  FileTreeNode,
  MirrorAction,
  ProjectConfig,
} from './types';

type WizardStep = 'welcome' | 'project' | 'urls' | 'progress' | 'complete';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function App() {
  const [step, setStep] = useState<WizardStep>('welcome');
  const [showSidebar, setShowSidebar] = useState(true);
  const [showLogPanel, setShowLogPanel] = useState(false);

  const [basePath, setBasePath] = useState('C:\\My Web Sites');
  const [projectName, setProjectName] = useState('');
  const [projectCategory, setProjectCategory] = useState('');
  const [existingProjects, setExistingProjects] = useState<string[]>([]);
  const [action, setAction] = useState<MirrorAction>('download');
  const [urlsText, setUrlsText] = useState('');
  const [urlListFile, setUrlListFile] = useState('');
  const [cookies, setCookies] = useState<Record<string, string>>({});
  const [options, setOptions] = useState(createDefaultMirrorOptions);

  const [treeNodes, setTreeNodes] = useState<FileTreeNode[]>([]);
  const [selectedTreePath, setSelectedTreePath] = useState('');

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [addUrlOpen, setAddUrlOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiPlanning, setAiPlanning] = useState(false);
  const [lastAiPlan, setLastAiPlan] = useState<AiClonePlan | null>(null);
  const [statusMessage, setStatusMessage] = useState('Ready');

  const [progress, setProgress] = useState<CrawlProgress>({
    status: 'idle',
    bytesSaved: 0,
    linksScanned: 0,
    filesWritten: 0,
    filesFailed: 0,
    queueLength: 0,
    activeConnections: [],
    elapsedSeconds: 0,
    currentUrl: '',
  });
  const [logs, setLogs] = useState<CrawlLogEntry[]>([]);

  const refreshTree = useCallback(async (targetBasePath?: string) => {
    const bp = targetBasePath ?? basePath;
    if (!window.smartclone || !bp) return;
    const [nodes, projs] = await Promise.all([
      window.smartclone.readDirectoryTree(bp, 2),
      window.smartclone.listProjects(bp),
    ]);
    setTreeNodes(nodes);
    setExistingProjects(projs);
  }, [basePath]);

  useEffect(() => {
    (async () => {
      if (!window.smartclone) return;
      const defaultPath = await window.smartclone.getDefaultBasePath();
      setBasePath(defaultPath);
      await refreshTree(defaultPath);
    })();
  }, []);

  useEffect(() => {
    if (!window.smartclone) return;
    const unsubProgress = window.smartclone.onMirrorProgress((p) => {
      setProgress(p);
      if (p.status === 'running') {
        setStatusMessage(`Mirroring... ${p.filesWritten} files (${formatBytes(p.bytesSaved)})`);
      } else if (p.status === 'paused') {
        setStatusMessage('Paused');
      } else if (p.status === 'completed' || p.status === 'stopped') {
        setStatusMessage(`Finished (${p.filesWritten} files saved)`);
      }
    });
    const unsubLog = window.smartclone.onMirrorLog((entry) => {
      setLogs((prev) => [...prev.slice(-250), entry]);
    });
    return () => {
      unsubProgress();
      unsubLog();
    };
  }, []);

  const buildCurrentConfig = (): ProjectConfig => ({
    name: projectName.trim() || 'untitled-site',
    category: projectCategory.trim(),
    basePath,
    action,
    urls: urlsText
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean),
    urlListFile,
    cookies,
    options,
  });

  const handleLoadProject = async (name: string) => {
    setProjectName(name);
    if (!window.smartclone || !name.trim()) return;
    if (existingProjects.includes(name.trim())) {
      const cfg = await window.smartclone.loadProjectConfig(basePath, name.trim());
      if (cfg) {
        setProjectCategory(cfg.category || '');
        setAction(cfg.action || 'update');
        setUrlsText((cfg.urls || []).join('\n'));
        setUrlListFile(cfg.urlListFile || '');
        setCookies(cfg.cookies || {});
        setOptions(cfg.options || createDefaultMirrorOptions());
        setStatusMessage(`Loaded project "${name}"`);
      }
    }
  };

  const handleSaveProject = async () => {
    if (!window.smartclone || !projectName.trim()) return;
    await window.smartclone.saveProjectConfig(buildCurrentConfig());
    await refreshTree();
    setStatusMessage(`Saved project "${projectName.trim()}"`);
  };

  const handlePickBasePath = async () => {
    if (!window.smartclone) return;
    const picked = await window.smartclone.pickDirectory(basePath);
    if (picked) {
      setBasePath(picked);
      await refreshTree(picked);
    }
  };

  const handlePickUrlListFile = async () => {
    if (!window.smartclone) return;
    const res = await window.smartclone.pickUrlListFile();
    if (res) {
      setUrlListFile(res.filePath);
      if (res.urls.length > 0) {
        setUrlsText((prev) => {
          const existing = prev.trim();
          const joined = res.urls.join('\n');
          return existing ? `${existing}\n${joined}` : joined;
        });
      }
    }
  };

  const handleBrowserLogin = async () => {
    if (!window.smartclone) return;
    const firstUrl =
      urlsText
        .split(/\r?\n/)
        .map((u) => u.trim())
        .find(Boolean) || 'https://example.com';
    setStatusMessage('Waiting for browser login...');
    const captured = await window.smartclone.loginWithBrowser(firstUrl);
    const count = Object.keys(captured).length;
    setCookies((prev) => ({ ...prev, ...captured }));
    setStatusMessage(
      count > 0 ? `Captured ${count} cookie(s) from browser` : 'Browser login closed'
    );
  };

  const handleAiPlan = async () => {
    if (!window.smartclone || !aiPrompt.trim()) return;
    setAiPlanning(true);
    setStatusMessage('Asking AI to configure clone...');
    try {
      const existingUrls = urlsText
        .split(/\r?\n/)
        .map((u) => u.trim())
        .filter(Boolean);
      const plan = await window.smartclone.planAiClone(options.ai, aiPrompt.trim(), existingUrls);
      if (plan.action) setAction(plan.action);
      if (plan.urls && plan.urls.length > 0) setUrlsText(plan.urls.join('\n'));
      setOptions((prev) => ({
        ...prev,
        scanRules: {
          ...prev.scanRules,
          rulesText: plan.rulesText ?? prev.scanRules.rulesText,
        },
        limits: {
          ...prev.limits,
          maxDepth: plan.maxDepth ?? prev.limits.maxDepth,
        },
        spider: {
          ...prev.spider,
          renderJsWithBrowser: plan.renderJsWithBrowser ?? prev.spider.renderJsWithBrowser,
          usePythonTlsSpoofing: plan.usePythonTlsSpoofing ?? prev.spider.usePythonTlsSpoofing,
        },
      }));
      setLastAiPlan(plan);
      setStatusMessage(`AI applied: ${plan.explanation}`);
    } catch (err) {
      setStatusMessage(`AI plan failed: ${(err as Error).message}`);
    } finally {
      setAiPlanning(false);
    }
  };

  const handleStartMirror = async () => {
    const cfg = buildCurrentConfig();
    if (cfg.urls.length === 0) {
      setStatusMessage('Please enter at least one URL to mirror.');
      return;
    }
    setLogs([]);
    setProgress({
      status: 'running',
      bytesSaved: 0,
      linksScanned: 0,
      filesWritten: 0,
      filesFailed: 0,
      queueLength: cfg.urls.length,
      activeConnections: [],
      elapsedSeconds: 0,
      currentUrl: cfg.urls[0],
    });
    setStep('progress');

    if (window.smartclone) {
      const finalProgress = await window.smartclone.startMirror(cfg);
      setProgress(finalProgress);
      await refreshTree();
      setStep('complete');
    }
  };

  const handleNewProject = () => {
    setProjectName('');
    setProjectCategory('');
    setUrlsText('');
    setUrlListFile('');
    setCookies({});
    setOptions(createDefaultMirrorOptions());
    setStep('project');
  };

  const handleNext = async () => {
    if (step === 'welcome') {
      setStep('project');
    } else if (step === 'project') {
      if (!projectName.trim()) {
        setStatusMessage('Please enter a Project name before continuing.');
        return;
      }
      await handleSaveProject();
      setStep('urls');
    } else if (step === 'urls') {
      await handleStartMirror();
    } else if (step === 'complete') {
      setStep('welcome');
    }
  };

  const handleBack = () => {
    if (step === 'project') setStep('welcome');
    else if (step === 'urls') setStep('project');
    else if (step === 'complete') setStep('urls');
  };

  const windowProjectTitle = projectName.trim() ? `[${projectName.trim()}]` : '[New project]';
  const pathSep = basePath.includes('/') && !basePath.includes('\\') ? '/' : '\\';
  const currentProjectDir = projectName.trim()
    ? `${basePath}${pathSep}${projectName.trim()}`
    : basePath;

  return (
    <div className="app-shell">
      <MenuBar
        canPauseOrStop={step === 'progress'}
        isPaused={progress.status === 'paused'}
        hasProject={Boolean(projectName.trim())}
        onNewProject={handleNewProject}
        onOpenBaseFolder={handlePickBasePath}
        onSaveProject={handleSaveProject}
        onOpenOptions={() => setOptionsOpen(true)}
        onPauseResume={() =>
          progress.status === 'paused'
            ? window.smartclone?.resumeMirror()
            : window.smartclone?.pauseMirror()
        }
        onStopMirror={() => window.smartclone?.stopMirror()}
        onToggleLogPanel={() => setShowLogPanel((prev) => !prev)}
        onRefreshTree={() => refreshTree()}
        onToggleSidebar={() => setShowSidebar((prev) => !prev)}
        onCheckForUpdates={async () => {
          if (!window.smartclone) return;
          setStatusMessage('Checking for updates...');
          const res = await window.smartclone.checkForUpdates();
          setStatusMessage(res.message);
        }}
        onShowAbout={() => setAboutOpen(true)}
        onExit={() => window.smartclone?.exitApp()}
      />

      <div className="workspace">
        {showSidebar && (
          <SidebarTree
            basePath={basePath}
            nodes={treeNodes}
            selectedPath={selectedTreePath}
            onSelectNode={(node) => setSelectedTreePath(node.path)}
            onOpenNode={(node) => window.smartclone?.openInExplorer(node.path)}
            onRefresh={() => refreshTree()}
          />
        )}

        <main className="wizard-pane">
          <div className="wizard-body">
            {step === 'welcome' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
                <div style={{ maxWidth: 520 }}>
                  <h2 style={{ margin: '0 0 14px', fontSize: 18, fontWeight: 600 }}>
                    Welcome to SmartClone Website Copier!
                  </h2>
                  <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    Please click on the <strong>NEXT</strong> button to:
                  </p>
                  <ul style={{ margin: '0 0 24px', paddingLeft: 20, lineHeight: 1.9 }}>
                    <li>start a new project</li>
                    <li>or resume a partial download</li>
                  </ul>

                  {existingProjects.length > 0 && (
                    <div className="info-panel" style={{ minHeight: 120 }}>
                      <div className="info-panel-title">Existing projects in {basePath}:</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {existingProjects.slice(0, 12).map((proj) => (
                          <button
                            key={proj}
                            type="button"
                            className="btn"
                            onClick={async () => {
                              await handleLoadProject(proj);
                              setStep('urls');
                            }}
                          >
                            {proj}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <img
                  src={smartcloneLogo}
                  alt="Smartclone"
                  style={{ height: 56, width: 'auto', objectFit: 'contain', flexShrink: 0 }}
                />
              </div>
            )}

            {step === 'project' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div className="form-row">
                  <label className="form-label">Project name:</label>
                  <div>
                    <input
                      className="input"
                      list="existing-projects-list"
                      placeholder="e.g. my-docs-site"
                      value={projectName}
                      onChange={(e) => handleLoadProject(e.target.value)}
                      autoFocus
                    />
                    <datalist id="existing-projects-list">
                      {existingProjects.map((proj) => (
                        <option key={proj} value={proj} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="form-row">
                  <label className="form-label">Project category:</label>
                  <input
                    className="input"
                    placeholder="(optional, e.g. Documentation, Archive)"
                    value={projectCategory}
                    onChange={(e) => setProjectCategory(e.target.value)}
                  />
                </div>

                <div className="info-panel">
                  <div className="info-panel-title">Info</div>
                  <p style={{ margin: 0, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                    Type a new project name, or select an existing project to update/resume.
                  </p>
                  <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-muted)' }}>
                    Output folder: <code>{currentProjectDir}</code>
                  </p>
                </div>

                <div className="form-row" style={{ marginBottom: 0 }}>
                  <label className="form-label">Base path:</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      value={basePath}
                      onChange={(e) => setBasePath(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-icon"
                      onClick={handlePickBasePath}
                      title="Browse base path"
                    >
                      ...
                    </button>
                  </div>
                </div>
              </div>
            )}

            {step === 'urls' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>- Mirroring Mode -</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    Enter address(es) in URL box for project <strong>{windowProjectTitle}</strong>
                  </div>
                </div>

                <div className="form-row">
                  <label className="form-label">Action:</label>
                  <select
                    className="select"
                    value={action}
                    onChange={(e) => setAction(e.target.value as MirrorAction)}
                  >
                    <option value="download">Download web site(s)</option>
                    <option value="download_interactive">Download web site(s) + questions</option>
                    <option value="single_pages">Download specific page(s) + assets</option>
                    <option value="get_files">Get separated files</option>
                    <option value="update">Update existing download</option>
                    <option value="continue">Continue interrupted download</option>
                  </select>
                </div>

                {options.ai.enabled && Boolean(options.ai.apiKey.trim()) && (
                  <div style={{ marginBottom: 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                        padding: '8px 10px',
                        background: 'var(--accent-soft)',
                        border: '1px solid #bfdbfe',
                        borderRadius: lastAiPlan ? '6px 6px 0 0' : 6,
                      }}
                    >
                      <Sparkles size={15} color="#2563eb" style={{ flexShrink: 0 }} />
                      <input
                        className="input"
                        style={{ flex: 1 }}
                        placeholder="Tell AI what to clone (e.g. 'Clone only /docs, skip /blog, enable JS rendering')..."
                        value={aiPrompt}
                        onChange={(e) => setAiPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAiPlan();
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={aiPlanning || !aiPrompt.trim()}
                        onClick={handleAiPlan}
                      >
                        {aiPlanning ? 'Thinking...' : 'Apply with AI'}
                      </button>
                    </div>
                    {lastAiPlan && (
                      <div
                        style={{
                          padding: '7px 10px',
                          background: '#f8fafc',
                          border: '1px solid #bfdbfe',
                          borderTop: 'none',
                          borderRadius: '0 0 6px 6px',
                          fontSize: 12,
                          color: 'var(--text-secondary)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                        }}
                      >
                        <span>
                          <strong style={{ color: 'var(--text-primary)' }}>AI Plan:</strong>{' '}
                          {lastAiPlan.explanation} (Mode: <code>{action}</code>, Depth:{' '}
                          <code>{options.limits.maxDepth || '∞'}</code>, JS:{' '}
                          <code>{options.spider.renderJsWithBrowser ? 'On' : 'Off'}</code>, TLS:{' '}
                          <code>{options.spider.usePythonTlsSpoofing ? 'On' : 'Off'}</code>)
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ height: 24, fontSize: 11.5 }}
                          onClick={handleStartMirror}
                        >
                          Clone Now &gt;
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <label className="form-label">Web Addresses: (URL)</label>
                  <button type="button" className="btn" onClick={() => setAddUrlOpen(true)}>
                    <Plus size={14} /> Add URL...
                  </button>
                </div>

                <textarea
                  className="textarea"
                  style={{ flex: 1, minHeight: 160 }}
                  placeholder="https://example.com&#10;https://docs.example.com"
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.target.value)}
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                  <button type="button" className="btn" onClick={handleBrowserLogin}>
                    <Globe size={14} /> Log in with a browser...
                    {Object.keys(cookies).length > 0 && ` (${Object.keys(cookies).length})`}
                  </button>
                </div>

                <div className="form-row" style={{ marginTop: 10 }}>
                  <label className="form-label">URL list (.txt):</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      value={urlListFile}
                      onChange={(e) => setUrlListFile(e.target.value)}
                      placeholder="(optional .txt file with one URL per line)"
                    />
                    <button type="button" className="btn btn-icon" onClick={handlePickUrlListFile}>
                      ..
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: 4,
                  }}
                >
                  <span className="form-label">Preferences and mirror options:</span>
                  <button type="button" className="btn" onClick={() => setOptionsOpen(true)}>
                    <Settings size={14} /> Set options...
                  </button>
                </div>
              </div>
            )}

            {step === 'progress' && (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <h3 style={{ margin: '0 0 4px', fontSize: 16 }}>
                      Mirroring {projectName} ({progress.status})
                    </h3>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Elapsed: {progress.elapsedSeconds}s · Queue: {progress.queueLength} URLs
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn"
                      onClick={() =>
                        progress.status === 'paused'
                          ? window.smartclone?.resumeMirror()
                          : window.smartclone?.pauseMirror()
                      }
                    >
                      {progress.status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                      {progress.status === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => window.smartclone?.stopMirror()}
                    >
                      <Square size={13} /> Stop
                    </button>
                  </div>
                </div>

                <div className="stats-grid">
                  <div className="stat-card">
                    <div className="stat-label">Bytes saved</div>
                    <div className="stat-value">{formatBytes(progress.bytesSaved)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Files written</div>
                    <div className="stat-value">{progress.filesWritten}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Links scanned</div>
                    <div className="stat-value">{progress.linksScanned}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Errors</div>
                    <div className="stat-value">{progress.filesFailed}</div>
                  </div>
                </div>

                <div className="info-panel" style={{ flex: 1, minHeight: 130 }}>
                  <div className="info-panel-title">
                    Active Connections ({progress.activeConnections.length})
                  </div>
                  {progress.activeConnections.length === 0 ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {progress.currentUrl || 'Waiting for connections...'}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {progress.activeConnections.map((conn) => (
                        <div
                          key={conn.id}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '110px 1fr 80px',
                            gap: 10,
                            fontSize: 12,
                            padding: '4px 6px',
                            background: 'var(--bg-surface)',
                            borderRadius: 4,
                            border: '1px solid var(--border-color)',
                          }}
                        >
                          <span style={{ color: 'var(--accent)', fontWeight: 500 }}>
                            {conn.status}
                          </span>
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {conn.url}
                          </span>
                          <span style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                            {formatBytes(conn.bytesReceived)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {step === 'complete' && (
              <div>
                <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>
                  {progress.status === 'stopped' ? 'Mirror Stopped' : 'Mirroring Complete!'}
                </h2>
                <p style={{ color: 'var(--text-secondary)', marginBottom: 18 }}>
                  Project <strong>{projectName}</strong> saved to <code>{currentProjectDir}</code>.
                </p>

                <div className="stats-grid">
                  <div className="stat-card">
                    <div className="stat-label">Total Saved</div>
                    <div className="stat-value">{formatBytes(progress.bytesSaved)}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Files Written</div>
                    <div className="stat-value">{progress.filesWritten}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Links Scanned</div>
                    <div className="stat-value">{progress.linksScanned}</div>
                  </div>
                  <div className="stat-card">
                    <div className="stat-label">Elapsed</div>
                    <div className="stat-value">{progress.elapsedSeconds}s</div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => window.smartclone?.openMirroredSite(currentProjectDir)}
                  >
                    <ExternalLink size={14} /> Browse Mirrored Site
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => window.smartclone?.openInExplorer(currentProjectDir)}
                  >
                    <FolderOpen size={14} /> Open Output Folder
                  </button>
                </div>
              </div>
            )}

            {showLogPanel && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Live Mirror Log</div>
                <div className="log-box">
                  {logs.length === 0 ? (
                    <div style={{ color: '#94a3b8' }}>No log entries yet.</div>
                  ) : (
                    logs.map((entry, idx) => (
                      <div key={idx}>
                        [{entry.timestamp.slice(11, 19)}] [{entry.level.toUpperCase()}]{' '}
                        {entry.message} {entry.url ? `(${entry.url})` : ''}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <footer className="wizard-footer">
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {step === 'urls' && (
                <span>
                  Max depth: {options.limits.maxDepth || '∞'} · Connections:{' '}
                  {options.flowControl.connections} · JS Render:{' '}
                  {options.spider.renderJsWithBrowser ? 'On' : 'Off'}
                </span>
              )}
            </div>
            <div className="wizard-footer-right">
              <button
                type="button"
                className="btn"
                disabled={step === 'welcome' || step === 'progress'}
                onClick={handleBack}
              >
                &lt; Back
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={step === 'progress'}
                onClick={handleNext}
              >
                {step === 'complete' ? 'Finish' : 'Next >'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (step === 'welcome') window.smartclone?.exitApp();
                  else if (step === 'progress') window.smartclone?.stopMirror();
                  else setStep('welcome');
                }}
              >
                {step === 'welcome' ? 'Exit' : 'Cancel'}
              </button>
              <button type="button" className="btn" onClick={() => setAboutOpen(true)}>
                Help
              </button>
            </div>
          </footer>
        </main>
      </div>

      <footer className="statusbar">
        <span>{statusMessage}</span>
        <span>{windowProjectTitle}</span>
      </footer>

      <OptionsModal
        isOpen={optionsOpen}
        options={options}
        onSave={setOptions}
        onClose={() => setOptionsOpen(false)}
      />

      <AddUrlModal
        isOpen={addUrlOpen}
        onClose={() => setAddUrlOpen(false)}
        onAdd={(formattedUrl) =>
          setUrlsText((prev) => (prev.trim() ? `${prev.trim()}\n${formattedUrl}` : formattedUrl))
        }
      />

      {aboutOpen && (
        <div className="modal-backdrop">
          <div className="modal-window" style={{ width: 440 }}>
            <div className="modal-titlebar">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <img src={smartcloneIcon} alt="" style={{ width: 16, height: 16 }} />
                About SmartClone
              </span>
              <button
                type="button"
                onClick={() => setAboutOpen(false)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>
            <div style={{ padding: 18, lineHeight: 1.6 }}>
              <strong>SmartClone Website Copier v1.0.0</strong>
              <p style={{ margin: '8px 0', color: 'var(--text-secondary)' }}>
                An HTTrack-inspired desktop offline website browser and cloner built with Electron,
                React, TypeScript, and a concurrent Node.js + Playwright + Python link-rewriting engine.
              </p>
              <div
                style={{
                  marginTop: 10,
                  padding: '10px 12px',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <div style={{ fontWeight: 600, marginBottom: 4 }}>SmartClone CLI Quick Reference:</div>
                <div><code>smartclone --help</code> — Show all CLI options</div>
                <div><code>smartclone https://example.com --serve</code> — Clone &amp; preview locally</div>
                <div><code>smartclone https://example.com/home --single-pages</code> — Single page + assets</div>
              </div>
              <div className="modal-footer" style={{ padding: '10px 0 0' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setAboutOpen(false)}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
