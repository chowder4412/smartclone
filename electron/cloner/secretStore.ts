import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ProjectConfig } from './types';

export interface SafeStorageLike {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

interface SecretVault {
  [key: string]: string;
}

export class SecretStore {
  private vaultPath: string;
  private safeStorage?: SafeStorageLike;

  constructor(userDataDir: string, safeStorage?: SafeStorageLike) {
    this.vaultPath = path.join(userDataDir, 'smartclone-secrets.json');
    this.safeStorage = safeStorage;
  }

  private async readVault(): Promise<SecretVault> {
    try {
      const raw = await fs.readFile(this.vaultPath, 'utf-8');
      return JSON.parse(raw) as SecretVault;
    } catch {
      return {};
    }
  }

  private async writeVault(vault: SecretVault): Promise<void> {
    await fs.mkdir(path.dirname(this.vaultPath), { recursive: true });
    await fs.writeFile(this.vaultPath, JSON.stringify(vault, null, 2), 'utf-8');
  }

  private encryptValue(plain: string): string {
    if (this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      const buf = this.safeStorage.encryptString(plain);
      return `enc:${buf.toString('base64')}`;
    }
    return `b64:${Buffer.from(plain, 'utf-8').toString('base64')}`;
  }

  private decryptValue(stored: string): string {
    if (stored.startsWith('enc:') && this.safeStorage && this.safeStorage.isEncryptionAvailable()) {
      const buf = Buffer.from(stored.slice(4), 'base64');
      return this.safeStorage.decryptString(buf);
    }
    if (stored.startsWith('b64:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf-8');
    }
    return '';
  }

  /**
   * Saves sensitive fields (AI API key, proxy password) to encrypted storage
   * and returns a sanitized ProjectConfig safe to write to `.smartclone.json`.
   */
  async saveAndStripSecrets(config: ProjectConfig): Promise<ProjectConfig> {
    const projectKey = config.name.trim() || 'default';
    const vault = await this.readVault();

    if (config.options.ai?.apiKey?.trim()) {
      vault[`ai:${projectKey}:${config.options.ai.provider}`] = this.encryptValue(
        config.options.ai.apiKey.trim()
      );
      vault[`ai:global:${config.options.ai.provider}`] = this.encryptValue(
        config.options.ai.apiKey.trim()
      );
    }

    if (config.options.proxy?.password) {
      vault[`proxy:${projectKey}`] = this.encryptValue(config.options.proxy.password);
    }

    await this.writeVault(vault);

    const sanitized: ProjectConfig = JSON.parse(JSON.stringify(config));
    if (sanitized.options.ai) {
      sanitized.options.ai.apiKey = '';
    }
    if (sanitized.options.proxy) {
      sanitized.options.proxy.password = '';
    }
    return sanitized;
  }

  /**
   * Hydrates sensitive fields from encrypted storage back into a loaded ProjectConfig.
   */
  async hydrateSecrets(config: ProjectConfig): Promise<ProjectConfig> {
    const projectKey = config.name.trim() || 'default';
    const vault = await this.readVault();
    const hydrated: ProjectConfig = JSON.parse(JSON.stringify(config));

    if (hydrated.options.ai && !hydrated.options.ai.apiKey) {
      const encKey =
        vault[`ai:${projectKey}:${hydrated.options.ai.provider}`] ||
        vault[`ai:global:${hydrated.options.ai.provider}`];
      if (encKey) {
        try {
          hydrated.options.ai.apiKey = this.decryptValue(encKey);
        } catch {
          // Ignore decryption failure
        }
      }
    }

    if (hydrated.options.proxy && !hydrated.options.proxy.password) {
      const encPwd = vault[`proxy:${projectKey}`];
      if (encPwd) {
        try {
          hydrated.options.proxy.password = this.decryptValue(encPwd);
        } catch {
          // Ignore decryption failure
        }
      }
    }

    return hydrated;
  }
}
