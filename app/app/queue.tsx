import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FlaskConical, ShieldAlert, ShieldCheck, Wheat } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import {
  FilterBar,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchBar,
  StepDots,
  type FilterChipOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import {
  fetchGrainTrips,
  formatGrainStageLabel,
  getGrainStageTone,
} from '@/features/grain-intake/api';
import { buildGrainTripSteps, getGrainTripAlertBadge } from '@/features/grain-intake/display';
import type { GrainTrip } from '@/features/grain-intake/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useAuthStore } from '@/stores/auth';

type GuardStageFilter = '' | 'permit_approved' | 'rejected';

const GUARD_FILTER_OPTIONS: readonly FilterChipOption<GuardStageFilter>[] = [
  { value: '', label: '全部待核验' },
  { value: 'permit_approved', label: '出门证放行' },
  { value: 'rejected', label: '拒收退厂' },
];

const PAGE_SIZE = 20;

export default function QueueScreen() {
  const { queue } = useLocalSearchParams<{ queue: string }>();
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const allowed = useAuthStore((s) => s.user?.moduleIds?.includes('grain-intake-' + queue));

  const [keyword, setKeyword] = useState('');
  const [guardStage, setGuardStage] = useState<GuardStageFilter>('');

  const isGuard = queue === 'guard';
  const isLab = queue === 'lab';
  const title = isGuard ? '待出厂核验' : isLab ? '待化验' : '待卸粮确认';

  const q = useInfiniteQuery({
    queryKey: ['app-grain-trips', queue, keyword, isGuard ? guardStage : ''],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchGrainTrips({
        queue,
        page: pageParam,
        pageSize: PAGE_SIZE,
        keyword,
        ...(isGuard && guardStage ? { stage: guardStage } : {}),
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: Boolean(allowed),
    staleTime: 0,
  });

  const items = useMemo(
    () => q.data?.pages.flatMap((page) => page.items) ?? [],
    [q.data],
  );
  const total = q.data?.pages[0]?.total ?? 0;

  const renderTripRow = ({ item: t }: { item: GrainTrip }) => {
    const isRejected = t.stage === 'rejected';
    const mainKey = t.mainStage || t.stage || (t.exitedAt ? 'exited' : 'in_progress');
    const badge = isGuard
      ? isRejected
        ? { label: '拒收退厂', tone: 'danger' as const }
        : { label: '出门证已开具', tone: 'success' as const }
      : {
          label: formatGrainStageLabel(mainKey, t.inspectionMethod),
          tone: getGrainStageTone(mainKey, t.exitedAt),
        };

    const alertBadge = isGuard ? undefined : getGrainTripAlertBadge(t);
    const subtitleParts = [t.materialName || t.materialCode, t.partyName].filter(Boolean);
    const metaParts = [t.number, t.siteCode].filter(Boolean);

    const rowIcon = isGuard
      ? isRejected
        ? ShieldAlert
        : ShieldCheck
      : isLab
        ? FlaskConical
        : Wheat;

    const rowIconColor = isGuard && isRejected ? colors.danger : colors.moduleSite;

    return (
      <RecordRow
        icon={rowIcon}
        iconColor={rowIconColor}
        title={t.plate}
        badge={badge}
        alertBadge={alertBadge}
        subtitle={subtitleParts.length > 0 ? subtitleParts.join(' · ') : undefined}
        footer={!isGuard ? <StepDots items={buildGrainTripSteps(t)} /> : undefined}
        meta={metaParts.length > 0 ? metaParts.join(' · ') : undefined}
        metaRight={t.createdAt ? fmtDateTime(t.createdAt) : undefined}
        onPress={() =>
          router.push(
            (isGuard
              ? `/grain-intake/exit-check?trip=${t.id}${isRejected ? '&rejected=1' : ''}`
              : `/grain-intake/trips/${t.id}`) as Href,
          )
        }
      />
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title={title}
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        allowed ? (
          <View className="gap-2 pb-1">
            <SearchBar
              appearance="navy"
              value={keyword}
              onChangeText={setKeyword}
              placeholder="搜车牌、流转单号、供应商"
            />
            {isGuard ? (
              <FilterBar
                tone="navy"
                options={GUARD_FILTER_OPTIONS}
                value={guardStage}
                onChange={setGuardStage}
              />
            ) : null}
          </View>
        ) : undefined
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {!allowed ? (
        <View className="pt-6">
          <EmptyState title="无访问权限" />
        </View>
      ) : (
        <GroupedList
          data={items}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderTripRow}
          loading={q.isLoading}
          error={
            q.isError
              ? q.error instanceof Error
                ? q.error.message
                : '请检查网络后重试'
              : null
          }
          errorTitle="加载待办失败"
          onRetry={() => void q.refetch()}
          refreshing={q.isRefetching && !q.isFetchingNextPage}
          onRefresh={() => void q.refetch()}
          hasNextPage={q.hasNextPage}
          fetchingNextPage={q.isFetchingNextPage}
          onEndReached={() => void q.fetchNextPage()}
          total={total}
          unit="趟"
          emptyTitle="暂无待办"
          emptyActionLabel={keyword || (isGuard && guardStage) ? '重置筛选' : undefined}
          onEmptyAction={
            keyword || (isGuard && guardStage)
              ? () => {
                  setKeyword('');
                  setGuardStage('');
                }
              : undefined
          }
        />
      )}
    </ScreenScaffold>
  );
}
