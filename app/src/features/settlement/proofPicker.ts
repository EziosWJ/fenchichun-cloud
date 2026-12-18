import { Platform } from 'react-native';
import {
  MAX_PROOF_BYTES,
  MAX_PROOF_COUNT,
  PROOF_TOO_LARGE_MESSAGE,
  proofError,
} from './customer';

export { MAX_PROOF_BYTES, MAX_PROOF_COUNT, PROOF_TOO_LARGE_MESSAGE };

export type PickProofResult = { canceled: true } | { canceled: false; base64: string };

export interface PickProofOptions {
  signal?: AbortSignal;
}

export interface PickProofsOptions extends PickProofOptions {
  maxCount?: number;
}

export type PickProofsResult =
  | { canceled: true }
  | {
      canceled: false;
      images: string[];
      skippedCount: number;
      skipReasons: string[];
    };

/** 从 Data URL 中截取 Base64 数据部分。 */
export function extractBase64FromDataUrl(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  return comma >= 0 ? dataUrl.slice(comma + 1) : '';
}

/** 读取浏览器 Blob 为纯 Base64，并校验 8 MiB 体积上限及 PNG/JPEG 文件头。 */
export function readBlobAsBase64(blob: Blob, options?: PickProofOptions): Promise<string> {
  if (options?.signal?.aborted) {
    return Promise.reject(new Error('已取消读取图片'));
  }
  if (blob.size > MAX_PROOF_BYTES) {
    return Promise.reject(new Error(PROOF_TOO_LARGE_MESSAGE));
  }
  if (typeof FileReader === 'undefined') {
    return Promise.reject(new Error('当前环境不支持读取图片'));
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const signal = options?.signal;
    let done = false;

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (done) return;
      done = true;
      cleanup();
      try {
        reader.abort();
      } catch {
        // 忽略非读取态下的 abort 异常。
      }
      reject(new Error('已取消读取图片'));
    };

    reader.onload = () => {
      if (done) return;
      done = true;
      cleanup();
      if (typeof reader.result !== 'string') {
        reject(new Error('读取图片失败'));
        return;
      }
      const base64 = extractBase64FromDataUrl(reader.result);
      const error = proofError(base64);
      if (error) {
        reject(new Error(error));
        return;
      }
      resolve(base64);
    };

    reader.onerror = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(reader.error ?? new Error('读取图片失败'));
    };

    reader.onabort = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error('已取消读取图片'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    reader.readAsDataURL(blob);
  });
}

function openWebFileInput(
  multiple: boolean,
  onFiles: (files: Blob[], signal?: AbortSignal) => Promise<void>,
  options?: PickProofOptions,
): Promise<boolean> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.reject(new Error('当前环境不支持选择图片'));
  }
  if (options?.signal?.aborted) {
    return Promise.resolve(false);
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg';
  input.multiple = multiple;
  input.style.display = 'none';
  document.body?.appendChild(input);

  return new Promise<boolean>((resolve, reject) => {
    const signal = options?.signal;
    let settled = false;
    let reading = false;
    let focusTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanupInputListeners = () => {
      if (focusTimer !== undefined) {
        clearTimeout(focusTimer);
        focusTimer = undefined;
      }
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener?.('visibilitychange', onVisibilityChange);
    };

    const cleanup = () => {
      cleanupInputListeners();
      signal?.removeEventListener('abort', onAbort);
      if (typeof input.remove === 'function') {
        input.remove();
      } else {
        input.parentNode?.removeChild(input);
      }
    };

    const finishResolve = (selected: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(selected);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const scheduleFallbackCancel = () => {
      if (settled || reading) return;
      if (focusTimer !== undefined) {
        clearTimeout(focusTimer);
      }
      focusTimer = setTimeout(() => {
        if (settled || reading) return;
        if (!input.files?.length) {
          finishResolve(false);
        }
      }, 600);
    };

    const onChange = () => {
      if (settled || reading) return;
      if (focusTimer !== undefined) {
        clearTimeout(focusTimer);
        focusTimer = undefined;
      }
      const files = Array.from(input.files ?? []);
      if (!files.length) {
        finishResolve(false);
        return;
      }
      reading = true;
      cleanupInputListeners();
      void onFiles(files, signal).then(
        () => finishResolve(true),
        (err) => {
          if (signal?.aborted) {
            finishResolve(false);
            return;
          }
          finishReject(err);
        },
      );
    };

    const onCancel = () => {
      if (settled || reading) return;
      finishResolve(false);
    };

    const onWindowFocus = () => {
      scheduleFallbackCancel();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleFallbackCancel();
      }
    };

    const onAbort = () => {
      finishResolve(false);
    };

    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener?.('visibilitychange', onVisibilityChange);
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      input.click();
    } catch (err) {
      finishReject(err);
    }
  });
}

