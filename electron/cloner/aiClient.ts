import { fetch as undiciFetch } from 'undici';
import { AiClonePlan, AiOptions, AiProvider } from './types';

export const DEFAULT_AI_MODELS: Record<AiProvider, string> = {
  groq: 'llama-3.3-70b-versatile',
  openrouter: 'openai/gpt-4o-mini',
  grok: 'grok-2-latest',
  gemini: 'gemini-2.0-flash',
  openai: 'gpt-4o-mini',
  claude: 'claude-3-5-sonnet-latest',
};

export const FALLBACK_AI_MODEL_LISTS: Record<AiProvider, string[]> = {
  groq: [
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant',
    'mixtral-8x7b-32768',
    'gemma2-9b-it',
  ],
  openrouter: [
    'openai/gpt-4o-mini',
    'anthropic/claude-3.5-sonnet',
    'google/gemini-2.0-flash-001',
    'meta-llama/llama-3.3-70b-instruct',
    'x-ai/grok-2-1212',
  ],
  grok: ['grok-2-latest', 'grok-2-vision-1212', 'grok-beta'],
  gemini: ['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-1.5-flash'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
  claude: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'],
};

export async function callConfiguredLlm(
  ai: AiOptions,
  prompt: string
): Promise<string> {
  if (!ai.apiKey.trim()) {
    throw new Error('No API key configured for the selected AI provider.');
  }

  const model = ai.model.trim() || DEFAULT_AI_MODELS[ai.provider];
  const apiKey = ai.apiKey.trim();

  if (
    ai.provider === 'groq' ||
    ai.provider === 'openrouter' ||
    ai.provider === 'openai' ||
    ai.provider === 'grok'
  ) {
    const endpointMap: Record<'groq' | 'openrouter' | 'openai' | 'grok', string> = {
      groq: 'https://api.groq.com/openai/v1/chat/completions',
      openrouter: 'https://openrouter.ai/api/v1/chat/completions',
      openai: 'https://api.openai.com/v1/chat/completions',
      grok: 'https://api.x.ai/v1/chat/completions',
    };
    const extraHeaders: Record<string, string> =
      ai.provider === 'openrouter'
        ? { 'HTTP-Referer': 'https://smartclone.local', 'X-Title': 'SmartClone' }
        : {};

    const res = await undiciFetch(endpointMap[ai.provider], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...extraHeaders,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.1,
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`${ai.provider.toUpperCase()} API error (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content || '';
  }

  if (ai.provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await undiciFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.1 },
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  // Claude (Anthropic)
  const res = await undiciFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 1500,
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: AbortSignal.timeout(25000),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Claude API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    content?: Array<{ text?: string }>;
  };
  return data.content?.[0]?.text || '';
}

export async function fetchAiModels(
  provider: AiProvider,
  apiKey: string
): Promise<{ models: string[]; live: boolean }> {
  const key = apiKey.trim();
  const fallback = FALLBACK_AI_MODEL_LISTS[provider];

  // OpenRouter's /models endpoint is public even without a key; others require a key
  if (!key && provider !== 'openrouter') {
    return { models: fallback, live: false };
  }

  try {
    if (
      provider === 'groq' ||
      provider === 'openrouter' ||
      provider === 'openai' ||
      provider === 'grok'
    ) {
      const modelsUrlMap: Record<'groq' | 'openrouter' | 'openai' | 'grok', string> = {
        groq: 'https://api.groq.com/openai/v1/models',
        openrouter: 'https://openrouter.ai/api/v1/models',
        openai: 'https://api.openai.com/v1/models',
        grok: 'https://api.x.ai/v1/models',
      };
      const headers: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {};
      const res = await undiciFetch(modelsUrlMap[provider], {
        headers,
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return { models: fallback, live: false };
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = (data.data || [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id))
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 120);
      return ids.length > 0 ? { models: ids, live: true } : { models: fallback, live: false };
    }

    if (provider === 'gemini') {
      const res = await undiciFetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!res.ok) return { models: fallback, live: false };
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      const ids = (data.models || [])
        .map((m) => (m.name || '').replace(/^models\//, ''))
        .filter((id) => id.includes('gemini'))
        .slice(0, 60);
      return ids.length > 0 ? { models: ids, live: true } : { models: fallback, live: false };
    }

    if (provider === 'claude') {
      const res = await undiciFetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return { models: fallback, live: false };
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = (data.data || [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id));
      return ids.length > 0 ? { models: ids, live: true } : { models: fallback, live: false };
    }
  } catch {
    return { models: fallback, live: false };
  }

  return { models: fallback, live: false };
}

export async function testAiConnection(
  ai: AiOptions
): Promise<{ ok: boolean; message: string }> {
  try {
    const reply = await callConfiguredLlm(ai, 'Reply with exactly: OK');
    return { ok: true, message: `Connected (${reply.trim().slice(0, 40)})` };
  } catch (err) {
    return { ok: false, message: (err as Error).message };
  }
}

export async function aiDiscoverUrlsAndSummary(
  ai: AiOptions,
  pageUrl: string,
  html: string
): Promise<{ urls: string[]; markdown: string }> {
  if (!ai.enabled || !ai.apiKey.trim()) {
    return { urls: [], markdown: '' };
  }

  const truncated = html.slice(0, 18000);
  const prompt = `You are assisting a website cloner on URL: ${pageUrl}
Analyze this HTML snippet and return ONLY valid JSON with two fields:
1. "urls": array of absolute or relative page/asset URLs found in scripts, JSON hydration blocks, or menus (max 25).
2. "markdown": clean concise Markdown summary of the main readable content on the page.

HTML:
${truncated}`;

  try {
    const raw = await callConfiguredLlm(ai, prompt);
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { urls: [], markdown: '' };
    const parsed = JSON.parse(jsonMatch[0]) as {
      urls?: unknown;
      markdown?: unknown;
    };
    const urls = Array.isArray(parsed.urls)
      ? parsed.urls.filter((u): u is string => typeof u === 'string')
      : [];
    const markdown = typeof parsed.markdown === 'string' ? parsed.markdown : '';
    return { urls, markdown };
  } catch {
    return { urls: [], markdown: '' };
  }
}

export async function planCloneFromPrompt(
  ai: AiOptions,
  userPrompt: string,
  existingUrls: string[]
): Promise<AiClonePlan> {
  const prompt = `You are configuring SmartClone (an HTTrack-style website cloner).
User request: "${userPrompt}"
Currently entered URLs: ${JSON.stringify(existingUrls)}

Extract EVERY website/page URL mentioned by the user (add https:// if missing) and return ONLY valid JSON with these fields:
- "action": one of "download" (whole site), "single_pages" (only listed URLs + their assets), "get_files" (raw files only), "update"
- "urls": array of ALL target URLs mentioned in the user request (or existingUrls if none mentioned)
- "rulesText": wildcard scan rules like "-*/blog/* +*.png" (or omit if none)
- "maxDepth": integer (0 = unlimited, 1-5 for depth)
- "renderJsWithBrowser": boolean (true for React/Vue/SPA/JS-heavy sites)
- "usePythonTlsSpoofing": boolean (true if anti-bot/Cloudflare/403 is mentioned)
- "explanation": 1-sentence summary of what was configured.

Example for "clone example.com and t.com":
{"action":"download","urls":["https://example.com/","https://t.com/"],"maxDepth":3,"renderJsWithBrowser":true,"usePythonTlsSpoofing":true,"explanation":"Configured full site clone for example.com and t.com."}

JSON:`;

  const raw = await callConfiguredLlm(ai, prompt);
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('AI did not return a valid JSON plan.');
  }
  const parsed = JSON.parse(jsonMatch[0]) as AiClonePlan;
  return {
    action: parsed.action,
    urls: Array.isArray(parsed.urls) ? parsed.urls : undefined,
    rulesText: typeof parsed.rulesText === 'string' ? parsed.rulesText : undefined,
    maxDepth: typeof parsed.maxDepth === 'number' ? parsed.maxDepth : undefined,
    renderJsWithBrowser:
      typeof parsed.renderJsWithBrowser === 'boolean' ? parsed.renderJsWithBrowser : undefined,
    usePythonTlsSpoofing:
      typeof parsed.usePythonTlsSpoofing === 'boolean' ? parsed.usePythonTlsSpoofing : undefined,
    explanation: parsed.explanation || 'Applied AI clone configuration.',
  };
}
