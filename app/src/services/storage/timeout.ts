export const STORAGE_TIMEOUT_MS = 5_000;

export class StorageTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StorageTimeoutError';
  }
}

export function getStorageErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 为原生持久化读写提供超时保护，避免桥接卡死阻塞启动恢复。 */
export async function withStorageTimeout<T>(
  promise: Promise<T>,
  label: string,
  timeoutMs = STORAGE_TIMEOUT_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new StorageTimeoutError(`${label} timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