/** 浏览器端同步触发文件选择器选取单张 PNG/JPEG 截图。 */
export async function pickProofImageWeb(options?: PickProofOptions): Promise<PickProofResult> {
  let base64 = '';
  const picked = await openWebFileInput(
    false,
    async (files, signal) => {
      const file = files[0];
      if (!file) return;
      base64 = await readBlobAsBase64(file, { signal });
    },
    options,
  );
  if (!picked || !base64) {
    return { canceled: true };
  }
  return { canceled: false, base64 };
}

/** 浏览器端同步触发文件选择器多选 PNG/JPEG 凭证图片。 */
export async function pickProofImagesWeb(options?: PickProofsOptions): Promise<PickProofsResult> {
  const maxCount = Math.max(1, options?.maxCount ?? MAX_PROOF_COUNT);
  const images: string[] = [];
  const reasonSet = new Set<string>();
  let skippedCount = 0;

  const picked = await openWebFileInput(
    true,
    async (files, signal) => {
      for (const file of files) {
        if (signal?.aborted) {
          return;
        }
        if (images.length >= maxCount) {
          skippedCount += 1;
          reasonSet.add(`最多保留 ${maxCount} 张，已跳过超出部分`);
          continue;
        }
        try {
          const base64 = await readBlobAsBase64(file, { signal });
          images.push(base64);
        } catch (err) {
          if (signal?.aborted) {
            return;
          }
          skippedCount += 1;
          reasonSet.add(err instanceof Error ? err.message : String(err));
        }
      }
    },
    options,
  );

  if (!picked || options?.signal?.aborted) {
    return { canceled: true };
  }
  return {
    canceled: false,
    images,
    skippedCount,
    skipReasons: Array.from(reasonSet),
  };
}

async function pickProofImageNative(options?: PickProofOptions): Promise<PickProofResult> {
  if (options?.signal?.aborted) {
    return { canceled: true };
  }
  const { File } = await import('expo-file-system');
  const file = await File.pickFileAsync({ mimeTypes: ['image/jpeg', 'image/png'] });
  if (options?.signal?.aborted || file.canceled) {
    return { canceled: true };
  }
  if (file.result.size > MAX_PROOF_BYTES) {
    throw new Error(PROOF_TOO_LARGE_MESSAGE);
  }
  const base64 = await file.result.base64();
  if (options?.signal?.aborted) {
    return { canceled: true };
  }
  const error = proofError(base64);
  if (error) {
    throw new Error(error);
  }
  return { canceled: false, base64 };
}

async function pickProofImagesNative(options?: PickProofsOptions): Promise<PickProofsResult> {
  if (options?.signal?.aborted) {
    return { canceled: true };
  }
  const maxCount = Math.max(1, options?.maxCount ?? MAX_PROOF_COUNT);
  const { File } = await import('expo-file-system');
  const picked = await File.pickFileAsync({
    mimeTypes: ['image/jpeg', 'image/png'],
    multipleFiles: true,
  });
  if (options?.signal?.aborted || picked.canceled) {
    return { canceled: true };
  }
  const images: string[] = [];
  const reasonSet = new Set<string>();
  let skippedCount = 0;

  for (const file of picked.result) {
    if (options?.signal?.aborted) {
      return { canceled: true };
    }
    if (images.length >= maxCount) {
      skippedCount += 1;
      reasonSet.add(`最多保留 ${maxCount} 张，已跳过超出部分`);
      continue;
    }
    if (file.size > MAX_PROOF_BYTES) {
      skippedCount += 1;
      reasonSet.add(PROOF_TOO_LARGE_MESSAGE);
      continue;
    }
    try {
      const base64 = await file.base64();
      if (options?.signal?.aborted) {
        return { canceled: true };
      }
      const error = proofError(base64);
      if (error) {
        skippedCount += 1;
        reasonSet.add(error);
        continue;
      }
      images.push(base64);
    } catch (err) {
      if (options?.signal?.aborted) {
        return { canceled: true };
      }
      skippedCount += 1;
      reasonSet.add(err instanceof Error ? err.message : String(err));
    }
  }

  return {
    canceled: false,
    images,
    skippedCount,
    skipReasons: Array.from(reasonSet),
  };
}

/** 跨平台选择单张付款截图；Web 端保持同步用户手势上下文触发选择器。 */
export function pickProofImage(options?: PickProofOptions): Promise<PickProofResult> {
  if (Platform.OS === 'web') {
    return pickProofImageWeb(options);
  }
  return pickProofImageNative(options);
}

/** 跨平台多选付款凭证图片；Web 端保持同步用户手势上下文触发选择器。 */
export function pickProofImages(options?: PickProofsOptions): Promise<PickProofsResult> {
  if (Platform.OS === 'web') {
    return pickProofImagesWeb(options);
  }
  return pickProofImagesNative(options);
}
