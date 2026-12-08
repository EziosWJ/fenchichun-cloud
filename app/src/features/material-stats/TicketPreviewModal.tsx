import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Maximize2, Minimize2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '@/design-system';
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
    <View className="w-full max-w-[520px] self-center border border-paper-border bg-paper p-3">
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
        <View className="h-4" />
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
                    'flex-1 p-2',
                    fieldIndex > 0 && 'border-l border-paper-border',
                    isWeights && 'items-center',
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
          emphasize ? 'mt-1 text-center' : 'mt-0.5',
        )}
        maxFontSizeMultiplier={1.2}
      >
        {field.value}
      </Text>
    </>
  );
}

function DialogHeader({
  title,
  onClose,
  fullscreen,
  onToggleFullscreen,
  closeIconColor,
  toggleIconColor,
}: {
  title: string;
  onClose: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  closeIconColor: string;
  toggleIconColor: string;
}) {
  return (
    <View className="min-h-[52px] flex-row items-center gap-2 border-b border-border bg-surface px-3">
      <Text variant="title-sm" className="flex-1 font-semibold">
        {title}
      </Text>
      <Pressable
        onPress={onToggleFullscreen}
        accessibilityRole="button"
        accessibilityLabel={fullscreen ? '退出全屏' : '全屏查看'}
        hitSlop={6}
        className="h-10 w-10 items-center justify-center rounded-lg active:bg-surface-secondary"
      >
        {fullscreen ? (
          <Minimize2 size={19} color={toggleIconColor} />
        ) : (
          <Maximize2 size={19} color={toggleIconColor} />
        )}
      </Pressable>
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="关闭过磅单预览"
        hitSlop={6}
        className="h-10 w-10 items-center justify-center rounded-lg active:bg-surface-secondary"
      >
        <X size={20} color={closeIconColor} />
      </Pressable>
    </View>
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
  const [fullscreen, setFullscreen] = useState(false);

  const handleClose = () => {
    setFullscreen(false);
    onClose();
  };

  const query = useQuery({
    queryKey: ['ticket-print-sheet', siteCode, ticketNo],
    queryFn: () => fetchTicketPrintSheet(siteCode, ticketNo),
    enabled: visible && Boolean(siteCode) && Boolean(ticketNo),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const { data: sheet } = query;
  const missingIdentity = !siteCode || !ticketNo;

  const body = (
    <ScrollView
      className="flex-1"
      contentContainerClassName="p-4"
      showsVerticalScrollIndicator={false}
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
            onPress={() => void query.refetch()}
          />
        </View>
      ) : sheet ? (
        <PaperSheet sheet={sheet} />
      ) : null}
    </ScrollView>
  );

  const actions = sheet ? (
    <View
      className="flex-row gap-2 border-t border-border bg-surface px-3 py-2.5"
      style={{ paddingBottom: Math.max(insets.bottom, 10) }}
    >
      <Button label="关闭" variant="secondary" className="flex-1" onPress={handleClose} />
      <Button
        label={fullscreen ? '退出全屏' : '全屏查看'}
        variant="primary"
        className="flex-1"
        onPress={() => setFullscreen((value) => !value)}
      />
    </View>
  ) : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (fullscreen) setFullscreen(false);
        else handleClose();
      }}
    >
      {fullscreen ? (
        <View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
          <DialogHeader
            title="过磅单预览"
            onClose={handleClose}
            fullscreen
            onToggleFullscreen={() => setFullscreen(false)}
            closeIconColor={colors.foreground}
            toggleIconColor={colors.foregroundSecondary}
          />
          {body}
          {actions}
        </View>
      ) : (
        <View className="flex-1 items-center justify-center bg-black/50 px-4">
          <Pressable
            className="absolute inset-0"
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="关闭过磅单预览"
          />
          <View
            className="w-full max-w-[358px] overflow-hidden rounded-2xl bg-background"
            style={{ maxHeight: '82%' }}
          >
            <DialogHeader
              title="过磅单预览"
              onClose={handleClose}
              fullscreen={false}
              onToggleFullscreen={() => setFullscreen(true)}
              closeIconColor={colors.foreground}
              toggleIconColor={colors.foregroundSecondary}
            />
            {body}
            {actions}
          </View>
        </View>
      )}
    </Modal>
  );
}
