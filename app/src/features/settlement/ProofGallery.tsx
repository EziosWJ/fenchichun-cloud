import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { useQueries } from '@tanstack/react-query';
import { ImagePlus, RefreshCw, Trash2, ZoomIn } from 'lucide-react-native';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';
import { toast } from '@/components/feedback';
import { useAuthStore } from '@/stores/auth';
import { proof } from './api';
import { MAX_PROOF_COUNT } from './customer';
import { proofUri } from './format';
import { pickProofImage, pickProofImages } from './proofPicker';
import { ProofPreviewModal, type ProofPreviewItem } from './ProofPreviewModal';

export interface EditableProofGalleryProps {
  proofs: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  maxCount?: number;
}

export function EditableProofGallery({
  proofs,
  onChange,
  disabled = false,
  maxCount = MAX_PROOF_COUNT,
}: EditableProofGalleryProps) {
  const c = useThemeColors();
  const { isCompact } = useBreakpoint();
  const [picking, setPicking] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const pickLockRef = useRef(false);
  const pickAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pickAbortRef.current?.abort();
    };
  }, []);

  const previewItems = useMemo<ProofPreviewItem[]>(
    () =>
      proofs.map((item, idx) => ({
        uri: proofUri(item),
        title: `付款凭证 ${idx + 1}`,
      })),
    [proofs],
  );

  const formLocked = disabled || picking;
  const remaining = Math.max(maxCount - proofs.length, 0);

  function cancelPick() {
    pickAbortRef.current?.abort();
  }

  async function pickAppend() {
    if (pickLockRef.current || formLocked || remaining <= 0) return;
    pickLockRef.current = true;
    const controller = new AbortController();
    pickAbortRef.current = controller;
    setPicking(true);
    try {
      const res = await pickProofImages({ maxCount: remaining, signal: controller.signal });
      if (controller.signal.aborted || res.canceled) return;
      if (res.images.length > 0) {
        onChange([...proofs, ...res.images]);
      }
      if (res.skippedCount > 0) {
        const detail = res.skipReasons.join('；');
        if (res.images.length > 0) {
          toast.warning(`已跳过 ${res.skippedCount} 张图片`, detail);
        } else {
          toast.error('未添加凭证图片', detail);
        }
      }
    } catch (e) {
      if (controller.signal.aborted) return;
      const message = e instanceof Error ? e.message : String(e);
      toast.error('选择图片失败', message);
    } finally {
      if (pickAbortRef.current === controller) {
        pickAbortRef.current = null;
      }
      pickLockRef.current = false;
      if (mountedRef.current) {
        setPicking(false);
      }
    }
  }

  async function replaceAt(index: number) {
    if (pickLockRef.current || formLocked) return;
    pickLockRef.current = true;
    const controller = new AbortController();
    pickAbortRef.current = controller;
    setPicking(true);
    try {
      const res = await pickProofImage({ signal: controller.signal });
      if (controller.signal.aborted || res.canceled) return;
      onChange(proofs.map((item, i) => (i === index ? res.base64 : item)));
    } catch (e) {
      if (controller.signal.aborted) return;
      const message = e instanceof Error ? e.message : String(e);
      toast.error('替换图片失败', message);
    } finally {
      if (pickAbortRef.current === controller) {
        pickAbortRef.current = null;
      }
      pickLockRef.current = false;
      if (mountedRef.current) {
        setPicking(false);
      }
    }
  }

  const removeAt = (index: number) => {
    if (formLocked) return;
    onChange(proofs.filter((_, i) => i !== index));
  };

  const colClass = isCompact ? 'w-1/3' : 'w-1/4';

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="body-strong" tabular>
          付款凭证（{proofs.length}/{maxCount}）
        </Text>
        {picking && !disabled ? (
          <Button variant="ghost" size="sm" label="取消选图" onPress={cancelPick} />
        ) : null}
      </View>

      {proofs.length === 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="选择付款凭证图片"
          disabled={formLocked}
          onPress={() => void pickAppend()}
          className={cn(
            'min-h-[120px] items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface-secondary px-4 py-6 active:opacity-75',
            formLocked && 'opacity-50',
          )}
        >
          <ImagePlus size={24} color={c.brandText} />
          <Text variant="body-strong" tone="brand">
            {picking ? '正在读取图片…' : '选择付款凭证'}
          </Text>
          <Text variant="caption" tone="secondary" tabular>
            JPG / PNG · 单张 ≤ 8 MiB · 1–{maxCount} 张
          </Text>
        </Pressable>
      ) : (
        <View className="-mx-1.5 flex-row flex-wrap">
          {proofs.map((item, idx) => (
            <View key={`${idx}-${item.slice(0, 24)}`} className={cn(colClass, 'mb-3 px-1.5')}>
              <View className="overflow-hidden rounded-xl border border-border bg-surface-secondary">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`预览第 ${idx + 1} 张凭证`}
                  onPress={() => setPreviewIndex(idx)}
                  className="relative aspect-square w-full active:opacity-85"
                >
                  <Image
                    accessibilityLabel={`付款凭证 ${idx + 1}`}
                    source={{ uri: proofUri(item) }}
                    className="h-full w-full"
                    resizeMode="cover"
                  />
                  <View className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 p-1">
                    <ZoomIn size={13} color={c.onNavy} />
                  </View>
                </Pressable>
                <View className="flex-row items-center border-t border-border bg-surface">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`替换第 ${idx + 1} 张凭证`}
                    disabled={formLocked}
                    onPress={() => void replaceAt(idx)}
                    className="min-h-[44px] flex-1 flex-row items-center justify-center gap-1 active:bg-surface-secondary"
                  >
                    <RefreshCw size={13} color={c.brandText} />
                    <Text
                      variant="caption"
                      tone="brand"
                      maxFontSizeMultiplier={1.3}
                      numberOfLines={1}
                      className="font-medium"
                    >
                      替换
                    </Text>
                  </Pressable>
                  <View className="h-5 w-[1px] bg-border" />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`删除第 ${idx + 1} 张凭证`}
                    disabled={formLocked}
                    onPress={() => removeAt(idx)}
                    className="min-h-[44px] min-w-[44px] items-center justify-center active:bg-surface-secondary"
                  >
                    <Trash2 size={14} color={c.dangerForeground} />
                  </Pressable>
                </View>
              </View>
            </View>
          ))}

          {remaining > 0 ? (
            <View className={cn(colClass, 'mb-3 px-1.5')}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="添加更多付款凭证"
                disabled={formLocked}
                onPress={() => void pickAppend()}
                className={cn(
                  'aspect-square items-center justify-center gap-1.5 rounded-xl border border-dashed border-border-strong bg-surface-secondary px-2 active:opacity-75',
                  formLocked && 'opacity-50',
                )}
              >
                <ImagePlus size={22} color={c.brandText} />
                <Text variant="caption" tone="brand" className="text-center font-medium">
                  {picking ? '读取中…' : '添加'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      )}

      <ProofPreviewModal
        visible={previewIndex !== null}
        items={previewItems}
        initialIndex={previewIndex ?? 0}
        onClose={() => setPreviewIndex(null)}
      />
    </View>
  );
}

