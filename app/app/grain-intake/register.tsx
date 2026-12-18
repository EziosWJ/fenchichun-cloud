import React, { useMemo, useRef, useState } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Separator } from '@/components/ui';
import {
  FloatingActionDock,
  FormInputRow,
  FormRow,
  FormSection,
  FormSwitchRow,
  HeroFormStage,
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SectionCard,
  type SelectOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { generateIdempotencyKey } from '@/services/api';
import {
  fetchGrainTripDetail,
  fetchTripDefaults,
  fetchUnlinkedInspections,
  saveGrainTrip,
} from '@/features/grain-intake/api';
import {
  fetchWeighbridgeMaterials,
  fetchWeighbridgeParties,
  fetchWeighbridgeSites,
} from '@/features/weighbridge/api';
import { useFormErrorScroll } from '@/hooks/useFormErrorScroll';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';

type RegisterFieldKey = 'site' | 'plate' | 'material';

export default function GrainTripRegisterScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ tripId?: string }>();
  const editTripId = Number(params.tripId ?? 0);
  const isEdit = Number.isFinite(editTripId) && editTripId > 0;
  const reqIdRef = useRef('');
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const { registerSection, registerField, scrollToFirstError } = useFormErrorScroll(scrollRef);

  const [siteDraft, setSiteDraft] = useState<string | undefined>();
  const [plateDraft, setPlateDraft] = useState<string | undefined>();
  const [materialDraft, setMaterialDraft] = useState<string | undefined>();
  const [partyDraft, setPartyDraft] = useState<string | undefined>();
  const [driverDraft, setDriverDraft] = useState<string | undefined>();
  const [phoneDraft, setPhoneDraft] = useState<string | undefined>();
  const [contractDraft, setContractDraft] = useState<string | undefined>();
  const [remarkDraft, setRemarkDraft] = useState<string | undefined>();
  const [bindUnlinked, setBindUnlinked] = useState(true);
  const [touched, setTouched] = useState<Partial<Record<RegisterFieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['app-grain-trip-detail', editTripId],
    queryFn: () => fetchGrainTripDetail(editTripId),
    enabled: isEdit,
  });
  const defaultsQuery = useQuery({
    queryKey: ['app-grain-trip-defaults'],
    queryFn: fetchTripDefaults,
    enabled: !isEdit,
  });
  const sitesQuery = useQuery({ queryKey: ['wb-sites'], queryFn: fetchWeighbridgeSites });
  const materialsQuery = useQuery({
    queryKey: ['wb-materials'],
    queryFn: fetchWeighbridgeMaterials,
  });
  const partiesQuery = useQuery({ queryKey: ['wb-parties'], queryFn: fetchWeighbridgeParties });

  const orig = isEdit ? detailQuery.data?.trip : undefined;
  const siteCode =
    siteDraft ?? orig?.siteCode ?? (!isEdit ? defaultsQuery.data?.siteCode : undefined) ?? '';
  const plate = plateDraft ?? orig?.plate ?? '';
  const materialCode = materialDraft ?? orig?.materialCode ?? '';
  const partyCode = partyDraft ?? orig?.partyCode ?? '';
  const driver = driverDraft ?? orig?.driver ?? '';
  const driverPhone = phoneDraft ?? orig?.driverPhone ?? '';
  const contractNo = contractDraft ?? orig?.contractNo ?? '';
  const remark = remarkDraft ?? orig?.remark ?? '';

  const normalizedPlate = plate.trim().toUpperCase();
  const unlinkedQuery = useQuery({
    queryKey: ['app-lab-unlinked', siteCode, normalizedPlate],
    queryFn: () => fetchUnlinkedInspections({ siteCode, plate: normalizedPlate }),
    enabled: !isEdit && Boolean(siteCode) && normalizedPlate.length >= 7,
  });
  const unlinkedInsp = unlinkedQuery.data?.items?.[0];

  const dirty =
    siteDraft !== undefined ||
    plateDraft !== undefined ||
    materialDraft !== undefined ||
    partyDraft !== undefined ||
    driverDraft !== undefined ||
    phoneDraft !== undefined ||
    contractDraft !== undefined ||
    remarkDraft !== undefined;

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty,
    onLeave: () => safeBack(router, '/grain-intake/flow'),
  });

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
        .filter((m) => m.enabled)
        .map((m) => ({
          value: m.code,
          label: m.name,
          subtitle: m.code,
          badge: m.inspectionMethod === 'visual' ? '目测' : '化验',
          badgeTone: m.inspectionMethod === 'visual' ? 'neutral' : 'info',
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

  const fieldErrors = useMemo<Partial<Record<RegisterFieldKey, string>>>(() => {
    const next: Partial<Record<RegisterFieldKey, string>> = {};
    if (!siteCode.trim()) next.site = '请选择厂区';
    if (!normalizedPlate) next.plate = '请输入车牌号';
    if (!materialCode.trim()) next.material = '请选择粮种';
    return next;
  }, [siteCode, normalizedPlate, materialCode]);

  const visibleError = (key: RegisterFieldKey) =>
    submitted || touched[key] ? fieldErrors[key] : undefined;

  const saveMutation = useMutation({
    mutationFn: () => {
      if (!isEdit && !reqIdRef.current) {
        reqIdRef.current = generateIdempotencyKey();
      }
      return saveGrainTrip(
        {
          siteCode: siteCode.trim(),
          plate: normalizedPlate,
          materialCode: materialCode.trim(),
          partyCode: partyCode.trim(),
          driver: driver.trim(),
          driverPhone: driverPhone.trim(),
          contractNo: contractNo.trim(),
          remark: remark.trim(),
          ...(isEdit
            ? {}
            : {
                clientRequestId: reqIdRef.current,
                inspectionId: bindUnlinked && unlinkedInsp ? unlinkedInsp.id : undefined,
              }),
        },
        isEdit && orig ? { id: orig.id, version: orig.version } : undefined,
      );
    },
    onSuccess: (res) => {
      toast.success(isEdit ? '流转单已更正' : '流转单已登记', res.trip.number);
      void qc.invalidateQueries({ queryKey: ['app-grain-trips'] });
      void qc.invalidateQueries({ queryKey: ['app-grain-trip-detail', res.trip.id] });
      if (isEdit) {
        safeBack(router, '/grain-intake/flow');
      } else {
        router.replace(`/grain-intake/trips/${res.trip.id}` as Href);
      }
    },
    onError: (err: Error) => toast.error('保存失败', err.message),
  });

  const handleSubmit = () => {
    setSubmitted(true);
    const errorKeys = Object.keys(fieldErrors) as RegisterFieldKey[];
    if (errorKeys.length > 0) {
      scrollToFirstError(errorKeys);
      toast.warning('请完善必填项', fieldErrors[errorKeys[0]!] ?? '请检查表单输入');
      return;
    }
    saveMutation.mutate();
  };

  const filledOptionalCount = [driver, driverPhone, contractNo, remark].filter((v) =>
    Boolean(v.trim()),
  ).length;
  const ready = !(isEdit && (detailQuery.isLoading || detailQuery.isError));

  return (
    <ScreenScaffold
      branded={ready}
      scroll
      scrollRef={scrollRef}
      maxWidth="form"
      footerStyle="dock"
      header={
        <PageHeader
          variant="sticky"
          tone={ready ? 'navy' : 'default'}
          title={isEdit ? '更正流转单' : '登记流转单'}
          onBack={requestLeave}
        />
      }
      footer={
        ready ? (
          <FloatingActionDock
            primary={{
              label: isEdit ? '保存更正' : '确认登记',
              icon: 'arrow',
              loading: saveMutation.isPending,
              disabled: isOffline || saveMutation.isPending,
              onPress: handleSubmit,
            }}
          />
        ) : undefined
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      {isEdit && detailQuery.isLoading ? (
        <LoadingState message="正在加载流转单信息..." />
      ) : isEdit && detailQuery.isError ? (
        <ErrorState
          title="加载失败"
          message="请重试"
          onRetry={() => void detailQuery.refetch()}
        />
      ) : (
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
                label="入厂车牌号"
                required
                value={plate}
                onChangeText={setPlateDraft}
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

              <View className="-mt-4 gap-3">
                <SectionCard contentPadding="none" onLayout={registerSection('core')}>
                  <SearchableSelect
                    title="选择粮种"
                    placeholder="请选择粮种"
                    searchPlaceholder="搜索粮种名称或编码"
                    options={materialOptions}
                    value={materialCode || undefined}
                    loading={materialsQuery.isLoading}
                    error={visibleError('material')}
                    onChange={(val) => {
                      setMaterialDraft(val ?? '');
                      setTouched((prev) => ({ ...prev, material: true }));
                    }}
                    renderTrigger={({ open: openMaterial }) => (
                      <FormRow
                        label="粮种"
                        required
                        value={selectedMaterial?.name || materialCode || undefined}
                        placeholder="请选择"
                        badge={
                          selectedMaterial
                            ? {
                                label: selectedMaterial.inspectionMethod === 'visual' ? '目测' : '化验',
                                tone: selectedMaterial.inspectionMethod === 'visual' ? 'neutral' : 'info',
                              }
                            : undefined
                        }
                        error={visibleError('material')}
                        onLayout={registerField('material', 'core')}
                        onPress={openMaterial}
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
                    onChange={(val) => setPartyDraft(val ?? '')}
                    renderTrigger={({ open: openParty }) => (
                      <FormRow
                        label="供应商"
                        value={selectedParty?.name || partyCode || undefined}
                        placeholder="待核实（选填）"
                        onPress={openParty}
                      />
                    )}
                  />
                </SectionCard>

                {!isEdit && unlinkedInsp ? (
                  <FormSwitchRow
                    standalone
                    control="checkbox"
                    tone="info"
                    checked={bindUnlinked}
                    onChange={setBindUnlinked}
                    label={`发现同车牌独立化验单 ${unlinkedInsp.number}`}
                    description={`${unlinkedInsp.conclusion === 'accept' ? '接收' : '拒收'} · 水分 ${unlinkedInsp.moisture}% · 保存时自动关联`}
                  />
                ) : null}

                <FormSection
                  title="补充信息（司机 / 电话 / 合同 / 备注）"
                  collapsible
                  hasValue={filledOptionalCount > 0}
                  collapsedHint={filledOptionalCount > 0 ? `已填 ${filledOptionalCount} 项` : '选填'}
                  className="shadow-sm dark:shadow-none"
                >
                  <View className="-mx-4 -my-1">
                    <FormInputRow
                      label="司机姓名"
                      placeholder="选填"
                      value={driver}
                      onChangeText={setDriverDraft}
                    />
                    <Separator />
                    <FormInputRow
                      label="联系电话"
                      keyboardType="phone-pad"
                      placeholder="选填"
                      value={driverPhone}
                      onChangeText={setPhoneDraft}
                    />
                    <Separator />
                    <FormInputRow
                      label="合同编号"
                      placeholder="选填"
                      value={contractNo}
                      onChangeText={setContractDraft}
                    />
                    <Separator />
                    <FormInputRow
                      label="备注"
                      placeholder="选填"
                      value={remark}
                      onChangeText={setRemarkDraft}
                      multiline
                    />
                  </View>
                </FormSection>
              </View>
            </>
          )}
        />
      )}

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
