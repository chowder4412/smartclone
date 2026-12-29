import { contextBridge, ipcRenderer } from 'electron';
import {
  AiClonePlan,
  AiOptions,
  AiProvider,
  CrawlLogEntry,
  CrawlProgress,
  FileTreeNode,
  ProjectConfig,
} from './cloner/types';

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

const api: SmartCloneAPI = {
  getDefaultBasePath: () => ipcRenderer.invoke('app:getDefaultBasePath'),
  readDirectoryTree: (rootPath, depth = 2) =>
    ipcRenderer.invoke('fs:readDirectoryTree', rootPath, depth),
  listProjects: (basePath) => ipcRenderer.invoke('project:list', basePath),
  loadProjectConfig: (basePath, name) =>
    ipcRenderer.invoke('project:load', basePath, name),
  saveProjectConfig: (config) => ipcRenderer.invoke('project:save', config),
  pickDirectory: (defaultPath) => ipcRenderer.invoke('dialog:pickDirectory', defaultPath),
  pickUrlListFile: () => ipcRenderer.invoke('dialog:pickUrlListFile'),
  openInExplorer: (targetPath) => ipcRenderer.invoke('shell:openInExplorer', targetPath),
  openMirroredSite: (projectDir) => ipcRenderer.invoke('shell:openMirroredSite', projectDir),
  loginWithBrowser: (url) => ipcRenderer.invoke('auth:loginWithBrowser', url),
  testAiConnection: (ai) => ipcRenderer.invoke('ai:testConnection', ai),
  fetchAiModels: (provider, apiKey) => ipcRenderer.invoke('ai:fetchModels', provider, apiKey),
  planAiClone: (ai, prompt, existingUrls) =>
    ipcRenderer.invoke('ai:planClone', ai, prompt, existingUrls),
  startMirror: (config) => ipcRenderer.invoke('mirror:start', config),
  pauseMirror: () => ipcRenderer.invoke('mirror:pause'),
  resumeMirror: () => ipcRenderer.invoke('mirror:resume'),
  stopMirror: () => ipcRenderer.invoke('mirror:stop'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  exitApp: () => ipcRenderer.invoke('app:exit'),
  onMirrorProgress: (cb) => {
    const listener = (_: unknown, progress: CrawlProgress) => cb(progress);
    ipcRenderer.on('mirror:progress', listener);
    return () => ipcRenderer.removeListener('mirror:progress', listener);
  },
  onMirrorLog: (cb) => {
    const listener = (_: unknown, entry: CrawlLogEntry) => cb(entry);
    ipcRenderer.on('mirror:log', listener);
    return () => ipcRenderer.removeListener('mirror:log', listener);
  },
};

contextBridge.exposeInMainWorld('smartclone', api);
