import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../cli';

describe('SmartClone CLI argument parsing', () => {
  it('parses URLs, flags, proxy, and AI options', () => {
    const parsed = parseCliArgs([
      'https://example.com/home',
      'https://example.com/about',
      '--single-pages',
      '--name',
      'my-pages',
      '--depth',
      '2',
      '--connections',
      '6',
      '--proxy',
      'socks5://127.0.0.1:1080',
      '--no-tls',
      '--ai-provider',
      'groq',
      '--ai-key',
      'gsk_test',
      '--serve',
    ]);

    expect(parsed.urls).toEqual(['https://example.com/home', 'https://example.com/about']);
    expect(parsed.singlePages).toBe(true);
    expect(parsed.name).toBe('my-pages');
    expect(parsed.depth).toBe(2);
    expect(parsed.connections).toBe(6);
    expect(parsed.proxy).toBe('socks5://127.0.0.1:1080');
    expect(parsed.noTls).toBe(true);
    expect(parsed.noJs).toBe(false);
    expect(parsed.aiProvider).toBe('groq');
    expect(parsed.aiKey).toBe('gsk_test');
    expect(parsed.serve).toBe(true);
  });
});
