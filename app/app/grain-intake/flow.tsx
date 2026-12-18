import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Wheat } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import {
  FilterBar,
  FilterOptionGroup,
  FilterSheet,
  FloatingActionButton,
  GroupedList,
  PageHeader,
  RecordRow,
  resolveDrawerFilterLabel,
  ScreenScaffold,
  SearchBar,
  StepDots,
  type FilterChipOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import {
  fetchGrainTrips,
  formatGrainStageLabel,
  getGrainStageTone,
} from '@/features/grain-intake/api';
import { buildGrainTripSteps, getGrainTripAlertBadge } from '@/features/grain-intake/display';
import type { GrainTrip } from '@/features/grain-intake/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { canAccessModule } from '@/services/permissions';
import { useAuthStore } from '@/stores/auth';

type QuickFilter =
  | ''
  | 'pending_inspection'
  | 'pending_unload'
  | 'pending_ticket'
  | 'ready'
  | 'ready_to_exit'
  | 'exited'
  | 'cancelled';

/** 顶栏常驻的 4 个高频主 Tab（永不截断），其余细分环节统一收口至右侧筛选抽屉 */
const PRIMARY_TABS: readonly FilterChipOption<QuickFilter>[] = [
  { value: '', label: '全部在途' },
  { value: 'pending_inspection', label: '待检验' },
  { value: 'pending_unload', label: '待卸粮' },
  { value: 'exited', label: '已出厂' },
];

const ALL_STAGE_OPTIONS: readonly FilterChipOption<QuickFilter>[] = [
  { value: '', label: '全部在途' },
  { value: 'pending_inspection', label: '待检验' },
  { value: 'pending_unload', label: '待卸粮' },
  { value: 'pending_ticket', label: '待绑磅单' },
  { value: 'ready', label: '待开证' },
  { value: 'ready_to_exit', label: '待放行' },
  { value: 'exited', label: '已出厂' },
  { value: 'cancelled', label: '已作废' },
];

const PRIMARY_TAB_VALUES = new Set<QuickFilter>(PRIMARY_TABS.map((t) => t.value));
const PAGE_SIZE = 20;

export default function GrainIntakeFlowScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const canCreateTrip = canAccessModule(user, permissions, {
    requiredPermissions: ['grain-intake:trip-edit'],
  });

  const [stage, setStage] = useState<QuickFilter>('');
  const [keyword, setKeyword] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const query = useInfiniteQuery({
    queryKey: ['app-grain-trips', keyword, stage],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchGrainTrips({
        page: pageParam,
        pageSize: PAGE_SIZE,
        keyword,
        ...(stage ? { stage } : {}),
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
  });

  const items = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data],
  );
  const total = query.data?.pages[0]?.total ?? 0;
  const extraStageLabel = resolveDrawerFilterLabel(stage, PRIMARY_TAB_VALUES, ALL_STAGE_OPTIONS);

  const renderTripRow = ({ item: trip }: { item: GrainTrip }) => {
    const mainKey = trip.mainStage || trip.stage || (trip.exitedAt ? 'exited' : 'in_progress');
    const stageLabel = formatGrainStageLabel(mainKey, trip.inspectionMethod);
    const tone = getGrainStageTone(mainKey, trip.exitedAt);
    const alertBadge = getGrainTripAlertBadge(trip);

    const metaParts = [
      trip.number,
      trip.siteCode,
      trip.inspectionMethod === 'visual' ? '目测' : '化验',
      trip.unloadingLocation || undefined,
    ].filter(Boolean);

    return (
      <RecordRow
        icon={Wheat}
        iconColor={colors.moduleSite}
        title={trip.plate}
        badge={{ label: stageLabel, tone }}
        alertBadge={alertBadge}
        subtitle={`${trip.materialName || trip.materialCode} · ${trip.partyName || '未核实供应商'}`}
        footer={<StepDots items={buildGrainTripSteps(trip)} />}
        meta={metaParts.join(' · ')}
        metaRight={fmtDateTime(trip.createdAt)}
        onPress={() => router.push(`/grain-intake/trips/${trip.id}` as Href)}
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
          title="原粮入厂流转"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-0.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜车牌、流转单号、供应商"
          />
          <FilterBar
            tone="navy"
            options={PRIMARY_TABS}
            value={stage}
            onChange={setStage}
            onOpenFilterSheet={() => setFilterSheetOpen(true)}
            filterButtonLabel={extraStageLabel}
          />
        </View>
      }
      floatingAction={
        canCreateTrip ? (
          <FloatingActionButton
            label="新建登记"
            onPress={() => router.push('/grain-intake/register' as Href)}
          />
        ) : undefined
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <GroupedList
        data={items}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderTripRow}
        loading={query.isLoading}
        error={
          query.isError
            ? query.error instanceof Error
              ? query.error.message
              : '请检查网络后重试'
            : null
        }
        errorTitle="加载流转单失败"
        onRetry={() => void query.refetch()}
        refreshing={query.isRefetching && !query.isFetchingNextPage}
        onRefresh={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchingNextPage={query.isFetchingNextPage}
        onEndReached={() => void query.fetchNextPage()}
        total={total}
        unit="趟"
        emptyTitle="暂无流转单"
        emptyActionLabel={keyword || stage ? '重置筛选' : undefined}
        onEmptyAction={
          keyword || stage
            ? () => {
                setKeyword('');
                setStage('');
              }
            : undefined
        }
        hasFab={canCreateTrip}
      />

      <FilterSheet
        visible={filterSheetOpen}
        title="按业务环节筛选"
        onClose={() => setFilterSheetOpen(false)}
      >
        <FilterOptionGroup
          options={ALL_STAGE_OPTIONS}
          value={stage}
          onChange={(val) => {
            setStage(val);
            setFilterSheetOpen(false);
          }}
        />
      </FilterSheet>
    </ScreenScaffold>
  );
}
