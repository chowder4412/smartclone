// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { SmartCloneAPI } from './types';

function createMockSmartCloneApi(): SmartCloneAPI {
  return {
    getDefaultBasePath: vi.fn(async () => 'C:\\My Web Sites'),
    readDirectoryTree: vi.fn(async () => [
      {
        name: 'demo-proj',
        path: 'C:\\My Web Sites\\demo-proj',
        isDirectory: true,
        children: [],
      },
    ]),
    listProjects: vi.fn(async () => ['demo-proj']),
    loadProjectConfig: vi.fn(async () => null),
    saveProjectConfig: vi.fn(async () => {}),
    pickDirectory: vi.fn(async () => null),
    pickUrlListFile: vi.fn(async () => null),
    openInExplorer: vi.fn(async () => {}),
    openMirroredSite: vi.fn(async () => true),
    loginWithBrowser: vi.fn(async () => ({ session: 'abc' })),
    testAiConnection: vi.fn(async () => ({ ok: true, message: 'OK' })),
    fetchAiModels: vi.fn(async () => ({
      models: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
      live: true,
    })),
    planAiClone: vi.fn(async () => ({
      action: 'single_pages' as const,
      urls: ['https://example.com/home'],
      maxDepth: 1,
      renderJsWithBrowser: true,
      usePythonTlsSpoofing: true,
      explanation: 'Configured single page clone.',
    })),
    startMirror: vi.fn(async () => ({
      status: 'completed' as const,
      bytesSaved: 4096,
      linksScanned: 5,
      filesWritten: 3,
      filesFailed: 0,
      queueLength: 0,
      activeConnections: [],
      elapsedSeconds: 1,
      currentUrl: 'https://example.com/',
    })),
    pauseMirror: vi.fn(async () => {}),
    resumeMirror: vi.fn(async () => {}),
    stopMirror: vi.fn(async () => {}),
    checkForUpdates: vi.fn(async () => ({ status: 'up-to-date', message: 'SmartClone is up to date.' })),
    exitApp: vi.fn(async () => {}),
    onMirrorProgress: vi.fn(() => () => {}),
    onMirrorLog: vi.fn(() => () => {}),
  };
}

describe('SmartClone Desktop UI E2E Flow', () => {
  let mockApi: SmartCloneAPI;

  beforeEach(() => {
    mockApi = createMockSmartCloneApi();
    window.smartclone = mockApi;
  });

  afterEach(() => {
    cleanup();
    delete window.smartclone;
  });

  it('navigates Welcome -> Project Setup -> Mirroring Mode -> Set options -> Start Mirror -> Complete', async () => {
    render(<App />);

    // Step 1: Welcome
    expect(await screen.findByText('Welcome to SmartClone Website Copier!')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next >/i }));

    // Step 2: Project Setup
    const projInput = await screen.findByPlaceholderText('e.g. my-docs-site');
    fireEvent.change(projInput, { target: { value: 'e2e-site' } });
    fireEvent.click(screen.getByRole('button', { name: /Next >/i }));

    await waitFor(() => expect(mockApi.saveProjectConfig).toHaveBeenCalled());

    // Step 3: Mirroring Mode & Add URL modal
    expect(await screen.findByText('- Mirroring Mode -')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Add URL/i }));
    const urlModalInput = await screen.findByPlaceholderText('https://example.com');
    fireEvent.change(urlModalInput, { target: { value: 'https://example.com/home' } });
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));

    const urlsBox = screen.getByPlaceholderText(/https:\/\/example\.com/i) as HTMLTextAreaElement;
    expect(urlsBox.value).toContain('https://example.com/home');

    // Open Set options... modal and verify Spider defaults + AI / LLM tab
    fireEvent.click(screen.getByRole('button', { name: /Set options/i }));
    expect(await screen.findByText('SmartClone — Preferences and mirror options')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Spider' }));
    const tlsCheckbox = screen.getByLabelText(/Use Python curl_cffi/i) as HTMLInputElement;
    const jsCheckbox = screen.getByLabelText(/Render JavaScript pages/i) as HTMLInputElement;
    expect(tlsCheckbox.checked).toBe(true);
    expect(jsCheckbox.checked).toBe(true);

    // Check AI / LLM tab & enable prompt modal on API key entry
    fireEvent.click(screen.getByRole('button', { name: 'AI / LLM' }));
    const apiKeyInput = await screen.findByPlaceholderText(/Enter GROQ API key/i);
    fireEvent.change(apiKeyInput, { target: { value: 'gsk_test_key' } });
    fireEvent.blur(apiKeyInput);

    expect(await screen.findByText('Enable AI Assistance?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enable AI' }));
    fireEvent.click(screen.getByRole('button', { name: 'OK' }));

    // Tell AI bar should now be visible
    const aiInput = await screen.findByPlaceholderText(/Tell AI what to clone/i);
    fireEvent.change(aiInput, { target: { value: 'Clone home page' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply with AI/i }));
    expect(await screen.findByText(/AI applied: Configured single page clone/i)).toBeInTheDocument();

    // Start Mirror -> Complete
    fireEvent.click(screen.getByRole('button', { name: /Next >/i }));
    expect(await screen.findByText('Mirroring Complete!')).toBeInTheDocument();
    expect(mockApi.startMirror).toHaveBeenCalled();

    // Browse Mirrored Site button
    fireEvent.click(screen.getByRole('button', { name: /Browse Mirrored Site/i }));
    expect(mockApi.openMirroredSite).toHaveBeenCalled();
  });
});
