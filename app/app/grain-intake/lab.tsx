import React, { useMemo, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Trash2 } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import {
  Button,
  Input,
  SegmentedControl,
  Separator,
  type SegmentedOption,
} from '@/components/ui';
import {
  BottomSheetModal,
  DetailHero,
  FloatingActionButton,
  FloatingActionDock,
  FormChoiceRow,
  FormInputRow,
  FormRow,
  GroupedList,
  HeroFormStage,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchableSelect,
  SearchBar,
  SectionCard,
  StatusBadge,
  type FormChoiceOption,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ConfirmDialog, OfflineBanner, toast } from '@/components/feedback';
import { fmtDateTime } from '@/features/finance/format';
import { DeductionPreview } from '@/features/grain-intake/DeductionPreview';
import {
  createInspection,
  fetchGrainTrips,
  fetchTripDefaults,
  fetchUnlinkedInspections,
  formatGrainStageLabel,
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
import { useFormErrorScroll } from '@/hooks/useFormErrorScroll';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

type LabTab = 'trips' | 'unlinked';

const TAB_OPTIONS: readonly SegmentedOption<LabTab>[] = [
  { value: 'trips', label: '流转单化验' },
  { value: 'unlinked', label: '未绑定独立化验单' },
];

const CONCLUSION_OPTIONS: readonly FormChoiceOption<'accept' | 'reject'>[] = [
  { value: 'accept', label: '接收', tone: 'success' },
  { value: 'reject', label: '拒收', tone: 'danger' },
];

const PAGE_SIZE = 20;

export default function GrainLabWorkbenchScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();

  const [tab, setTab] = useState<LabTab>('trips');
  const [keyword, setKeyword] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [targetTrip, setTargetTrip] = useState<GrainTrip | null>(null);

  const [voidTarget, setVoidTarget] = useState<LabInspection | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const tripsQuery = useInfiniteQuery({
    queryKey: ['app-lab-trips', keyword],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      fetchGrainTrips({
        page: pageParam,
        pageSize: PAGE_SIZE,
        keyword,
        method: 'lab',
        order: 'inspection_first',
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.items.length, 0);
      return loaded < lastPage.total ? allPages.length + 1 : undefined;
    },
    enabled: !formOpen && tab === 'trips',
  });

  const unlinkedQuery = useQuery({
    queryKey: ['app-lab-unlinked-list', keyword],
    queryFn: () => fetchUnlinkedInspections({ keyword }),
    enabled: !formOpen && tab === 'unlinked',
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['app-lab-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-lab-unlinked-list'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
    void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail'] });
  };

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

  if (formOpen) {
    return (
      <LabInspectionFormView
        key={targetTrip ? `trip-${targetTrip.id}` : 'standalone'}
        targetTrip={targetTrip}
        isOffline={isOffline}
        onClose={() => {
          setFormOpen(false);
          setTargetTrip(null);
        }}
        onSaved={() => {
          setFormOpen(false);
          setTargetTrip(null);
          invalidateAll();
        }}
      />
    );
  }

  const tripItems = tripsQuery.data?.pages.flatMap((p) => p.items) ?? [];
  const tripTotal = tripsQuery.data?.pages[0]?.total ?? 0;
  const unlinkedItems = unlinkedQuery.data?.items ?? [];
  const unlinkedTotal = unlinkedQuery.data?.total ?? unlinkedItems.length;

  const renderTripRow = ({ item: trip }: { item: GrainTrip }) => {
    const hasInsp = Boolean(trip.inspectionId || trip.effectiveInspectionId);
    const mainKey = trip.mainStage || trip.stage || 'in_progress';
    const badge = hasInsp
      ? {
          label: trip.inspectionConclusion === 'reject' ? '已化验·拒收' : '已化验·接收',
          tone: (trip.inspectionConclusion === 'reject' ? 'danger' : 'success') as
            | 'danger'
            | 'success',
        }
      : { label: '待化验', tone: 'warning' as const };

    const canRecord = !hasInsp && !trip.exitedAt && !trip.cancelledAt;

    return (
      <RecordRow
        icon={FlaskConical}
        iconColor={
          hasInsp
            ? trip.inspectionConclusion === 'reject'
              ? colors.danger
              : colors.success
            : colors.moduleSite
        }
        title={trip.plate}
        badge={badge}
        subtitle={`${trip.materialName || trip.materialCode} · ${trip.partyName || '未核实供应商'}`}
        meta={`${trip.number} · ${trip.siteCode} · ${formatGrainStageLabel(mainKey, trip.inspectionMethod)}`}
        metaRight={fmtDateTime(trip.createdAt)}
        footer={
          canRecord ? (
            <View className="flex-row pt-0.5">
              <Button
                size="sm"
                variant="tonal"
                className="rounded-full"
                textClassName="text-brand-text"
                disabled={isOffline}
                onPress={() => {
                  setTargetTrip(trip);
                  setFormOpen(true);
                }}
              >
                录入化验
              </Button>
            </View>
          ) : undefined
        }
        onPress={() => router.push(`/grain-intake/trips/${trip.id}` as Href)}
      />
    );
  };

  const renderUnlinkedRow = ({ item: ins }: { item: LabInspection }) => (
    <RecordRow
      icon={FlaskConical}
      iconColor={ins.conclusion === 'accept' ? colors.success : colors.danger}
      title={ins.plate}
      badge={{
        label: ins.conclusion === 'accept' ? '接收' : '拒收',
        tone: ins.conclusion === 'accept' ? 'success' : 'danger',
      }}
      primaryValue={ins.moisture ? `${ins.moisture}%` : undefined}
      subtitle={`${ins.materialName || ins.materialCode} · ${ins.partyName || '未填供应商'}`}
      meta={`${ins.number} · 容量 ${ins.bulkDensity || '-'} g/L`}
      metaRight={fmtDateTime(ins.confirmedAt || ins.createdAt || '')}
      showChevron={false}
      footer={
        <View className="flex-row pt-0.5">
          <Button
            size="sm"
            variant="tonal"
            className="rounded-full"
            leftIcon={<Trash2 size={13} color={colors.dangerForeground} />}
            textClassName="text-danger-foreground"
            disabled={isOffline}
            onPress={() => {
              setVoidReason('');
              setVoidTarget(ins);
            }}
          >
            作废
          </Button>
        </View>
      }
    />
  );

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="原粮化验"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-1.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜车牌、流转单号、化验单号"
          />
          <SegmentedControl
            variant="navy"
            options={TAB_OPTIONS}
            value={tab}
            onChange={setTab}
          />
        </View>
      }
      floatingAction={
        <FloatingActionButton
          label="独立录化验"
          disabled={isOffline}
          onPress={() => {
            setTargetTrip(null);
            setFormOpen(true);
          }}
        />
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {tab === 'trips' ? (
        <GroupedList
          data={tripItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderTripRow}
          loading={tripsQuery.isLoading}
          error={
            tripsQuery.isError
              ? tripsQuery.error instanceof Error
                ? tripsQuery.error.message
                : '请稍后重试'
              : null
          }
          errorTitle="加载化验流转单失败"
          onRetry={() => void tripsQuery.refetch()}
          refreshing={tripsQuery.isRefetching && !tripsQuery.isFetchingNextPage}
          onRefresh={() => void tripsQuery.refetch()}
          hasNextPage={tripsQuery.hasNextPage}
          fetchingNextPage={tripsQuery.isFetchingNextPage}
          onEndReached={() => void tripsQuery.fetchNextPage()}
          total={tripTotal}
          unit="车"
          emptyTitle="暂无需要化验的流转单"
          emptyActionLabel={keyword ? '清空搜索' : undefined}
          onEmptyAction={keyword ? () => setKeyword('') : undefined}
          hasFab
        />
      ) : (
        <GroupedList
          data={unlinkedItems}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderUnlinkedRow}
          loading={unlinkedQuery.isLoading}
          error={
            unlinkedQuery.isError
              ? unlinkedQuery.error instanceof Error
                ? unlinkedQuery.error.message
                : '请稍后重试'
              : null
          }
          errorTitle="加载独立化验单失败"
          onRetry={() => void unlinkedQuery.refetch()}
          refreshing={unlinkedQuery.isRefetching}
          onRefresh={() => void unlinkedQuery.refetch()}
          total={unlinkedTotal}
          unit="张"
          emptyTitle="暂无未绑定流转单的化验单"
          emptyActionLabel={keyword ? '清空搜索' : undefined}
          onEmptyAction={keyword ? () => setKeyword('') : undefined}
          hasFab
        />
      )}

      <BottomSheetModal
        visible={voidTarget !== null}
        title={`作废化验单 ${voidTarget?.number ?? ''}`}
        onClose={() => setVoidTarget(null)}
        footer={
          <View className="flex-row gap-3">
            <Button
              label="取消"
              variant="tonal"
              size="sm"
              className="flex-1 rounded-full"
              disabled={voidMutation.isPending}
              onPress={() => setVoidTarget(null)}
            />
            <Button
              label="确认作废"
              variant="destructive"
              size="sm"
              className="flex-[1.5] rounded-full"
              disabled={!voidReason.trim() || voidMutation.isPending}
              loading={voidMutation.isPending}
              onPress={() => voidMutation.mutate()}
            />
          </View>
        }
      >
        <View className="pb-2">
          <Input
            label="作废原因 *"
            placeholder="请填写作废原因"
            value={voidReason}
            onChangeText={setVoidReason}
            multiline
            clearable
          />
        </View>
      </BottomSheetModal>
    </ScreenScaffold>
  );
}

