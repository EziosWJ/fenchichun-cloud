import { Platform } from 'react-native';
import { MAX_PROOF_BYTES, PROOF_TOO_LARGE_MESSAGE, proofError } from './customer';

export { MAX_PROOF_BYTES, PROOF_TOO_LARGE_MESSAGE };

export type PickProofResult = { canceled: true } | { canceled: false; base64: string };

export interface PickProofOptions {
  signal?: AbortSignal;
}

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

/** 浏览器端同步触发文件选择器选取 PNG/JPEG 截图。 */
export function pickProofImageWeb(options?: PickProofOptions): Promise<PickProofResult> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return Promise.reject(new Error('当前环境不支持选择图片'));
  }
  if (options?.signal?.aborted) {
    return Promise.resolve({ canceled: true });
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg';
  input.style.display = 'none';
  document.body?.appendChild(input);

  return new Promise<PickProofResult>((resolve, reject) => {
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

    const finishResolve = (result: PickProofResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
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
          finishResolve({ canceled: true });
        }
      }, 600);
    };

    const onChange = () => {
      if (settled || reading) return;
      if (focusTimer !== undefined) {
        clearTimeout(focusTimer);
        focusTimer = undefined;
      }
      const file = input.files?.[0];
      if (!file) {
        finishResolve({ canceled: true });
        return;
      }
      reading = true;
      cleanupInputListeners();
      void readBlobAsBase64(file, { signal }).then(
        (base64) => finishResolve({ canceled: false, base64 }),
        (err) => {
          if (signal?.aborted) {
            finishResolve({ canceled: true });
            return;
          }
          finishReject(err);
        },
      );
    };

    const onCancel = () => {
      if (settled || reading) return;
      finishResolve({ canceled: true });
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
      finishResolve({ canceled: true });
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

/** 跨平台选择付款截图；Web 端保持同步用户手势上下文触发选择器。 */
export function pickProofImage(options?: PickProofOptions): Promise<PickProofResult> {
  if (Platform.OS === 'web') {
    return pickProofImageWeb(options);
  }
  return pickProofImageNative(options);
}
