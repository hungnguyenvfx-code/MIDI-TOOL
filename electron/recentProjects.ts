import fs from 'node:fs/promises';
import path from 'node:path';

export class RecentProjects {
  private paths: string[] = [];
  private writes: Promise<void> = Promise.resolve();

  constructor(private readonly storagePath: string) {}

  getPaths() {
    return [...this.paths];
  }

  private pathKey(filePath: string) {
    const resolved = path.resolve(filePath);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  }

  async load() {
    try {
      const saved: unknown = JSON.parse(await fs.readFile(this.storagePath, 'utf8'));
      const paths = (saved as { paths?: unknown })?.paths;
      if (!Array.isArray(paths)) return;
      const seen = new Set<string>();
      this.paths = paths.filter((filePath): filePath is string => {
        if (typeof filePath !== 'string' || !/\.(miditool|json)$/i.test(filePath)) return false;
        const key = this.pathKey(filePath);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 10).map((filePath) => path.resolve(filePath));
    } catch {
      this.paths = [];
    }
  }

  async add(filePath: string) {
    const resolved = path.resolve(filePath);
    this.paths = [resolved, ...this.paths.filter((item) => this.pathKey(item) !== this.pathKey(resolved))].slice(0, 10);
    await this.persist();
  }

  async remove(filePath: string) {
    this.paths = this.paths.filter((item) => this.pathKey(item) !== this.pathKey(filePath));
    await this.persist();
  }

  async clear() {
    this.paths = [];
    await this.persist();
  }

  private persist() {
    const text = JSON.stringify({ version: 1, paths: this.paths }, null, 2);
    this.writes = this.writes.catch(() => undefined).then(async () => {
      await fs.mkdir(path.dirname(this.storagePath), { recursive: true });
      const temporaryPath = `${this.storagePath}.tmp`;
      await fs.writeFile(temporaryPath, text, 'utf8');
      await fs.rename(temporaryPath, this.storagePath);
    });
    return this.writes;
  }
}
