import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ChevronRight, Plus } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SearchBar,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import {
  fetchGrainTrips,
  formatGrainStageLabel,
  getGrainStageTone,
} from '@/features/grain-intake/api';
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

const QUICK_FILTERS: { value: QuickFilter; label: string }[] = [
  { value: '', label: '全部在途' },
  { value: 'pending_inspection', label: '待检验' },
  { value: 'pending_unload', label: '待卸粮' },
  { value: 'pending_ticket', label: '待绑磅单' },
  { value: 'ready', label: '待开证' },
  { value: 'ready_to_exit', label: '待放行' },
  { value: 'exited', label: '已出厂' },
  { value: 'cancelled', label: '已作废' },
];

function FactPill({ label, done, danger }: { label: string; done: boolean; danger?: boolean }) {
  const cls = danger
    ? 'border-danger-border bg-danger-subtle'
    : done
      ? 'border-success-border bg-success-subtle'
      : 'border-border bg-surface-secondary';
  const tone = danger ? 'danger' : done ? 'success' : 'tertiary';
  return (
    <View className={`rounded-md border px-2 py-0.5 ${cls}`}>
      <Text variant="caption" tone={tone}>
        {label}
      </Text>
    </View>
  );
}

function renderProgress(trip: GrainTrip) {
  const inspDone = trip.inspectionMethod === 'visual' ? trip.visualConclusion !== '' : Boolean(trip.effectiveInspectionId);
  const inspReject = trip.effectiveConclusion === 'reject';
  const unloadDone = Boolean(trip.unloadedAt);
  const ticketDone = Boolean(trip.ticketId);
  const exitDone = Boolean(trip.exitedAt);
  const readyToExit = trip.mainStage === 'ready_to_exit';
  return (
    <View className="flex-row flex-wrap gap-1.5">
      <FactPill
        label={inspReject ? '检验拒收' : inspDone ? '已检验' : trip.inspectionMethod === 'visual' ? '待目测' : '待化验'}
        done={inspDone}
        danger={inspReject}
      />
      <FactPill label={unloadDone ? '已卸粮' : '待卸粮'} done={unloadDone} />
      <FactPill label={ticketDone ? '已绑磅单' : '待磅单'} done={ticketDone} />
      <FactPill label={exitDone ? '已出厂' : readyToExit ? '待放行' : '待开证'} done={exitDone || readyToExit} />
    </View>
  );
}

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
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['app-grain-trips', page, keyword, stage],
    queryFn: () =>
      fetchGrainTrips({
        page,
        pageSize: 20,
        keyword,
        ...(stage ? { stage } : {}),
      }),
  });

  const items = useMemo(() => query.data?.items ?? [], [query.data?.items]);
  const total = query.data?.total ?? 0;

  return (
    <ScreenScaffold
      scroll
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="原粮入厂流转"
        onBack={() => safeBack(router)}
        rightSlot={
          canCreateTrip ? (
            <Button
              size="sm"
              variant="primary"
              onPress={() => router.push('/grain-intake/register' as Href)}
            >
              <View className="flex-row items-center gap-1">
                <Plus size={14} color={colors.brandForeground} />
                <Text variant="caption" className="font-semibold text-brand-foreground">
                  新建登记
                </Text>
              </View>
            </Button>
          ) : null
        }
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

      <View className="mb-4 flex-row flex-wrap gap-2">
        {QUICK_FILTERS.map((opt) => {
          const active = stage === opt.value;
          return (
            <Pressable
              key={opt.value || 'active'}
              onPress={() => {
                setStage(opt.value);
                setPage(1);
              }}
              className={`rounded-full border px-3 py-1.5 ${
                active ? 'border-brand bg-brand' : 'border-border bg-surface'
              }`}
            >
              <Text
                variant="caption"
                className={active ? 'font-semibold text-brand-foreground' : 'text-foreground'}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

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
          title="暂无符合条件的流转单"
          description="可点击右上角“新建登记”，或切换筛选条件查看。"
        />
      ) : (
        <View className="gap-4 pb-6">
          <SectionHeader
            title="流转单列表"
            action={
              <View className="flex-row items-center gap-1.5">
                <View className="rounded-full bg-surface-secondary px-2 py-0.5">
                  <Text variant="caption" tone="secondary" tabular>
                    本页 {items.length} 车
                  </Text>
                </View>
                <View className="rounded-full bg-brand-subtle px-2 py-0.5">
                  <Text variant="caption" tone="brand" tabular>
                    总计 {total} 趟
                  </Text>
                </View>
              </View>
            }
          />
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {items.map((trip, idx) => {
              const mainKey = trip.mainStage || trip.stage || (trip.exitedAt ? 'exited' : 'in_progress');
              const stageLabel = formatGrainStageLabel(mainKey, trip.inspectionMethod);
              const tone = getGrainStageTone(mainKey, trip.exitedAt);
              return (
                <React.Fragment key={trip.id}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => router.push(`/grain-intake/trips/${trip.id}` as Href)}
                    accessibilityRole="button"
                    className="gap-2 p-4 active:bg-surface-secondary"
                  >
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-1 flex-row items-center gap-2">
                        <Text variant="title-sm" tabular>
                          {trip.plate}
                        </Text>
                        <StatusBadge label={stageLabel} tone={tone} />
                        {(trip.warnings?.length ?? 0) > 0 ? (
                          <AlertTriangle size={14} color={colors.warningForeground} />
                        ) : null}
                      </View>
                      <ChevronRight size={16} color={colors.foregroundTertiary} />
                    </View>
                    <Text variant="body-sm" className="font-medium">
                      {trip.materialName || trip.materialCode} · {trip.partyName || '未核实供应商'}
                    </Text>
                    {renderProgress(trip)}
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
