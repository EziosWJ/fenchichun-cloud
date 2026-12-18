import React, { useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Input, Separator, Text } from '@/components/ui';
import { BottomSheetModal, PageHeader, ScreenScaffold, SectionHeader } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ErrorState, LoadingState, OfflineBanner, toast } from '@/components/feedback';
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
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

type PickerKind = 'site' | 'material' | 'party' | null;

export default function GrainTripRegisterScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const qc = useQueryClient();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ tripId?: string }>();
  const editTripId = Number(params.tripId ?? 0);
  const isEdit = Number.isFinite(editTripId) && editTripId > 0;
  const reqIdRef = useRef('');

  const [siteDraft, setSiteDraft] = useState<string | undefined>();
  const [plateDraft, setPlateDraft] = useState<string | undefined>();
  const [materialDraft, setMaterialDraft] = useState<string | undefined>();
  const [partyDraft, setPartyDraft] = useState<string | undefined>();
  const [driverDraft, setDriverDraft] = useState<string | undefined>();
  const [phoneDraft, setPhoneDraft] = useState<string | undefined>();
  const [contractDraft, setContractDraft] = useState<string | undefined>();
  const [remarkDraft, setRemarkDraft] = useState<string | undefined>();
  const [bindUnlinked, setBindUnlinked] = useState(true);
  const [picker, setPicker] = useState<PickerKind>(null);
  const [pickerSearch, setPickerSearch] = useState('');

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
  const materialsQuery = useQuery({ queryKey: ['wb-materials'], queryFn: fetchWeighbridgeMaterials });
  const partiesQuery = useQuery({ queryKey: ['wb-parties'], queryFn: fetchWeighbridgeParties });

  const orig = isEdit ? detailQuery.data?.trip : undefined;
  const siteCode = siteDraft ?? orig?.siteCode ?? (!isEdit ? defaultsQuery.data?.siteCode : undefined) ?? '';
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

  const siteName = useMemo(
    () => sitesQuery.data?.find((s) => s.code === siteCode)?.name || siteCode || '请选择厂区',
    [sitesQuery.data, siteCode],
  );
  const materialName = useMemo(
    () => materialsQuery.data?.find((m) => m.code === materialCode)?.name || materialCode || '请选择粮种',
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
        .filter((m) => m.enabled && (!q || m.name.toLowerCase().includes(q) || m.code.toLowerCase().includes(q)))
        .map((m) => ({ code: m.code, label: `${m.name}（${m.inspectionMethod === 'visual' ? '目测' : '化验'}）` }));
    }
    if (picker === 'party') {
      return (partiesQuery.data ?? [])
        .filter((p) => p.enabled && p.isSupplier !== false && (!q || p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)))
        .map((p) => ({ code: p.code, label: p.name }));
    }
    return [];
  }, [picker, pickerSearch, sitesQuery.data, materialsQuery.data, partiesQuery.data]);

  const canSubmit = Boolean(siteCode && normalizedPlate && materialCode) && !saveMutation.isPending;

  return (
    <ScreenScaffold scroll banner={isOffline ? <OfflineBanner /> : null}>
      <PageHeader
        title={isEdit ? '更正流转单' : '登记流转单'}
        subtitle="厂区、车牌、粮种必填，供应商可先留空"
        onBack={() => safeBack(router, '/grain-intake/flow')}
      />

      {isEdit && detailQuery.isLoading ? (
        <LoadingState message="正在加载流转单信息..." />
      ) : isEdit && detailQuery.isError ? (
        <ErrorState title="加载失败" message="请重试" onRetry={() => void detailQuery.refetch()} />
      ) : (
        <View className="gap-4 pb-8">
          <SectionHeader title="基础车辆信息" />
          <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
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
              onChangeText={setPlateDraft}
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
              <Text variant="caption" tone="secondary">供应商（选填，可在关磅单时自动反填）</Text>
              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={() => {
                    setPickerSearch('');
                    setPicker('party');
                  }}
                  className="flex-1 rounded-xl border border-border bg-surface-secondary px-3 py-2.5"
                >
                  <Text variant="body-sm">{partyName}</Text>
                </Pressable>
                {partyCode ? (
                  <Button size="sm" variant="outline" onPress={() => setPartyDraft('')}>
                    清空
                  </Button>
                ) : null}
              </View>
            </View>
          </View>

          {!isEdit && unlinkedInsp ? (
            <Pressable
              onPress={() => setBindUnlinked((v) => !v)}
              className="flex-row items-center gap-3 rounded-2xl border border-info-border bg-info-subtle p-4"
            >
              <View
                className={`h-5 w-5 items-center justify-center rounded border ${
                  bindUnlinked ? 'border-brand bg-brand' : 'border-border bg-surface'
                }`}
              >
                {bindUnlinked ? <Check size={14} color={colors.brandForeground} /> : null}
              </View>
              <View className="flex-1">
                <Text variant="body-sm" className="font-semibold">
                  发现同车牌独立化验单 {unlinkedInsp.number}
                </Text>
                <Text variant="caption" tone="secondary">
                  {unlinkedInsp.conclusion === 'accept' ? '接收' : '拒收'} · 水分 {unlinkedInsp.moisture}% · 保存时自动关联
                </Text>
              </View>
            </Pressable>
          ) : null}

          <SectionHeader title="补充信息（选填）" />
          <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
            <Input label="司机姓名" placeholder="选填" value={driver} onChangeText={setDriverDraft} />
            <Input label="联系电话" placeholder="选填" value={driverPhone} onChangeText={setPhoneDraft} />
            <Input label="合同编号" placeholder="选填" value={contractNo} onChangeText={setContractDraft} />
            <Input label="备注" placeholder="选填" value={remark} onChangeText={setRemarkDraft} />
          </View>

          <Button
            variant="primary"
            disabled={!canSubmit}
            loading={saveMutation.isPending}
            onPress={() => saveMutation.mutate()}
          >
            {isEdit ? '保存更正' : '确认登记流转单'}
          </Button>
        </View>
      )}

      <BottomSheetModal
        visible={picker !== null}
        title={picker === 'site' ? '选择厂区' : picker === 'material' ? '选择粮种' : '选择供应商'}
        onClose={() => setPicker(null)}
      >
        <View className="gap-3 pb-4">
          <Input
            placeholder="输入关键词筛选..."
            value={pickerSearch}
            onChangeText={setPickerSearch}
          />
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
                      if (picker === 'material') setMaterialDraft(item.code);
                      if (picker === 'party') setPartyDraft(item.code);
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
    </ScreenScaffold>
  );
}
