import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AiOptions, AiProvider } from './types';

const mockFetch = vi.fn();

vi.mock('undici', () => ({
  fetch: (...args: any[]) => mockFetch(...args),
}));

import {
  aiDiscoverUrlsAndSummary,
  callConfiguredLlm,
  DEFAULT_AI_MODELS,
  fetchAiModels,
  planCloneFromPrompt,
  testAiConnection,
} from './aiClient';

function makeAiOptions(provider: AiProvider, apiKey = 'test-key-123'): AiOptions {
  return {
    enabled: true,
    provider,
    apiKey,
    model: DEFAULT_AI_MODELS[provider],
    extractMarkdownAndLinks: true,
    rescueOnlyMode: true,
  };
}

describe('AI Client — all 6 providers model loading & API calls', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it.each<AiProvider>(['groq', 'openrouter', 'grok', 'openai'])(
    'loads live models and completes chat for OpenAI-compatible provider: %s',
    async (provider) => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ id: `${provider}-model-a` }, { id: `${provider}-model-b` }],
        }),
      });

      const modelsRes = await fetchAiModels(provider, 'sk-test');
      expect(modelsRes.live).toBe(true);
      expect(modelsRes.models).toEqual([`${provider}-model-a`, `${provider}-model-b`]);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'OK' } }],
        }),
      });

      const ai = makeAiOptions(provider, 'sk-test');
      ai.model = modelsRes.models[0];
      const conn = await testAiConnection(ai);
      expect(conn.ok).toBe(true);
      expect(conn.message).toContain('OK');
    }
  );

  it('loads live models and completes chat for Google Gemini', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        models: [{ name: 'models/gemini-2.0-flash' }, { name: 'models/gemini-1.5-pro' }],
      }),
    });

    const modelsRes = await fetchAiModels('gemini', 'AIza-test');
    expect(modelsRes.live).toBe(true);
    expect(modelsRes.models).toEqual(['gemini-2.0-flash', 'gemini-1.5-pro']);

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'OK' }] } }],
      }),
    });

    const conn = await testAiConnection(makeAiOptions('gemini', 'AIza-test'));
    expect(conn.ok).toBe(true);
    expect(conn.message).toContain('OK');
  });

  it('loads live models and completes chat for Anthropic Claude', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: [{ id: 'claude-3-5-sonnet-latest' }, { id: 'claude-3-5-haiku-latest' }],
      }),
    });

    const modelsRes = await fetchAiModels('claude', 'sk-ant-test');
    expect(modelsRes.live).toBe(true);
    expect(modelsRes.models).toEqual(['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest']);

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        content: [{ text: 'OK' }],
      }),
    });

    const conn = await testAiConnection(makeAiOptions('claude', 'sk-ant-test'));
    expect(conn.ok).toBe(true);
    expect(conn.message).toContain('OK');
  });

  it('parses planCloneFromPrompt and aiDiscoverUrlsAndSummary responses', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                action: 'single_pages',
                urls: ['https://example.com/docs'],
                maxDepth: 1,
                renderJsWithBrowser: true,
                explanation: 'Configured docs single-page clone with JS rendering.',
              }),
            },
          },
        ],
      }),
    });

    const plan = await planCloneFromPrompt(
      makeAiOptions('groq', 'gsk-test'),
      'Clone only /docs with JS',
      []
    );
    expect(plan.action).toBe('single_pages');
    expect(plan.urls).toEqual(['https://example.com/docs']);
    expect(plan.renderJsWithBrowser).toBe(true);

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                urls: ['/hidden-route', '/assets/app.js'],
                markdown: '# Docs Home',
              }),
            },
          },
        ],
      }),
    });

    const discovered = await aiDiscoverUrlsAndSummary(
      makeAiOptions('groq', 'gsk-test'),
      'https://example.com',
      '<html><body><div id="root"></div></body></html>'
    );
    expect(discovered.urls).toEqual(['/hidden-route', '/assets/app.js']);
    expect(discovered.markdown).toBe('# Docs Home');
  });

  it('throws clear error when API key is missing', async () => {
    await expect(callConfiguredLlm(makeAiOptions('groq', ''), 'Hi')).rejects.toThrow(
      'No API key configured'
    );
  });
});
