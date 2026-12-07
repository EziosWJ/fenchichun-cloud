import { Platform } from 'react-native';

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
const RETENTION_DAYS = 7;

export interface LogTransport {
  writeLine(line: string): Promise<void>;
  readRecent(limit?: number): Promise<string[]>;
  clearAll(): Promise<void>;
}

function getDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

class FileSystemLogTransport implements LogTransport {
  private memoryFallback: string[] = [];
  private cleanedUpOnce = false;

  private async getFileSystemModule() {
    if (Platform.OS === 'web' || process.env.VITEST) {
      return null;
    }
    try {
      const fs = await import('expo-file-system/legacy');
      if (!fs.documentDirectory) return null;
      return fs;
    } catch {
      return null;
    }
  }

  private getLogDir(documentDirectory: string): string {
    return `${documentDirectory}logs/`;
  }

  private async ensureLogDir(): Promise<{
    fs: NonNullable<Awaited<ReturnType<FileSystemLogTransport['getFileSystemModule']>>>;
    dir: string;
  } | null> {
    const fs = await this.getFileSystemModule();
    if (!fs || !fs.documentDirectory) return null;
    const dir = this.getLogDir(fs.documentDirectory);
    const info = await fs.getInfoAsync(dir);
    if (!info.exists) {
      await fs.makeDirectoryAsync(dir, { intermediates: true });
    }
    if (!this.cleanedUpOnce) {
      this.cleanedUpOnce = true;
      void this.pruneOldLogs(fs, dir);
    }
    return { fs, dir };
  }

  private async pruneOldLogs(
    fs: NonNullable<Awaited<ReturnType<FileSystemLogTransport['getFileSystemModule']>>>,
    dir: string,
  ): Promise<void> {
    try {
      const files = await fs.readDirectoryAsync(dir);
      const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
      for (const file of files) {
        if (!file.endsWith('.jsonl')) continue;
        const fullPath = `${dir}${file}`;
        const info = await fs.getInfoAsync(fullPath);
        if (info.exists && 'modificationTime' in info && typeof info.modificationTime === 'number') {
          if (info.modificationTime * 1000 < cutoff) {
            await fs.deleteAsync(fullPath, { idempotent: true });
          }
        }
      }
    } catch {
      // 日志清理失败不影响业务主流程
    }
  }

  async writeLine(line: string): Promise<void> {
    this.memoryFallback.push(line);
    if (this.memoryFallback.length > 200) {
      this.memoryFallback.shift();
    }

    const ctx = await this.ensureLogDir();
    if (!ctx) return;

    const { fs, dir } = ctx;
    const filePath = `${dir}app-${getDateStamp()}.jsonl`;
    try {
      const info = await fs.getInfoAsync(filePath);
      if (info.exists && 'size' in info && typeof info.size === 'number' && info.size >= MAX_LOG_FILE_BYTES) {
        await fs.moveAsync({
          from: filePath,
          to: `${dir}app-${getDateStamp()}-${Date.now()}.jsonl`,
        });
      }

      const existing = (await fs.getInfoAsync(filePath)).exists
        ? await fs.readAsStringAsync(filePath)
        : '';
      await fs.writeAsStringAsync(filePath, existing ? `${existing}\n${line}` : line);
    } catch {
      // 文件写入失败静默降级到内存缓冲
    }
  }

  async readRecent(limit = 50): Promise<string[]> {
    const ctx = await this.ensureLogDir();
    if (!ctx) {
      return this.memoryFallback.slice(-limit);
    }

    const { fs, dir } = ctx;
    const filePath = `${dir}app-${getDateStamp()}.jsonl`;
    try {
      const info = await fs.getInfoAsync(filePath);
      if (!info.exists) {
        return this.memoryFallback.slice(-limit);
      }
      const content = await fs.readAsStringAsync(filePath);
      const lines = content.split('\n').filter(Boolean);
      return lines.slice(-limit);
    } catch {
      return this.memoryFallback.slice(-limit);
    }
  }

  async clearAll(): Promise<void> {
    this.memoryFallback = [];
    const ctx = await this.ensureLogDir();
    if (!ctx) return;

    const { fs, dir } = ctx;
    try {
      const files = await fs.readDirectoryAsync(dir);
      for (const file of files) {
        await fs.deleteAsync(`${dir}${file}`, { idempotent: true });
      }
    } catch {
      // 忽略清理异常
    }
  }
}

export const fileLogTransport: LogTransport = new FileSystemLogTransport();
