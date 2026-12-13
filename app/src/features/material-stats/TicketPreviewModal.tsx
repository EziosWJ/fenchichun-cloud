import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBreakpoint, useThemeColors } from '@/design-system';
import { Button, cn, Text } from '@/components/ui';
import { normalizeApiError } from '@/services/api';
import { fetchTicketPrintSheet } from './api';
import type { TicketPrintField, TicketPrintSheet } from './types';

export interface TicketPreviewModalProps {
  visible: boolean;
  siteCode: string;
  ticketNo: string;
  onClose: () => void;
}

function PaperSheet({ sheet }: { sheet: TicketPrintSheet }) {
  return (
    <View className="w-full max-w-[1024px] self-center border border-paper-border bg-paper p-3">
      <Text
        variant="title-sm"
        tone="paper"
        className="text-center font-bold"
        maxFontSizeMultiplier={1.2}
      >
        {sheet.title}
      </Text>
      {sheet.marks.length > 0 ? (
        <Text
          variant="caption"
          tone="paper"
          className="mt-1 text-right font-semibold"
          maxFontSizeMultiplier={1.2}
        >
          {sheet.marks.join(' · ')}
        </Text>
      ) : (
        null
      )}

      <View className="mt-1 border border-paper-border">
        {sheet.rows.map((row, rowIndex) => {
          const isWeights =
            row.length === 3 && row.some((field) => field.label.startsWith('净重'));
          return (
            <View
              key={`row-${rowIndex}`}
              className={cn('flex-row', rowIndex > 0 && 'border-t border-paper-border')}
            >
              {row.map((field, fieldIndex) => (
                <View
                  key={`${field.label}-${fieldIndex}`}
                  className={cn(
                    'flex-1 flex-row items-center justify-center gap-1 px-2 py-1',
                    fieldIndex > 0 && 'border-l border-paper-border',
                  )}
                >
                  <PaperField field={field} emphasize={isWeights} />
                </View>
              ))}
            </View>
          );
        })}
      </View>

      <View className="mt-2 flex-row items-center justify-between gap-3">
        <Text
          variant="caption"
          tone="paper"
          className="flex-1"
          maxFontSizeMultiplier={1.2}
        >
          电子预览 · 内容与厂端最终单据一致
        </Text>
        <Text variant="caption" tone="paper" maxFontSizeMultiplier={1.2}>
          1/1
        </Text>
      </View>
    </View>
  );
}

function PaperField({ field, emphasize }: { field: TicketPrintField; emphasize: boolean }) {
  return (
    <>
      <Text variant="caption" tone="paper" maxFontSizeMultiplier={1.2}>
        {field.label}：
      </Text>
      <Text
        variant={emphasize ? 'title-sm' : 'body-sm'}
        tone="paper"
        tabular
        className={cn(
          'font-semibold',
          emphasize ? 'shrink text-center' : 'flex-1',
        )}
        maxFontSizeMultiplier={1.2}
      >
        {field.value}
      </Text>
    </>
  );
}

export function TicketPreviewModal({
  visible,
  siteCode,
  ticketNo,
  onClose,
}: TicketPreviewModalProps) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width, height, isCompact } = useBreakpoint();
  const [bounds, setBounds] = useState({ width, height });
  const rotate = isCompact && height > width;
  const safeWidth = bounds.width - insets.left - insets.right;
  const safeHeight = bounds.height - insets.top - insets.bottom;

  const query = useQuery({
    queryKey: ['ticket-print-sheet', siteCode, ticketNo],
    queryFn: () => fetchTicketPrintSheet(siteCode, ticketNo),
    enabled: visible && Boolean(siteCode) && Boolean(ticketNo),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const { data: sheet } = query;
  const missingIdentity = !siteCode || !ticketNo;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="flex-1 items-center justify-center bg-background"
        onLayout={({ nativeEvent: { layout } }) => setBounds(layout)}
        style={{
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        }}
      >
        <Pressable className="absolute inset-0" accessible={false} onPress={onClose} />
        {/* 旋转只改变绘制方向，布局尺寸需按弹窗实际安全区交换。 */}
        <View
          className="shrink-0"
          style={{
            width: rotate ? safeHeight : safeWidth,
            height: rotate ? safeWidth : safeHeight,
            transform: rotate ? [{ rotate: '90deg' }] : undefined,
          }}
        >
          <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
            <Pressable
              className="grow items-center justify-center p-2"
              accessibilityRole="button"
              accessibilityHint="点击关闭过磅单预览"
              onPress={onClose}
            >
              {missingIdentity ? (
                <View className="items-center justify-center gap-3 py-16">
                  <Text variant="body" className="text-center font-semibold">
                    缺少单据厂区信息
                  </Text>
                  <Text variant="body-sm" tone="secondary" className="text-center">
                    请刷新列表后重试。
                  </Text>
                </View>
              ) : query.isLoading ? (
                <View className="items-center justify-center gap-3 py-16">
                  <ActivityIndicator color={colors.brandText} />
                  <Text variant="body-sm" tone="secondary">
                    正在读取过磅单…
                  </Text>
                </View>
              ) : query.isError ? (
                <View className="items-center justify-center gap-3 py-16">
                  <Text variant="body" className="text-center font-semibold">
                    过磅单读取失败
                  </Text>
                  <Text variant="body-sm" tone="secondary" className="text-center">
                    {normalizeApiError(query.error).message}
                  </Text>
                  <Button
                    label="重新加载"
                    variant="secondary"
                    size="sm"
                    onPress={(event) => {
                      event.stopPropagation();
                      void query.refetch();
                    }}
                  />
                </View>
              ) : sheet ? (
                <PaperSheet sheet={sheet} />
              ) : null}
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