export interface RemoteProofGalleryProps {
  proofIds: number[];
  title?: string;
}

export function RemoteProofGallery({ proofIds, title = '付款凭证' }: RemoteProofGalleryProps) {
  const c = useThemeColors();
  const { isCompact } = useBreakpoint();
  const version = useAuthStore((s) => s.sessionVersion);
  const [previewProofId, setPreviewProofId] = useState<number | null>(null);

  const queries = useQueries({
    queries: proofIds.map((id) => ({
      queryKey: ['settlement-proof', version, id] as const,
      queryFn: () => proof(id),
      staleTime: 5 * 60 * 1000,
      gcTime: 5 * 60 * 1000,
      retry: false,
    })),
  });

  const loadedItems = useMemo(() => {
    const list: { proofId: number; item: ProofPreviewItem }[] = [];
    proofIds.forEach((id, idx) => {
      const data = queries[idx]?.data;
      if (data?.proof) {
        list.push({
          proofId: id,
          item: {
            uri: proofUri(data.proof),
            title: `${title} ${idx + 1}`,
          },
        });
      }
    });
    return list;
  }, [proofIds, queries, title]);

  const previewIndex = useMemo(() => {
    if (previewProofId === null) return 0;
    const found = loadedItems.findIndex((entry) => entry.proofId === previewProofId);
    return found >= 0 ? found : 0;
  }, [loadedItems, previewProofId]);

  if (!proofIds.length) {
    return (
      <View className="gap-2">
        <Text variant="body-strong">{title}</Text>
        <Text variant="body-sm" tone="secondary">
          暂无凭证图片
        </Text>
      </View>
    );
  }

  const colClass = isCompact ? 'w-1/3' : 'w-1/4';

  return (
    <View className="gap-3">
      <Text variant="body-strong" tabular>
        {title}（{proofIds.length} 张）
      </Text>

      <View className="-mx-1.5 flex-row flex-wrap">
        {proofIds.map((id, idx) => {
          const q = queries[idx];
          if (!q) return null;

          if (q.isFetching && !q.data) {
            return (
              <View key={id} className={cn(colClass, 'mb-3 px-1.5')}>
                <View className="aspect-square items-center justify-center gap-1.5 rounded-xl border border-border bg-surface-secondary">
                  <ActivityIndicator color={c.brand} />
                  <Text variant="caption" tone="secondary">
                    加载中
                  </Text>
                </View>
              </View>
            );
          }

          if (q.error || !q.data?.proof) {
            return (
              <View key={id} className={cn(colClass, 'mb-3 px-1.5')}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`重新加载第 ${idx + 1} 张凭证`}
                  onPress={() => void q.refetch()}
                  className="aspect-square items-center justify-center gap-1.5 rounded-xl border border-danger-border bg-danger-subtle px-2 active:opacity-75"
                >
                  <RefreshCw size={18} color={c.dangerForeground} />
                  <Text variant="caption" tone="danger" className="text-center">
                    点击重试
                  </Text>
                </Pressable>
              </View>
            );
          }

          return (
            <View key={id} className={cn(colClass, 'mb-3 px-1.5')}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`放大查看第 ${idx + 1} 张凭证`}
                onPress={() => setPreviewProofId(id)}
                className="relative aspect-square overflow-hidden rounded-xl border border-border bg-surface-secondary active:opacity-85"
              >
                <Image
                  accessibilityLabel={`${title} ${idx + 1}`}
                  source={{ uri: proofUri(q.data.proof) }}
                  className="h-full w-full"
                  resizeMode="cover"
                />
                <View className="absolute bottom-1.5 right-1.5 rounded-md bg-black/60 p-1">
                  <ZoomIn size={13} color={c.onNavy} />
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>

      <ProofPreviewModal
        visible={previewProofId !== null && loadedItems.length > 0}
        items={loadedItems.map((entry) => entry.item)}
        initialIndex={previewIndex}
        onClose={() => setPreviewProofId(null)}
      />
    </View>
  );
}
