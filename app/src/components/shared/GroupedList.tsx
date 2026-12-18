import React from 'react';
import { ActivityIndicator, FlatList, RefreshControl, View } from 'react-native';
import { useThemeColors } from '@/design-system';
import { cn, Separator, Text } from '@/components/ui';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/feedback';

export interface GroupedListProps<T> {
  data: readonly T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (info: { item: T; index: number }) => React.ReactNode;
  /** 首次加载态，展示匹配 RecordRow 的柔和 ListSkeleton */
  loading?: boolean;
  skeletonCount?: number;
  skeletonShowIcon?: boolean;
  /** 失败态文案；传值即展示 ErrorState */
  error?: string | null;
  errorTitle?: string;
  onRetry?: () => void;
  /** 下拉刷新 */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** 触底增量加载 */
  hasNextPage?: boolean;
  fetchingNextPage?: boolean;
  onEndReached?: () => void;
  /** 总数与量词（如 total={total} unit="趟" -> "共 12 趟" / "已加载 12 趟"） */
  total?: number;
  unit?: string;
  /** 可选顶部扩展内容（位于计数条之前） */
  listHeader?: React.ReactNode;
  /** 空态配置 */
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  /** 是否存在右下角 FAB，开启时底部自动预留 96px 避让留白 */
  hasFab?: boolean;
  contentPaddingTop?: number;
  contentPaddingBottom?: number;
}

/**
 * 方向 2 标准业务虚拟列表壳：
 * 统一封装连续浮影纯白大圆角卡片（首尾 rounded-t-2xl / rounded-b-2xl）、
 * 计数小条、下拉刷新、触底加载、空/错/骨架态与 FAB 底部避让。
 */
export function GroupedList<T>({
  data,
  keyExtractor,
  renderItem,
  loading = false,
  skeletonCount = 5,
  skeletonShowIcon = true,
  error,
  errorTitle = '加载失败',
  onRetry,
  refreshing = false,
  onRefresh,
  hasNextPage = false,
  fetchingNextPage = false,
  onEndReached,
  total,
  unit = '条',
  listHeader,
  emptyTitle = '暂无数据',
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  hasFab = false,
  contentPaddingTop = 12,
  contentPaddingBottom,
}: GroupedListProps<T>) {
  const colors = useThemeColors();

  if (loading) {
    return (
      <ListSkeleton
        count={skeletonCount}
        showIcon={skeletonShowIcon}
        showMetaBar={total !== undefined}
        className="pt-3"
      />
    );
  }

  if (error) {
    return (
      <View className="pt-3">
        <ErrorState title={errorTitle} message={error} onRetry={onRetry} />
      </View>
    );
  }

  const resolvedBottomPadding = contentPaddingBottom ?? (hasFab ? 96 : 32);
  const showCountBar = total !== undefined && data.length > 0;
  const resolvedTotal = total ?? data.length;

  return (
    <FlatList
      data={data}
      keyExtractor={keyExtractor}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        flexGrow: 1,
        paddingTop: contentPaddingTop,
        paddingBottom: resolvedBottomPadding,
      }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        ) : undefined
      }
      onEndReachedThreshold={0.35}
      onEndReached={() => {
        if (onEndReached && hasNextPage && !fetchingNextPage) {
          onEndReached();
        }
      }}
      ListHeaderComponent={
        listHeader || showCountBar ? (
          <View className="gap-2">
            {listHeader}
            {showCountBar ? (
              <View className="mb-2 flex-row items-center justify-between px-1">
                <Text variant="caption" tone="secondary" tabular>
                  共 {resolvedTotal} {unit}
                </Text>
                <Text variant="caption" tone="tertiary" tabular>
                  已加载 {data.length} {unit}
                </Text>
              </View>
            ) : null}
          </View>
        ) : undefined
      }
      ListEmptyComponent={
        <EmptyState
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={emptyActionLabel}
          onAction={onEmptyAction}
        />
      }
      ListFooterComponent={
        data.length > 0 && (fetchingNextPage || !hasNextPage) ? (
          <View className="items-center py-4">
            {fetchingNextPage ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : !hasNextPage ? (
              <Text variant="caption" tone="tertiary" tabular>
                已显示全部 {resolvedTotal} {unit}
              </Text>
            ) : null}
          </View>
        ) : undefined
      }
      renderItem={({ item, index }) => {
        const isFirst = index === 0;
        const isLast = index === data.length - 1;
        return (
          <View
            className={cn(
              'overflow-hidden bg-surface shadow-sm dark:border-x dark:border-border/60 dark:shadow-none',
              isFirst && 'rounded-t-2xl dark:border-t',
              isLast && 'rounded-b-2xl dark:border-b',
            )}
          >
            {!isFirst ? <Separator /> : null}
            {renderItem({ item, index })}
          </View>
        );
      }}
    />
  );
}