type LabFieldKey = 'site' | 'plate' | 'material' | 'moisture' | 'bulkDensity' | 'reason';

function LabInspectionFormView({
  targetTrip,
  isOffline,
  onClose,
  onSaved,
}: {
  targetTrip: GrainTrip | null;
  isOffline: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const { registerSection, registerField, scrollToFirstError } = useFormErrorScroll(scrollRef);

  const isStandalone = targetTrip === null;

  const [siteDraft, setSiteDraft] = useState<string | undefined>();
  const [plate, setPlate] = useState('');
  const [materialCode, setMaterialCode] = useState('');
  const [partyCode, setPartyCode] = useState('');
  const [moisture, setMoisture] = useState('');
  const [bulkDensity, setBulkDensity] = useState('');
  const [conclusion, setConclusion] = useState<'accept' | 'reject'>('accept');
  const [reason, setReason] = useState('');
  const [remark, setRemark] = useState('');
  const [touched, setTouched] = useState<Partial<Record<LabFieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const defaultsQuery = useQuery({
    queryKey: ['app-grain-trip-defaults'],
    queryFn: fetchTripDefaults,
    enabled: isStandalone,
  });
  const sitesQuery = useQuery({
    queryKey: ['wb-sites'],
    queryFn: fetchWeighbridgeSites,
    enabled: isStandalone,
  });
  const materialsQuery = useQuery({
    queryKey: ['wb-materials'],
    queryFn: fetchWeighbridgeMaterials,
    enabled: isStandalone,
  });
  const partiesQuery = useQuery({
    queryKey: ['wb-parties'],
    queryFn: fetchWeighbridgeParties,
    enabled: isStandalone,
  });

  const siteCode = siteDraft ?? defaultsQuery.data?.siteCode ?? '';

  const siteOptions = useMemo<SelectOption<string>[]>(
    () =>
      (sitesQuery.data ?? [])
        .filter((s) => s.enabled)
        .map((s) => ({
          value: s.code,
          label: s.name,
          subtitle: s.code,
          keywords: [s.name, s.code],
        })),
    [sitesQuery.data],
  );

  const materialOptions = useMemo<SelectOption<string>[]>(
    () =>
      (materialsQuery.data ?? [])
        .filter((m) => m.enabled && m.inspectionMethod !== 'visual')
        .map((m) => ({
          value: m.code,
          label: m.name,
          subtitle: m.code,
          keywords: [m.name, m.code],
        })),
    [materialsQuery.data],
  );

  const partyOptions = useMemo<SelectOption<string>[]>(
    () =>
      (partiesQuery.data ?? [])
        .filter((p) => p.enabled && p.isSupplier !== false)
        .map((p) => ({
          value: p.code,
          label: p.name,
          subtitle: p.code,
          keywords: [p.name, p.code],
        })),
    [partiesQuery.data],
  );

  const selectedSite = (sitesQuery.data ?? []).find((s) => s.code === siteCode);
  const selectedMaterial = (materialsQuery.data ?? []).find((m) => m.code === materialCode);
  const selectedParty = (partiesQuery.data ?? []).find((p) => p.code === partyCode);

  const dirty =
    (isStandalone &&
      (siteDraft !== undefined ||
        plate.trim() !== '' ||
        materialCode !== '' ||
        partyCode !== '')) ||
    moisture !== '' ||
    bulkDensity !== '' ||
    conclusion !== 'accept' ||
    reason.trim() !== '' ||
    remark.trim() !== '';

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: onClose,
  });

  const metricValidation = validateLabMetrics(moisture, bulkDensity);

  const fieldErrors = useMemo<Partial<Record<LabFieldKey, string>>>(() => {
    const next: Partial<Record<LabFieldKey, string>> = {};
    if (isStandalone) {
      if (!siteCode.trim()) next.site = '请选择厂区';
      if (!plate.trim()) next.plate = '请输入车牌号';
      if (!materialCode.trim()) next.material = '请选择化验粮种';
    }
    if (!moisture.trim()) {
      next.moisture = '请输入水分（%）';
    } else if (metricValidation.moistureError) {
      next.moisture = metricValidation.moistureError;
    }
    if (!bulkDensity.trim()) {
      next.bulkDensity = '请输入容量（g/L）';
    } else if (metricValidation.bulkDensityError) {
      next.bulkDensity = metricValidation.bulkDensityError;
    }
    if (conclusion === 'reject' && !reason.trim()) {
      next.reason = '请填写拒收原因';
    }
    return next;
  }, [
    isStandalone,
    siteCode,
    plate,
    materialCode,
    moisture,
    bulkDensity,
    metricValidation.moistureError,
    metricValidation.bulkDensityError,
    conclusion,
    reason,
  ]);

  const visibleError = (key: LabFieldKey) =>
    submitted || touched[key] ? fieldErrors[key] : undefined;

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
      toast.success('化验结果已生效', res.number);
      onSaved();
    },
    onError: (err: Error) => toast.error('提交化验失败', err.message),
  });

  const handleSubmit = () => {
    setSubmitted(true);
    const errorKeys = Object.keys(fieldErrors) as LabFieldKey[];
    if (errorKeys.length > 0) {
      scrollToFirstError(errorKeys);
      toast.warning('请完善必填项', fieldErrors[errorKeys[0]!] ?? '请检查表单输入');
      return;
    }
    createMutation.mutate();
  };

  const formBody = (
    <View className="-mt-4 gap-3">
      {isStandalone ? (
        <SectionCard contentPadding="none" onLayout={registerSection('meta')}>
          <SearchableSelect
            title="选择化验粮种"
            placeholder="请选择化验粮种"
            searchPlaceholder="搜索粮种名称或编码"
            options={materialOptions}
            value={materialCode || undefined}
            loading={materialsQuery.isLoading}
            error={visibleError('material')}
            onChange={(val) => {
              setMaterialCode(val ?? '');
              setTouched((prev) => ({ ...prev, material: true }));
            }}
            renderTrigger={({ open }) => (
              <FormRow
                label="化验粮种"
                required
                value={selectedMaterial?.name || materialCode || undefined}
                placeholder="请选择"
                error={visibleError('material')}
                onLayout={registerField('material', 'meta')}
                onPress={open}
              />
            )}
          />

          <Separator />

          <SearchableSelect
            title="选择供应商"
            placeholder="待核实（选填）"
            searchPlaceholder="搜索供应商名称或编码"
            options={partyOptions}
            value={partyCode || undefined}
            loading={partiesQuery.isLoading}
            clearable
            onChange={(val) => setPartyCode(val ?? '')}
            renderTrigger={({ open }) => (
              <FormRow
                label="供应商"
                value={selectedParty?.name || partyCode || undefined}
                placeholder="待核实（选填）"
                onPress={open}
              />
            )}
          />
        </SectionCard>
      ) : null}

      <SectionCard contentPadding="none" onLayout={registerSection('metrics')}>
        <FormInputRow
          label="水分（%）"
          required
          keyboardType="decimal-pad"
          placeholder="0 - 100，例如 14.50"
          value={moisture}
          onChangeText={(text) => setMoisture(sanitizeDecimalInput(text))}
          onBlur={() => setTouched((prev) => ({ ...prev, moisture: true }))}
          error={visibleError('moisture')}
          onLayout={registerField('moisture', 'metrics')}
          className="tabular-nums"
        />

        <Separator />

        <FormInputRow
          label="容量（g/L）"
          required
          keyboardType="decimal-pad"
          placeholder="大于 0，例如 750"
          value={bulkDensity}
          onChangeText={(text) => setBulkDensity(sanitizeDecimalInput(text))}
          onBlur={() => setTouched((prev) => ({ ...prev, bulkDensity: true }))}
          error={visibleError('bulkDensity')}
          onLayout={registerField('bulkDensity', 'metrics')}
          className="tabular-nums"
        />

        <Separator />

        <FormChoiceRow
          label="检验结论"
          required
          options={CONCLUSION_OPTIONS}
          value={conclusion}
          onChange={setConclusion}
        />

        {conclusion === 'reject' ? (
          <>
            <Separator />
            <FormInputRow
              label="拒收原因"
              required
              placeholder="请填写拒收原因"
              value={reason}
              onChangeText={setReason}
              onBlur={() => setTouched((prev) => ({ ...prev, reason: true }))}
              error={visibleError('reason')}
              onLayout={registerField('reason', 'metrics')}
              multiline
            />
          </>
        ) : null}

        <Separator />

        <FormInputRow
          label="备注"
          placeholder="选填"
          value={remark}
          onChangeText={setRemark}
          multiline
        />
      </SectionCard>

      <DeductionPreview
        materialCode={targetTrip?.materialCode ?? materialCode}
        moisture={moisture}
        enabled={conclusion === 'accept'}
      />
    </View>
  );

  return (
    <ScreenScaffold
      branded
      scroll
      scrollRef={scrollRef}
      maxWidth="form"
      footerStyle="dock"
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title={targetTrip ? '录入化验结果' : '独立化验录入'}
          onBack={requestLeave}
        />
      }
      footer={
        <FloatingActionDock
          primary={{
            label: '确认提交并生效',
            icon: 'check',
            loading: createMutation.isPending,
            disabled: isOffline || createMutation.isPending,
            onPress: handleSubmit,
          }}
        />
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {isStandalone ? (
        <SearchableSelect
          title="选择厂区"
          placeholder="请选择厂区"
          searchPlaceholder="搜索厂区名称或编码"
          options={siteOptions}
          value={siteCode || undefined}
          loading={sitesQuery.isLoading}
          error={visibleError('site')}
          onChange={(val) => {
            setSiteDraft(val ?? '');
            setTouched((prev) => ({ ...prev, site: true }));
          }}
          renderTrigger={({ open: openSite }) => (
            <>
              <HeroFormStage
                label="车牌号"
                required
                value={plate}
                onChangeText={setPlate}
                onBlur={() => setTouched((prev) => ({ ...prev, plate: true }))}
                placeholder="晋K·88219"
                autoCapitalize="characters"
                error={visibleError('plate')}
                onLayout={registerField('plate')}
                pill={{
                  label: '厂区',
                  value: selectedSite?.name || siteCode,
                  placeholder: '请选择厂区',
                  onPress: openSite,
                  error: visibleError('site'),
                }}
              />
              {formBody}
            </>
          )}
        />
      ) : (
        <>
          <DetailHero
            eyebrow={`${targetTrip.number} · ${targetTrip.siteCode}`}
            title={targetTrip.plate}
            statusSlot={
              <StatusBadge
                variant="frosted"
                label={targetTrip.materialName || targetTrip.materialCode}
                tone="info"
              />
            }
            metrics={[
              { label: '送货物料', value: targetTrip.materialName || targetTrip.materialCode },
              { label: '供应商', value: targetTrip.partyName || '待核实' },
            ]}
          />
          {formBody}
        </>
      )}

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
