import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as readline from 'node:readline';

export interface PythonFetchResult {
  ok: boolean;
  status: number;
  statusText: string;
  contentType: string;
  buffer: Buffer;
  error?: string;
}

interface PendingRequest {
  resolve: (result: PythonFetchResult) => void;
  reject: (err: Error) => void;
}

export class PythonTlsBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextId = 1;
  private scriptPath: string;
  private unavailable = false;

  constructor(scriptPath?: string) {
    const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;
    const candidates = [
      scriptPath,
      resourcesPath ? path.join(resourcesPath, 'python', 'tls_fetcher.py') : undefined,
      path.join(process.cwd(), 'python', 'tls_fetcher.py'),
      path.join(__dirname, '../../python/tls_fetcher.py'),
    ].filter((p): p is string => Boolean(p));

    this.scriptPath = candidates.find((p) => fs.existsSync(p)) || candidates[0];
  }

  private ensureStarted(): boolean {
    if (this.unavailable) return false;
    if (this.proc && !this.proc.killed) return true;
    if (!fs.existsSync(this.scriptPath)) {
      this.unavailable = true;
      return false;
    }

    try {
      this.proc = spawn('python', [this.scriptPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      const rl = readline.createInterface({ input: this.proc.stdout });
      rl.on('line', (line) => {
        try {
          const msg = JSON.parse(line) as {
            id: number;
            ok: boolean;
            status: number;
            statusText: string;
            contentType: string;
            bodyBase64: string;
            error?: string;
          };
          const pending = this.pending.get(msg.id);
          if (pending) {
            this.pending.delete(msg.id);
            pending.resolve({
              ok: msg.ok,
              status: msg.status,
              statusText: msg.statusText,
              contentType: msg.contentType,
              buffer: msg.bodyBase64 ? Buffer.from(msg.bodyBase64, 'base64') : Buffer.alloc(0),
              error: msg.error,
            });
          }
        } catch {
          // Ignore malformed stdout line
        }
      });

      this.proc.on('exit', () => {
        this.proc = null;
        for (const [, p] of this.pending.entries()) {
          p.reject(new Error('Python TLS worker exited'));
        }
        this.pending.clear();
      });

      this.proc.on('error', () => {
        this.unavailable = true;
        this.proc = null;
      });

      return true;
    } catch {
      this.unavailable = true;
      return false;
    }
  }

  async fetch(
    url: string,
    headers: Record<string, string>,
    timeoutSeconds: number,
    proxyUrl?: string
  ): Promise<PythonFetchResult | null> {
    if (!this.ensureStarted() || !this.proc) {
      return null;
    }

    const id = this.nextId++;
    return new Promise<PythonFetchResult>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const req = JSON.stringify({
        id,
        url,
        headers,
        timeout: timeoutSeconds,
        proxy: proxyUrl || null,
      });
      this.proc!.stdin.write(req + '\n');
    }).catch(() => null);
  }

  close(): void {
    if (this.proc && !this.proc.killed) {
      try {
        this.proc.stdin.write(JSON.stringify({ cmd: 'quit' }) + '\n');
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
  }
}
