import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
import {
  MAX_PROOF_BYTES,
  extractBase64FromDataUrl,
  pickProofImage,
  pickProofImageWeb,
  pickProofImages,
  pickProofImagesWeb,
  readBlobAsBase64,
} from '@/features/settlement/proofPicker';

const mockPickFileAsync = vi.fn();
vi.mock('expo-file-system', () => ({
  File: {
    pickFileAsync: mockPickFileAsync,
  },
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

type Listener = () => void;

class MockEventTarget {
  private listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener();
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

describe('settlement/proofPicker', () => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalFileReader = globalThis.FileReader;

  beforeEach(() => {
    (Platform as { OS: string }).OS = 'web';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'FileReader', {
      value: originalFileReader,
      configurable: true,
      writable: true,
    });
  });

  function installFileReader(
    handler:
      | string
      | ((instance: {
          result: string | ArrayBuffer | null;
          error: Error | null;
          onload: (() => void) | null;
          onerror: (() => void) | null;
          onabort: (() => void) | null;
          abortCount: number;
          triggerAbort: () => void;
        }) => void),
  ) {
    const instances: {
      result: string | ArrayBuffer | null;
      error: Error | null;
      onload: (() => void) | null;
      onerror: (() => void) | null;
      onabort: (() => void) | null;
      abortCount: number;
      triggerAbort: () => void;
    }[] = [];

    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      error: Error | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      abortCount = 0;

      triggerAbort = () => {
        this.onabort?.();
      };

      abort() {
        this.abortCount += 1;
        this.onabort?.();
      }

      readAsDataURL() {
        instances.push(this);
        if (typeof handler === 'string') {
          this.result = handler;
          this.onload?.();
        } else {
          handler(this);
        }
      }
    }

    Object.defineProperty(globalThis, 'FileReader', {
      value: MockFileReader,
      configurable: true,
      writable: true,
    });
    return instances;
  }

  function installWebPickerEnv() {
    const win = new MockEventTarget();
    const attached = new Set<unknown>();
    const input = new (class extends MockEventTarget {
      type = '';
      accept = '';
      multiple = false;
      style: { display?: string } = {};
      files: Blob[] | null = null;
      clicked = false;
      removed = false;

      click() {
        this.clicked = true;
      }

      remove() {
        this.removed = true;
        attached.delete(this);
      }
    })();

    const docListeners = new MockEventTarget();
    const doc = {
      visibilityState: 'visible',
      body: {
        appendChild(el: unknown) {
          attached.add(el);
        },
      },
      addEventListener: docListeners.addEventListener.bind(docListeners),
      removeEventListener: docListeners.removeEventListener.bind(docListeners),
      dispatch: docListeners.dispatch.bind(docListeners),
      listenerCount: docListeners.listenerCount.bind(docListeners),
      createElement(tag: string) {
        if (tag !== 'input') throw new Error(`unexpected tag ${tag}`);
        return input;
      },
    };

    Object.defineProperty(globalThis, 'window', {
      value: win,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: doc,
      configurable: true,
      writable: true,
    });

    return { win, doc, input, attached };
  }

  it('extracts base64 payload from data URL', () => {
    expect(extractBase64FromDataUrl('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')).toBe(
      'iVBORw0KGgoAAAANSUhEUg==',
    );
    expect(extractBase64FromDataUrl('missing-comma')).toBe('');
  });

  it('enforces exact 8 MiB boundary and rejects non-PNG/JPEG blobs', async () => {
    const exactBase64 = 'iVBORw0KGgo' + 'A'.repeat(Math.floor((MAX_PROOF_BYTES * 4) / 3) - 11);
    const paddingRemainder = exactBase64.length % 4;
    const padded =
      paddingRemainder === 0
        ? exactBase64
        : exactBase64.slice(0, exactBase64.length - paddingRemainder);
    installFileReader(`data:image/png;base64,${padded}`);
    await expect(readBlobAsBase64({ size: MAX_PROOF_BYTES } as Blob)).resolves.toBe(padded);

    const oversized = { size: MAX_PROOF_BYTES + 1 } as Blob;
    await expect(readBlobAsBase64(oversized)).rejects.toThrow('8 MiB');

    installFileReader('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==');
    await expect(readBlobAsBase64(new Blob(['gif']))).rejects.toThrow('PNG 或 JPEG');
  });

  it('reads valid PNG and JPEG blobs into pure base64', async () => {
    installFileReader('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    await expect(readBlobAsBase64(new Blob(['png']))).resolves.toBe('iVBORw0KGgoAAAANSUhEUg==');

    installFileReader('data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    await expect(readBlobAsBase64(new Blob(['jpg']))).resolves.toBe('/9j/4AAQSkZJRg==');
  });

  it('rejects cleanly on FileReader error or abort', async () => {
    installFileReader((reader) => {
      reader.error = new Error('磁盘读取失败');
      reader.onerror?.();
    });
    await expect(readBlobAsBase64(new Blob(['png']))).rejects.toThrow('磁盘读取失败');

    const controller = new AbortController();
    const readers = installFileReader(() => undefined);
    const reading = readBlobAsBase64(new Blob(['png']), { signal: controller.signal });
    expect(readers).toHaveLength(1);
    controller.abort();
    await expect(reading).rejects.toThrow('已取消读取图片');
    expect(readers[0]?.abortCount).toBe(1);
  });

  it('triggers click synchronously on web, resolves selected image, and cleans up DOM/listeners', async () => {
    const { win, doc, input, attached } = installWebPickerEnv();
    installFileReader('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');

    const promise = pickProofImage();
    expect(input.type).toBe('file');
    expect(input.accept).toBe('image/png,image/jpeg');
    expect(input.clicked).toBe(true);
    expect(attached.has(input)).toBe(true);

    input.files = [new Blob(['png'])];
    input.dispatch('change');

    await expect(promise).resolves.toEqual({
      canceled: false,
      base64: 'iVBORw0KGgoAAAANSUhEUg==',
    });
    expect(input.removed).toBe(true);
    expect(attached.size).toBe(0);
    expect(input.listenerCount('change')).toBe(0);
    expect(input.listenerCount('cancel')).toBe(0);
    expect(win.listenerCount('focus')).toBe(0);
    expect(doc.listenerCount('visibilitychange')).toBe(0);
  });

  it('ignores duplicate change events during slow async reading', async () => {
    const { input, attached } = installWebPickerEnv();
    const readers = installFileReader(() => undefined);

    const promise = pickProofImageWeb();
    input.files = [new Blob(['png'])];
    input.dispatch('change');
    input.dispatch('change');

    expect(readers).toHaveLength(1);
    readers[0]!.result = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    readers[0]!.onload?.();

    await expect(promise).resolves.toEqual({
      canceled: false,
      base64: 'iVBORw0KGgoAAAANSUhEUg==',
    });
    expect(attached.size).toBe(0);
  });

  it('supports active abort when neither cancel nor focus fires, and aborts in-flight read', async () => {
    const { win, doc, input, attached } = installWebPickerEnv();
    const controller = new AbortController();

    const pendingPick = pickProofImageWeb({ signal: controller.signal });
    expect(attached.has(input)).toBe(true);
    controller.abort();

    await expect(pendingPick).resolves.toEqual({ canceled: true });
    expect(attached.size).toBe(0);
    expect(input.listenerCount('change')).toBe(0);
    expect(win.listenerCount('focus')).toBe(0);
    expect(doc.listenerCount('visibilitychange')).toBe(0);

    const readController = new AbortController();
    const readers = installFileReader(() => undefined);
    const { input: input2, attached: attached2 } = installWebPickerEnv();
    const pendingRead = pickProofImageWeb({ signal: readController.signal });
    input2.files = [new Blob(['png'])];
    input2.dispatch('change');
    expect(readers).toHaveLength(1);

    readController.abort();
    await expect(pendingRead).resolves.toEqual({ canceled: true });
    expect(readers[0]?.abortCount).toBe(1);
    expect(attached2.size).toBe(0);
  });

  it('resolves canceled when native cancel event fires', async () => {
    const { win, input, attached } = installWebPickerEnv();

    const promise = pickProofImageWeb();
    input.dispatch('cancel');

    await expect(promise).resolves.toEqual({ canceled: true });
    expect(attached.size).toBe(0);
    expect(win.listenerCount('focus')).toBe(0);
  });

  it('falls back to canceled on window focus when cancel event is not emitted', async () => {
    vi.useFakeTimers();
    const { win, input, attached } = installWebPickerEnv();

    const promise = pickProofImageWeb();
    win.dispatch('focus');
    await vi.advanceTimersByTimeAsync(600);

    await expect(promise).resolves.toEqual({ canceled: true });
    expect(attached.size).toBe(0);
    expect(input.listenerCount('change')).toBe(0);
    expect(win.listenerCount('focus')).toBe(0);
  });

  it('prefers change over focus fallback when user selects a file just before focus timer', async () => {
    vi.useFakeTimers();
    const { win, input } = installWebPickerEnv();
    installFileReader('data:image/jpeg;base64,/9j/4AAQSkZJRg==');

    const promise = pickProofImageWeb();
    win.dispatch('focus');
    input.files = [new Blob(['jpg'])];
    input.dispatch('change');
    await vi.advanceTimersByTimeAsync(600);

    await expect(promise).resolves.toEqual({
      canceled: false,
      base64: '/9j/4AAQSkZJRg==',
    });
  });

  it('supports web multi-select >= 3 valid proofs, skips invalid blobs, and enforces maxCount', async () => {
    const { input, attached } = installWebPickerEnv();
    let callIdx = 0;
    const payloads = [
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
      'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUk==',
      'data:image/jpeg;base64,/9j/4AAQSkZJRk==',
    ];
    class SequenceFileReader {
      result: string | ArrayBuffer | null = null;
      error: Error | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      abort() {}
      readAsDataURL() {
        this.result = payloads[callIdx++] ?? '';
        this.onload?.();
      }
    }
    Object.defineProperty(globalThis, 'FileReader', {
      value: SequenceFileReader,
      configurable: true,
      writable: true,
    });

    const promise = pickProofImagesWeb({ maxCount: 3 });
    expect(input.multiple).toBe(true);
    input.files = [
      new Blob(['1']),
      new Blob(['2']),
      new Blob(['3']),
      new Blob(['4']),
      new Blob(['5']),
    ];
    input.dispatch('change');

    const res = await promise;
    expect(res).toEqual({
      canceled: false,
      images: [
        'iVBORw0KGgoAAAANSUhEUg==',
        '/9j/4AAQSkZJRg==',
        'iVBORw0KGgoAAAANSUhEUk==',
      ],
      skippedCount: 2,
      skipReasons: ['请选择 PNG 或 JPEG 图片', '最多保留 3 张，已跳过超出部分'],
    });
    expect(attached.size).toBe(0);
  });

  it('calls native expo-file-system File.pickFileAsync with multipleFiles: true', async () => {
    (Platform as { OS: string }).OS = 'android';
    mockPickFileAsync.mockResolvedValueOnce({
      canceled: false,
      result: [
        { size: 100, base64: async () => 'iVBORw0KGgoAAAANSUhEUg==' },
        { size: MAX_PROOF_BYTES + 1, base64: async () => '/9j/4AAQSkZJRg==' },
        { size: 200, base64: async () => '/9j/4AAQSkZJRg==' },
      ],
    });

    const res = await pickProofImages({ maxCount: 9 });
    expect(mockPickFileAsync).toHaveBeenCalledWith({
      mimeTypes: ['image/jpeg', 'image/png'],
      multipleFiles: true,
    });
    expect(res).toEqual({
      canceled: false,
      images: ['iVBORw0KGgoAAAANSUhEUg==', '/9j/4AAQSkZJRg=='],
      skippedCount: 1,
      skipReasons: ['单张截图不能超过 8 MiB'],
    });
  });
});
