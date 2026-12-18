import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FlaskConical, Plus } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, SegmentedControl, type SegmentedOption, Separator, Text } from '@/components/ui';
import {
  BottomSheetModal,
  PageHeader,
  ScreenScaffold,
  SearchBar,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import { DeductionPreview } from '@/features/grain-intake/DeductionPreview';
import {
  createInspection,
  fetchGrainTrips,
  fetchTripDefaults,
  fetchUnlinkedInspections,
  formatGrainStageLabel,
  getGrainStageTone,
  sanitizeDecimalInput,
  validateLabMetrics,
  voidInspection,
} from '@/features/grain-intake/api';
import type { GrainTrip, LabInspection } from '@/features/grain-intake/types';
import {
  fetchWeighbridgeMaterials,
  fetchWeighbridgeParties,
  fetchWeighbridgeSites,
} from '@/features/weighbridge/api';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type LabTab = 'trips' | 'unlinked';

const TAB_OPTIONS: SegmentedOption<LabTab>[] = [
  { value: 'trips', label: '流转单化验' },
  { value: 'unlinked', label: '未绑定独立化验单' },
];

export default function GrainLabWorkbenchScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const [tab, setTab] = useState<LabTab>('trips');
  const [keyword, setKeyword] = useState('');

  // 录入化验弹窗（trip 不为空时为流转单录入，为空时为独立录入）
  const [formOpen, setFormOpen] = useState(false);
  const [targetTrip, setTargetTrip] = useState<GrainTrip | null>(null);
  const [siteDraft, setSiteDraft] = useState<string | undefined>();
  const [plate, setPlate] = useState('');
  const [materialCode, setMaterialCode] = useState('');
  const [partyCode, setPartyCode] = useState('');
  const [moisture, setMoisture] = useState('');
  const [bulkDensity, setBulkDensity] = useState('');
  const [conclusion, setConclusion] = useState<'accept' | 'reject'>('accept');
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [picker, setPicker] = useState<'site' | 'material' | 'party' | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');

  // 作废独立化验单
  const [voidTarget, setVoidTarget] = useState<LabInspection | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const tripsQuery = useQuery({
    queryKey: ['app-lab-trips', keyword],
    queryFn: () =>
      fetchGrainTrips({
        page: 1,
        pageSize: 30,
        keyword,
        method: 'lab',
        order: 'inspection_first',
      }),
    enabled: tab === 'trips',
  });

  const unlinkedQuery = useQuery({
    queryKey: ['app-lab-unlinked-list', keyword],
    queryFn: () => fetchUnlinkedInspections({ keyword }),
    enabled: tab === 'unlinked',
  });

  const defaultsQuery = useQuery({
    queryKey: ['app-grain-trip-defaults'],
    queryFn: fetchTripDefaults,
    enabled: formOpen && targetTrip === null,
  });
  const sitesQuery = useQuery({
    queryKey: ['wb-sites'],
    queryFn: fetchWeighbridgeSites,
    enabled: formOpen && targetTrip === null,
  });
  const materialsQuery = useQuery({
    queryKey: ['wb-materials'],
    queryFn: fetchWeighbridgeMaterials,
    enabled: formOpen && targetTrip === null,
  });
  const partiesQuery = useQuery({
    queryKey: ['wb-parties'],
    queryFn: fetchWeighbridgeParties,
    enabled: formOpen && targetTrip === null,
  });

  const siteCode = siteDraft ?? defaultsQuery.data?.siteCode ?? '';

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-lab-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-lab-unlinked-list'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail'] });
  };

  const openForTrip = (trip: GrainTrip) => {
    setTargetTrip(trip);
    setMoisture('');
    setBulkDensity('');
    setConclusion('accept');
    setReason('');
    setRemark('');
    setFormOpen(true);
  };

  const openStandalone = () => {
    setTargetTrip(null);
    setSiteDraft(undefined);
    setPlate('');
    setMaterialCode('');
    setPartyCode('');
    setMoisture('');
    setBulkDensity('');
    setConclusion('accept');
    setReason('');
    setRemark('');
    setFormOpen(true);
  };

  const createMutation = useMutation({
    mutationFn: () => {
      if (targetTrip) {
        return createInspection({
          tripId: targetTrip.id,
          moisture: moisture.trim(),
          bulkDensity: bulkDensity.trim(),
          conclusion,
          reason: conclusion === 'reject' ? reason.trim() : '',
          remark: remark.trim(),
        });
      }
      return createInspection({
        tripId: null,
        siteCode: siteCode.trim(),
        plate: plate.trim().toUpperCase(),
        materialCode: materialCode.trim(),
        partyCode: partyCode.trim(),
        moisture: moisture.trim(),
        bulkDensity: bulkDensity.trim(),
        conclusion,
        reason: conclusion === 'reject' ? reason.trim() : '',
        remark: remark.trim(),
      });
    },
    onSuccess: (res) => {
      setFormOpen(false);
      toast.success('化验结果已生效', res.number);
      invalidateAll();
    },
    onError: (err: Error) => toast.error('提交化验失败', err.message),
  });

  const voidMutation = useMutation({
    mutationFn: () => voidInspection(voidTarget!.id, voidTarget!.version, voidReason.trim()),
    onSuccess: () => {
      setVoidTarget(null);
      setVoidReason('');
      toast.success('化验单已作废');
      invalidateAll();
    },
    onError: (err: Error) => toast.error('作废失败', err.message),
  });

  const siteName = useMemo(
    () => sitesQuery.data?.find((s) => s.code === siteCode)?.name || siteCode || '请选择厂区',
    [sitesQuery.data, siteCode],
  );
  const materialName = useMemo(
    () => materialsQuery.data?.find((m) => m.code === materialCode)?.name || materialCode || '请选择化验粮种',
    [materialsQuery.data, materialCode],
  );
  const partyName = useMemo(
    () => partiesQuery.data?.find((p) => p.code === partyCode)?.name || (partyCode || '待核实（选填）'),
    [partiesQuery.data, partyCode],
  );

  const pickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (picker === 'site') {
      return (sitesQuery.data ?? [])
        .filter((s) => s.enabled && (!q || s.name.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)))
        .map((s) => ({ code: s.code, label: `${s.name}（${s.code}）` }));
    }
    if (picker === 'material') {
      return (materialsQuery.data ?? [])
        .filter(
          (m) =>
            m.enabled &&
            m.inspectionMethod !== 'visual' &&
            (!q || m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)),
        )
        .map((m) => ({ code: m.code, label: m.name }));
    }
    if (picker === 'party') {
      return (partiesQuery.data ?? [])
        .filter(
          (p) =>
            p.enabled &&
            p.isSupplier !== false &&
            (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)),
        )
        .map((p) => ({ code: p.code, label: p.name }));
    }
    return [];
  }, [picker, pickerSearch, sitesQuery.data, materialsQuery.data, partiesQuery.data]);

  const activeQuery = tab === 'trips' ? tripsQuery : unlinkedQuery;
  const tripItems = tripsQuery.data?.items ?? [];
  const unlinkedItems = unlinkedQuery.data?.items ?? [];

  const metricValidation = validateLabMetrics(moisture, bulkDensity);
  const canSubmitForm =
    metricValidation.valid &&
    (conclusion !== 'reject' || Boolean(reason.trim())) &&
    (targetTrip !== null || Boolean(siteCode.trim() && plate.trim() && materialCode.trim())) &&
    !createMutation.isPending;

  return (
    <ScreenScaffold
      scroll
      refreshing={activeQuery.isRefetching}
      onRefresh={() => void activeQuery.refetch()}
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <PageHeader
        title="原粮化验"
        onBack={() => safeBack(router)}
        rightSlot={
          <Button size="sm" variant="primary" disabled={isOffline} onPress={openStandalone}>
            <View className="flex-row items-center gap-1">
              <Plus size={14} color={colors.brandForeground} />
              <Text variant="caption" className="font-semibold text-brand-foreground">
                独立录化验
              </Text>
            </View>
          </Button>
        }
      />

      <SearchBar
        value={keyword}
        onChangeText={setKeyword}
        placeholder="搜车牌、流转单号、化验单号..."
        className="mb-3"
      />

      <SegmentedControl
        variant="brand"
        options={TAB_OPTIONS}
        value={tab}
        onChange={setTab}
        className="mb-4"
      />

      {activeQuery.isLoading ? (
        <LoadingState message="正在加载化验列表..." />
      ) : activeQuery.isError ? (
        <ErrorState
          title="加载失败"
          message={activeQuery.error instanceof Error ? activeQuery.error.message : '请稍后重试'}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : tab === 'trips' ? (
        tripItems.length === 0 ? (
          <EmptyState
            title="暂无需要化验的流转单"
            description="车辆未建流转单时，可直接点击右上角“独立录化验”。"
          />
        ) : (
          <View className="gap-3 pb-6">
            <SectionHeader
              title="待化验流转单"
              action={
                <View className="rounded-full bg-warning-subtle px-2 py-0.5">
                  <Text variant="caption" tone="warning" tabular>
                    共 {tripItems.length} 车
                  </Text>
                </View>
              }
            />
            <View className="overflow-hidden rounded-2xl border border-border bg-surface">
              {tripItems.map((trip, idx) => {
                const hasInsp = Boolean(trip.inspectionId || trip.effectiveInspectionId);
                const mainKey = trip.mainStage || trip.stage || 'in_progress';
                return (
                  <React.Fragment key={trip.id}>
                    {idx > 0 ? <Separator /> : null}
                    <View className="gap-2 p-4">
                      <Pressable
                        onPress={() => router.push(`/grain-intake/trips/${trip.id}` as Href)}
                        accessibilityRole="button"
                        className="gap-2 active:opacity-80"
                      >
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-1 flex-row items-center gap-2">
                            <Text variant="title-sm" tabular>{trip.plate}</Text>
                            {hasInsp ? (
                              <StatusBadge
                                label={trip.inspectionConclusion === 'reject' ? '已化验·拒收' : '已化验·接收'}
                                tone={trip.inspectionConclusion === 'reject' ? 'danger' : 'success'}
                              />
                            ) : (
                              <StatusBadge label="待化验" tone="warning" />
                            )}
                            <StatusBadge
                              label={formatGrainStageLabel(mainKey, trip.inspectionMethod)}
                              tone={getGrainStageTone(mainKey, trip.exitedAt)}
                            />
                          </View>
                          <ChevronRight size={16} color={colors.foregroundTertiary} />
                        </View>
                        <Text variant="body-sm" className="font-medium">
                          {trip.materialName || trip.materialCode} · {trip.partyName || '未核实供应商'}
                        </Text>
                      </Pressable>
                      <View className="flex-row items-center justify-between">
                        <Text variant="caption" tone="secondary" tabular>
                          {trip.number} · {trip.siteCode} · {fmtDateTime(trip.createdAt)}
                        </Text>
                        {!hasInsp && !trip.exitedAt && !trip.cancelledAt ? (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={isOffline}
                            onPress={() => openForTrip(trip)}
                          >
                            录入化验
                          </Button>
                        ) : null}
                      </View>
                    </View>
                  </React.Fragment>
                );
              })}
            </View>
          </View>
        )
      ) : unlinkedItems.length === 0 ? (
        <EmptyState
          title="暂无未绑定流转单的化验单"
          description="点击右上角“独立录化验”可在流转单登记前提前录入化验结果。"
        />
      ) : (
        <View className="gap-3 pb-6">
          <SectionHeader
            title="未绑定独立化验单"
            action={
              <View className="rounded-full bg-surface-secondary px-2 py-0.5">
                <Text variant="caption" tone="secondary" tabular>
                  共 {unlinkedItems.length} 张
                </Text>
              </View>
            }
          />
          <View className="overflow-hidden rounded-2xl border border-border bg-surface">
            {unlinkedItems.map((ins, idx) => (
              <React.Fragment key={ins.id}>
                {idx > 0 ? <Separator /> : null}
                <View className="gap-2 p-4">
                  <View className="flex-row items-center justify-between gap-2">
                    <View className="flex-row items-center gap-2">
                      <FlaskConical size={16} color={colors.brandForeground} />
                      <Text variant="title-sm" tabular>{ins.plate}</Text>
                      <StatusBadge
                        label={ins.conclusion === 'accept' ? '接收' : '拒收'}
                        tone={ins.conclusion === 'accept' ? 'success' : 'danger'}
                      />
                    </View>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={isOffline}
                      onPress={() => {
                        setVoidReason('');
                        setVoidTarget(ins);
                      }}
                    >
                      作废
                    </Button>
                  </View>
                  <Text variant="body-sm">
                    {ins.materialName || ins.materialCode} · {ins.partyName || '未填供应商'}
                  </Text>
                  <Text variant="caption" tone="secondary" tabular>
                    {ins.number} · 水分 {ins.moisture}% · 容量 {ins.bulkDensity} g/L · {fmtDateTime(ins.confirmedAt || ins.createdAt || '')}
                  </Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </View>
      )}

      {/* 录入化验弹窗 */}
      <BottomSheetModal
        visible={formOpen}
        title={targetTrip ? `录入化验 · ${targetTrip.plate}` : '独立录入化验单'}
        onClose={() => setFormOpen(false)}
      >
        <View className="gap-3 pb-4">
          {targetTrip ? (
            <View className="rounded-xl border border-border bg-surface-secondary p-3">
              <Text variant="body-sm" className="font-semibold">
                {targetTrip.number} · {targetTrip.materialName}
              </Text>
              <Text variant="caption" tone="secondary">
                厂区 {targetTrip.siteCode} · 供应商 {targetTrip.partyName || '待核实'}
              </Text>
            </View>
          ) : (
            <>
              <View className="gap-1">
                <Text variant="caption" tone="secondary">厂区 *</Text>
                <Pressable
                  onPress={() => {
                    setPickerSearch('');
                    setPicker('site');
                  }}
                  className="rounded-xl border border-border bg-surface-secondary px-3 py-2.5"
                >
                  <Text variant="body-sm">{siteName}</Text>
                </Pressable>
              </View>
              <Input
                label="车牌号 *"
                placeholder="例如：晋A12345"
                autoCapitalize="characters"
                value={plate}
                onChangeText={setPlate}
              />
              <View className="gap-1">
                <Text variant="caption" tone="secondary">粮种 *</Text>
                <Pressable
                  onPress={() => {
                    setPickerSearch('');
                    setPicker('material');
                  }}
                  className="rounded-xl border border-border bg-surface-secondary px-3 py-2.5"
                >
                  <Text variant="body-sm">{materialName}</Text>
                </Pressable>
              </View>
              <View className="gap-1">
                <Text variant="caption" tone="secondary">供应商（选填）</Text>
                <Pressable
                  onPress={() => {
                    setPickerSearch('');
                    setPicker('party');
                  }}
                  className="rounded-xl border border-border bg-surface-secondary px-3 py-2.5"
                >
                  <Text variant="body-sm">{partyName}</Text>
                </Pressable>
              </View>
            </>
          )}

          <Input
            label="水分（%）*"
            keyboardType="decimal-pad"
            placeholder="0 - 100，例如 14.50"
            value={moisture}
            error={metricValidation.moistureError}
            onChangeText={(text) => setMoisture(sanitizeDecimalInput(text))}
          />
          <DeductionPreview
            materialCode={targetTrip?.materialCode ?? materialCode}
            moisture={moisture}
            enabled={conclusion === 'accept'}
          />
          <Input
            label="容量（g/L）*"
            keyboardType="decimal-pad"
            placeholder="大于 0，例如 750"
            value={bulkDensity}
            error={metricValidation.bulkDensityError}
            onChangeText={(text) => setBulkDensity(sanitizeDecimalInput(text))}
          />

          <View className="flex-row gap-2">
            <Button
              size="sm"
              className="flex-1"
              variant={conclusion === 'accept' ? 'primary' : 'outline'}
              onPress={() => setConclusion('accept')}
            >
              接收
            </Button>
            <Button
              size="sm"
              className="flex-1"
              variant={conclusion === 'reject' ? 'destructive' : 'outline'}
              onPress={() => setConclusion('reject')}
            >
              拒收
            </Button>
          </View>

          {conclusion === 'reject' ? (
            <Input
              label="拒收原因 *"
              placeholder="请填写拒收原因"
              value={reason}
              onChangeText={setReason}
            />
          ) : null}
          <Input label="备注（选填）" placeholder="补充说明" value={remark} onChangeText={setRemark} />

          <Button
            variant="primary"
            disabled={!canSubmitForm}
            loading={createMutation.isPending}
            onPress={() => createMutation.mutate()}
          >
            确认提交并生效
          </Button>
        </View>
      </BottomSheetModal>

      {/* 选择器 */}
      <BottomSheetModal
        visible={picker !== null}
        title={picker === 'site' ? '选择厂区' : picker === 'material' ? '选择粮种' : '选择供应商'}
        onClose={() => setPicker(null)}
      >
        <View className="gap-3 pb-4">
          <Input placeholder="输入关键词筛选..." value={pickerSearch} onChangeText={setPickerSearch} />
          <View className="overflow-hidden rounded-xl border border-border bg-surface">
            {pickerItems.length === 0 ? (
              <View className="p-4">
                <Text variant="body-sm" tone="tertiary">暂无匹配选项</Text>
              </View>
            ) : (
              pickerItems.slice(0, 40).map((item, idx) => (
                <React.Fragment key={item.code}>
                  {idx > 0 ? <Separator /> : null}
                  <Pressable
                    onPress={() => {
                      if (picker === 'site') setSiteDraft(item.code);
                      if (picker === 'material') setMaterialCode(item.code);
                      if (picker === 'party') setPartyCode(item.code);
                      setPicker(null);
                    }}
                    className="p-3.5 active:bg-surface-secondary"
                  >
                    <Text variant="body-sm">{item.label}</Text>
                  </Pressable>
                </React.Fragment>
              ))
            )}
          </View>
        </View>
      </BottomSheetModal>

      {/* 作废独立化验单弹窗 */}
      <BottomSheetModal
        visible={voidTarget !== null}
        title={`作废化验单 ${voidTarget?.number ?? ''}`}
        onClose={() => setVoidTarget(null)}
      >
        <View className="gap-3 pb-4">
          <Input placeholder="请填写作废原因" value={voidReason} onChangeText={setVoidReason} />
          <Button
            variant="destructive"
            disabled={!voidReason.trim()}
            loading={voidMutation.isPending}
            onPress={() => voidMutation.mutate()}
          >
            确认作废
          </Button>
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}
