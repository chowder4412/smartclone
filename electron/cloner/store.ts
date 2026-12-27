import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export interface QueueItem {
  url: string;
  depth: number;
  externalDepth: number;
  isPageLink: boolean;
}

export interface CacheEntry {
  url: string;
  localRelPath: string;
  contentType: string;
  bytes: number;
}

/**
 * Persistent crawl queue & cache store.
 * Uses Node's built-in `node:sqlite` when available, with an automatic
 * in-memory + JSON fallback for runtimes without `node:sqlite`.
 */
export class CrawlStore {
  private db: any = null;
  private dbPath: string;
  private jsonFallbackPath: string;

  private memQueue: QueueItem[] = [];
  private memVisited = new Set<string>();
  private memCache = new Map<string, CacheEntry>();

  constructor(cacheDir: string) {
    this.dbPath = path.join(cacheDir, 'smartclone.db');
    this.jsonFallbackPath = path.join(cacheDir, 'smartclone-cache.json');
  }

  get isSqlite(): boolean {
    return Boolean(this.db);
  }

  async init(loadExistingCache: boolean): Promise<number> {
    await fs.mkdir(path.dirname(this.dbPath), { recursive: true });

    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const sqlite = require('node:sqlite');
      if (sqlite && typeof sqlite.DatabaseSync === 'function') {
        this.db = new sqlite.DatabaseSync(this.dbPath);
        this.db.exec(`
          CREATE TABLE IF NOT EXISTS queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT UNIQUE NOT NULL,
            depth INTEGER NOT NULL,
            external_depth INTEGER NOT NULL,
            is_page_link INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS visited (
            url TEXT PRIMARY KEY
          );
          CREATE TABLE IF NOT EXISTS cache (
            url TEXT PRIMARY KEY,
            local_rel_path TEXT NOT NULL,
            content_type TEXT NOT NULL,
            bytes INTEGER NOT NULL
          );
          CREATE TABLE IF NOT EXISTS url_map (
            url TEXT PRIMARY KEY,
            local_rel_path TEXT NOT NULL
          );
        `);

        // Clear any leftover queue/visited from a previous run; keep cache if resuming
        this.db.exec('DELETE FROM queue; DELETE FROM visited; DELETE FROM url_map;');
        if (!loadExistingCache) {
          this.db.exec('DELETE FROM cache;');
          return 0;
        }
        const row = this.db.prepare('SELECT COUNT(*) as cnt FROM cache').get() as {
          cnt: number;
        };
        return row?.cnt || 0;
      }
    } catch {
      this.db = null;
    }

    // Fallback: JSON cache + in-memory queue
    if (loadExistingCache) {
      try {
        const raw = await fs.readFile(this.jsonFallbackPath, 'utf-8');
        const entries = JSON.parse(raw) as CacheEntry[];
        for (const entry of entries) {
          this.memCache.set(entry.url, entry);
        }
        return entries.length;
      } catch {
        return 0;
      }
    }
    return 0;
  }

  hasVisited(url: string): boolean {
    if (this.db) {
      const row = this.db.prepare('SELECT 1 FROM visited WHERE url = ?').get(url);
      return Boolean(row);
    }
    return this.memVisited.has(url);
  }

  markVisitedAndEnqueue(item: QueueItem): boolean {
    if (this.hasVisited(item.url)) return false;

    if (this.db) {
      this.db.prepare('INSERT OR IGNORE INTO visited (url) VALUES (?)').run(item.url);
      this.db
        .prepare(
          'INSERT OR IGNORE INTO queue (url, depth, external_depth, is_page_link) VALUES (?, ?, ?, ?)'
        )
        .run(item.url, item.depth, item.externalDepth, item.isPageLink ? 1 : 0);
      return true;
    }

    this.memVisited.add(item.url);
    this.memQueue.push(item);
    return true;
  }

  dequeue(): QueueItem | null {
    if (this.db) {
      const row = this.db
        .prepare('SELECT id, url, depth, external_depth, is_page_link FROM queue ORDER BY id ASC LIMIT 1')
        .get() as
        | {
            id: number;
            url: string;
            depth: number;
            external_depth: number;
            is_page_link: number;
          }
        | undefined;
      if (!row) return null;
      this.db.prepare('DELETE FROM queue WHERE id = ?').run(row.id);
      return {
        url: row.url,
        depth: row.depth,
        externalDepth: row.external_depth,
        isPageLink: row.is_page_link === 1,
      };
    }

    return this.memQueue.shift() || null;
  }

  getQueueLength(): number {
    if (this.db) {
      const row = this.db.prepare('SELECT COUNT(*) as cnt FROM queue').get() as {
        cnt: number;
      };
      return row?.cnt || 0;
    }
    return this.memQueue.length;
  }

  getCacheEntry(url: string): CacheEntry | undefined {
    if (this.db) {
      const row = this.db
        .prepare('SELECT url, local_rel_path, content_type, bytes FROM cache WHERE url = ?')
        .get(url) as
        | {
            url: string;
            local_rel_path: string;
            content_type: string;
            bytes: number;
          }
        | undefined;
      if (!row) return undefined;
      return {
        url: row.url,
        localRelPath: row.local_rel_path,
        contentType: row.content_type,
        bytes: row.bytes,
      };
    }
    return this.memCache.get(url);
  }

  getAllCachedMappings(): Array<{ url: string; localRelPath: string }> {
    if (this.db) {
      const rows = this.db
        .prepare('SELECT url, local_rel_path FROM cache')
        .all() as Array<{ url: string; local_rel_path: string }>;
      return rows.map((r) => ({ url: r.url, localRelPath: r.local_rel_path }));
    }
    return Array.from(this.memCache.values()).map((e) => ({
      url: e.url,
      localRelPath: e.localRelPath,
    }));
  }

  setUrlMapping(url: string, localRelPath: string): void {
    if (this.db) {
      this.db
        .prepare('INSERT OR REPLACE INTO url_map (url, local_rel_path) VALUES (?, ?)')
        .run(url, localRelPath);
    }
  }

  getUrlMapping(url: string): string | undefined {
    if (this.db) {
      const row = this.db
        .prepare('SELECT local_rel_path FROM url_map WHERE url = ?')
        .get(url) as { local_rel_path: string } | undefined;
      return row?.local_rel_path;
    }
    return undefined;
  }

  setCacheEntry(entry: CacheEntry): void {
    if (this.db) {
      this.db
        .prepare(
          'INSERT OR REPLACE INTO cache (url, local_rel_path, content_type, bytes) VALUES (?, ?, ?, ?)'
        )
        .run(entry.url, entry.localRelPath, entry.contentType, entry.bytes);
      return;
    }
    this.memCache.set(entry.url, entry);
  }

  async flushAndClose(): Promise<void> {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // ignore
      }
      this.db = null;
      return;
    }

    try {
      const entries = Array.from(this.memCache.values());
      await fs.writeFile(this.jsonFallbackPath, JSON.stringify(entries, null, 2), 'utf-8');
    } catch {
      // ignore
    }
  }
}
