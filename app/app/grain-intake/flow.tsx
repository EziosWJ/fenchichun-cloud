import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SearchBar,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import { fetchGrainTrips, formatGrainStageLabel, getGrainStageTone } from '@/features/grain-intake/api';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type TripScope = 'active' | 'all';

const SCOPE_OPTIONS: SegmentedOption<TripScope>[] = [
  { value: 'active', label: '在场流转中' },
  { value: 'all', label: '全部记录' },
];

export default function GrainIntakeFlowScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();

  const [scope, setScope] = useState<TripScope>('active');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['app-grain-trips', page, keyword],
    queryFn: () => fetchGrainTrips({ page, pageSize: 20, keyword }),
  });

  const rawItems = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const total = query.data?.total ?? 0;

  const items = useMemo(() => {
    if (scope === 'all') return rawItems;
    return rawItems.filter((t) => !t.exitedAt);
  }, [rawItems, scope]);

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="原粮入厂流转"
        subtitle="点击流转单查看化验、磅单、出门证与执行卸粮/开证"
        onBack={() => router.back()}
      />

      <SearchBar
        value={keyword}
        onChangeText={(text) => {
          setKeyword(text);
          setPage(1);
        }}
        placeholder="搜车牌、流转单号、供应商..."
        className="mb-3"
      />

      <SegmentedControl
        variant="brand"
        options={SCOPE_OPTIONS}
        value={scope}
        onChange={setScope}
        className="mb-4"
      />

      {query.isLoading ? (
        <LoadingState message="正在加载原粮流转单..." />
      ) : query.isError ? (
        <ErrorState
          title="加载流转单失败"
          message={query.error instanceof Error ? query.error.message : '请检查网络后重试'}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={scope === 'active' ? '当前暂无在场流转单' : '暂无匹配的流转单'}
          description={
            scope === 'active'
              ? '可以切换到“全部记录”查看历史已出厂流转单。'
              : '换个车牌号或单号试试。'
          }
        />
      ) : (
        <View className="gap-4 pb-6">
          <SectionHeader
            title="流转单列表"
            description={`本页 ${items.length} 车 · 总计 ${total} 趟`}
          />
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {items.map((trip, idx) => {
              const stageLabel = formatGrainStageLabel(
                trip.stage || (trip.exitedAt ? 'exited' : ''),
                trip.inspectionMethod,
              );
              const tone = getGrainStageTone(trip.stage || '', trip.exitedAt);
              return (
                <React.Fragment key={trip.id}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => router.push(`/grain-intake/trips/${trip.id}` as Href)}
                    accessibilityRole="button"
                    className="p-4 gap-2 active:bg-surface-secondary"
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-1 flex-row items-center gap-2">
                        <Text variant="title-sm" tabular>
                          {trip.plate}
                        </Text>
                        <StatusBadge label={stageLabel} tone={tone} />
                      </View>
                      <ChevronRight size={16} color={colors.foregroundTertiary} />
                    </View>
                    <Text variant="body-sm" className="font-medium">
                      {trip.materialName || trip.materialCode} · {trip.partyName || '未核实供应商'}
                    </Text>
                    <View className="flex-row items-center justify-between">
                      <Text variant="caption" tone="secondary" tabular>
                        {trip.number} · {trip.siteCode} · {trip.inspectionMethod === 'visual' ? '目测' : '化验'}
                        {trip.unloadingLocation ? ` · ${trip.unloadingLocation}` : ''}
                      </Text>
                      <Text variant="caption" tone="tertiary" tabular>
                        {fmtDateTime(trip.createdAt)}
                      </Text>
                    </View>
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>

          {total > 20 ? (
            <View className="flex-row items-center justify-between">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
              >
                上一页
              </Button>
              <Text variant="caption" tone="secondary" tabular>
                第 {page} 页 · 共 {Math.max(1, Math.ceil(total / 20))} 页
              </Text>
              <Button
                size="sm"
                variant="outline"
                disabled={page * 20 >= total}
                onPress={() => setPage((p) => p + 1)}
              >
                下一页
              </Button>
            </View>
          ) : null}
        </View>
      )}
    </ScreenScaffold>
  );
}
