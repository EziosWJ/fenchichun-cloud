import React, { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X, ZoomIn, ZoomOut } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';

export interface ProofPreviewModalProps {
  visible: boolean;
  uri?: string;
  title?: string;
  subtitle?: string;
  onClose: () => void;
}

export function ProofPreviewModal({
  visible,
  uri,
  title = '付款截图',
  subtitle,
  onClose,
}: ProofPreviewModalProps) {
  const reduceMotion = useReducedMotion();
  const c = useThemeColors();
  const { width, height } = useWindowDimensions();
  const [zoomedUri, setZoomedUri] = useState<string | null>(null);
  const zoomed = Boolean(visible && uri && zoomedUri === uri);

  const handleClose = () => {
    setZoomedUri(null);
    onClose();
  };

  const baseWidth = Math.max(width - 24, 240);
  const baseHeight = Math.max(height * 0.74, 320);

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
              {title}
            </Text>
            {subtitle ? (
              <Text variant="caption" tabular style={{ color: c.onNavySecondary }} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View className="flex-row items-center gap-1">
            <Pressable
              onPress={() => setZoomedUri(zoomed ? null : (uri ?? null))}
              accessibilityRole="button"
              accessibilityLabel={zoomed ? '还原截图尺寸' : '放大查看截图'}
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

        {uri ? (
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
                  accessibilityLabel={title}
                  source={{ uri }}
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
                accessibilityLabel={title}
                source={{ uri }}
                style={{ width: baseWidth, height: baseHeight }}
                resizeMode="contain"
              />
            </ScrollView>
          )
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}
