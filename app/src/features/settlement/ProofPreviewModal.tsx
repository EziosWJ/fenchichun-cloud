import React, { useMemo, useState } from 'react';
import { Image, Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { cn, Text } from '@/components/ui';

export interface ProofPreviewItem {
  uri: string;
  title?: string;
  subtitle?: string;
  headers?: Record<string, string>;
}

export interface ProofPreviewModalProps {
  visible: boolean;
  uri?: string;
  title?: string;
  subtitle?: string;
  items?: ProofPreviewItem[];
  initialIndex?: number;
  onClose: () => void;
}

export function ProofPreviewModal({
  visible,
  uri,
  title = '付款凭证',
  subtitle,
  items,
  initialIndex = 0,
  onClose,
}: ProofPreviewModalProps) {
  const reduceMotion = useReducedMotion();
  const c = useThemeColors();
  const { width, height } = useWindowDimensions();

  const gallery = useMemo<ProofPreviewItem[]>(() => {
    if (items && items.length > 0) return items;
    if (uri) return [{ uri, title, subtitle }];
    return [];
  }, [items, uri, title, subtitle]);

  const syncKey = `${visible ? 1 : 0}|${initialIndex}|${gallery.length}|${uri ?? ''}`;
  const [prevKey, setPrevKey] = useState(syncKey);
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(gallery.length - 1, 0)),
  );
  const [zoomedUri, setZoomedUri] = useState<string | null>(null);

  if (prevKey !== syncKey) {
    setPrevKey(syncKey);
    setIndex(Math.min(Math.max(initialIndex, 0), Math.max(gallery.length - 1, 0)));
    setZoomedUri(null);
  }

  const safeIndex = Math.min(Math.max(index, 0), Math.max(gallery.length - 1, 0));
  const current = gallery[safeIndex];
  const activeUri = current?.uri;
  const activeHeaders = current?.headers;
  const activeTitle = current?.title ?? title;
  const activeSubtitle = current?.subtitle ?? subtitle;
  const zoomed = Boolean(visible && activeUri && zoomedUri === activeUri);

  const handleClose = () => {
    setZoomedUri(null);
    onClose();
  };

  const goTo = (nextIndex: number) => {
    if (nextIndex < 0 || nextIndex >= gallery.length) return;
    setZoomedUri(null);
    setIndex(nextIndex);
  };

  const baseWidth = Math.max(width - 24, 240);
  const baseHeight = Math.max(height * (gallery.length > 1 ? 0.66 : 0.74), 280);
  const counterLabel = gallery.length > 1 ? `${safeIndex + 1} / ${gallery.length}` : '';
  const headerSubtitle = [counterLabel, activeSubtitle].filter(Boolean).join(' · ');

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-black/90">
        <View className="flex-row items-center justify-between gap-3 px-4 py-3">
          <View className="flex-1">
            <Text variant="body-strong" style={{ color: c.onNavy }} numberOfLines={1}>
              {activeTitle}
            </Text>
            {headerSubtitle ? (
              <Text
                variant="caption"
                tabular
                style={{ color: c.onNavySecondary }}
                numberOfLines={1}
              >
                {headerSubtitle}
              </Text>
            ) : null}
          </View>
          <View className="flex-row items-center gap-1">
            <Pressable
              onPress={() => setZoomedUri(zoomed ? null : (activeUri ?? null))}
              accessibilityRole="button"
              accessibilityLabel={zoomed ? '还原图片尺寸' : '放大查看图片'}
              className="min-h-[44px] min-w-[44px] flex-row items-center justify-center gap-1 rounded-xl px-2.5 active:bg-white/10"
            >
              {zoomed ? (
                <ZoomOut size={18} color={c.onNavy} />
              ) : (
                <ZoomIn size={18} color={c.onNavy} />
              )}
              <Text variant="body-sm" tabular style={{ color: c.onNavy }}>
                {zoomed ? '1×' : '2×'}
              </Text>
            </Pressable>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="关闭预览"
              className="min-h-[44px] min-w-[44px] items-center justify-center rounded-xl active:bg-white/10"
            >
              <X size={22} color={c.onNavy} />
            </Pressable>
          </View>
        </View>

        {activeUri ? (
          zoomed ? (
            <ScrollView
              className="flex-1"
              contentContainerClassName="items-center justify-center p-3"
              showsVerticalScrollIndicator
            >
              <ScrollView
                horizontal
                contentContainerClassName="items-center justify-center"
                showsHorizontalScrollIndicator
              >
                <Image
                  accessibilityLabel={activeTitle}
                  source={{ uri: activeUri, headers: activeHeaders }}
                  style={{ width: baseWidth * 2, height: baseHeight * 1.5 }}
                  resizeMode="contain"
                />
              </ScrollView>
            </ScrollView>
          ) : (
            <ScrollView
              className="flex-1"
              contentContainerClassName="flex-grow items-center justify-center p-3"
              maximumZoomScale={3}
              minimumZoomScale={1}
              centerContent
            >
              <Image
                accessibilityLabel={activeTitle}
                source={{ uri: activeUri, headers: activeHeaders }}
                style={{ width: baseWidth, height: baseHeight }}
                resizeMode="contain"
              />
            </ScrollView>
          )
        ) : null}

        {gallery.length > 1 ? (
          <View className="flex-row items-center justify-between gap-4 px-4 pb-3 pt-2">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="上一张"
              disabled={safeIndex === 0}
              onPress={() => goTo(safeIndex - 1)}
              className={cn(
                'min-h-[48px] flex-row items-center gap-1 rounded-xl px-4 active:bg-white/10',
                safeIndex === 0 && 'opacity-40',
              )}
            >
              <ChevronLeft size={20} color={c.onNavy} />
              <Text variant="body-sm" style={{ color: c.onNavy }}>
                上一张
              </Text>
            </Pressable>
            <Text variant="body-sm" tabular style={{ color: c.onNavySecondary }}>
              {safeIndex + 1} / {gallery.length}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="下一张"
              disabled={safeIndex >= gallery.length - 1}
              onPress={() => goTo(safeIndex + 1)}
              className={cn(
                'min-h-[48px] flex-row items-center gap-1 rounded-xl px-4 active:bg-white/10',
                safeIndex >= gallery.length - 1 && 'opacity-40',
              )}
            >
              <Text variant="body-sm" style={{ color: c.onNavy }}>
                下一张
              </Text>
              <ChevronRight size={20} color={c.onNavy} />
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
