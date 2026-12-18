import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { Tabs, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { Square, SquareCheck } from 'lucide-react-native';
import { Button, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useAppTabBarOptions } from '@/components/navigation';
import { useThemeColors } from '@/design-system';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, isConflictError, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { executeWithKey } from './api';
import { MAX_REMARK_LENGTH, selectionValid, settlementSubmitBody } from './customer';
import { groupTicketsByDay, money, tons } from './format';
import { PaymentForm } from './PaymentForm';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { StepProgressBar } from './StepProgressBar';
import type { Ticket } from './types';
import { useLedger } from './useLedger';

type Command = { title: string; body: Record<string, unknown>; key: string };

export default function CustomerSettleScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ visit?: string }>();
  const c = useThemeColors();
  const tabBar = useAppTabBarOptions();
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [limit, setLimit] = useState(20);
  const [chosen, setChosen] = useState<Ticket[]>([]);
  const [paying, setPaying] = useState(false);
  const [proofs, setProofs] = useState<string[]>([]);
  const [remark, setRemark] = useState('');
  const [conflict, setConflict] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [request, setRequest] = useState<Command>();
  const [uncertain, setUncertain] = useState<Command>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const pendingRepeatRef = useRef<(() => void) | null>(null);

  const visitKey = params.visit ?? '';
  const [syncedVisit, setSyncedVisit] = useState(visitKey);
  if (syncedVisit !== visitKey) {
    setSyncedVisit(visitKey);
    setPaying(false);
    setProofs([]);
    setRemark('');
    setDiscard(false);
    setChosen([]);
    setLimit(20);
  }

  const paymentFormDirty = proofs.length > 0 || remark.trim().length > 0;

  const screenOptions = useMemo(
    () => ({ tabBarStyle: paying ? { display: 'none' as const } : tabBar.tabBarStyle }),
    [paying, tabBar.tabBarStyle],
  );

  const q = useLedger(from, to);
  const data = q.data;
  const sum = chosen.reduce((s, t) => s + t.amount, 0);
  const chosenKg = chosen.reduce((s, t) => s + t.kg, 0);
  const valid = !chosen.length || !data || selectionValid(chosen, data.tickets);
  const disabled = isOffline || busy || q.isFetching || Boolean(q.error) || !valid;

  if (!valid && !busy) {
    setChosen([]);
    setPaying(false);
    setProofs([]);
    setRemark('');
    setRequest(undefined);
    setConflict(true);
  }

  useEffect(() => {
    if (!paying || !paymentFormDirty) {
      pendingRepeatRef.current = null;
    }
  }, [paying, paymentFormDirty]);

  const disableRemovePrevention = usePreventRemove(
    paying && paymentFormDirty,
    ({ repeat }) => {
      if (busy) return;
      pendingRepeatRef.current = repeat;
      setDiscard(true);
    },
  );

  const handleExitPaying = () => {
    if (busy) return;
    if (paymentFormDirty) {
      pendingRepeatRef.current = null;
      setDiscard(true);
    } else {
      setPaying(false);
      setProofs([]);
      setRemark('');
    }
  };

  useEffect(() => {
    if (!paying) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) {
        if (paymentFormDirty) {
          pendingRepeatRef.current = null;
          setDiscard(true);
        } else {
          setPaying(false);
          setProofs([]);
          setRemark('');
        }
      }
      return true;
    });
    return () => listener.remove();
  }, [paying, busy, paymentFormDirty]);

  const resetScope = () => {
    if (chosen.length) toast.info('范围已改变，请重新选择磅单');
    pendingRepeatRef.current = null;
    setChosen([]);
    setLimit(20);
    setPaying(false);
    setProofs([]);
    setRemark('');
  };

  const submitBody = useMemo(
    () => (paying ? settlementSubmitBody(chosen, proofs, remark) : null),
    [paying, chosen, proofs, remark],
  );
  const remarkTooLong = Array.from(remark.trim()).length > MAX_REMARK_LENGTH;
  const oversizeError = paying && proofs.length > 0 && !remarkTooLong && !submitBody;

  const run = (title: string, body: Record<string, unknown>) => {
    if (!disabled) setRequest({ title, body, key: generateIdempotencyKey() });
  };

  async function send(cmd: Command) {
    if (disabled || pending.current) return;
    pending.current = true;
    setBusy(true);
    setRequest(undefined);
    const current = () => useAuthStore.getState().sessionVersion === version;
    try {
      await executeWithKey(cmd.body, cmd.key);
      if (!current()) return;
      setUncertain(undefined);
      pendingRepeatRef.current = null;
      disableRemovePrevention();
      setChosen([]);
      setPaying(false);
      setProofs([]);
      setRemark('');
      setFrom('');
      setTo('');
      setLimit(20);
      toast.success('已提交，等待收款确认');
      router.navigate({
        pathname: '/(customer)/records',
        params: { visit: String(Date.now()) },
      });
    } catch (e) {
      if (!current()) return;
      const err = normalizeApiError(e);
      if (isConflictError(err)) {
        setUncertain(undefined);
        setChosen([]);
        setPaying(false);
        setProofs([]);
        setRemark('');
        toast.warning('状态已变化，刷新后请重新选择');
      } else if (['network', 'timeout', 'server'].includes(err.kind)) {
        setUncertain(cmd);
        toast.warning('结果未确认，请先核对结算记录');
      } else {
        setUncertain(undefined);
        toast.error(err.message);
      }
    } finally {
      if (current()) {
        await Promise.all(
          ['grain-settlement', 'messages'].map((key) =>
            queryClient.invalidateQueries({ queryKey: [key] }),
          ),
        );
        setBusy(false);
      }
      pending.current = false;
    }
  }

  const selectable = useMemo(
    () => (data?.tickets ?? []).filter((t) => t.state === 'open'),
    [data?.tickets],
  );
  const overdueSelectable = useMemo(
    () => selectable.filter((t) => t.overdue),
    [selectable],
  );
  const dayGroups = useMemo(
    () => groupTicketsByDay(selectable.slice(0, limit)),
    [selectable, limit],
  );
  const chosenIds = useMemo(() => new Set(chosen.map((t) => t.id)), [chosen]);
  const canSelect = Boolean(data?.start) && !paying;
  const canSubmit = Boolean(data?.start) && paying;

  const allSelected = selectable.length > 0 && selectable.every((t) => chosenIds.has(t.id));
  const allOverdueSelected =
    overdueSelectable.length > 0 && overdueSelectable.every((t) => chosenIds.has(t.id));

  const toggleGroupSelection = (openRows: Ticket[]) => {
    const groupAllSelected = openRows.every((t) => chosenIds.has(t.id));
    if (groupAllSelected) {
      const removeIds = new Set(openRows.map((t) => t.id));
      setChosen((prev) => prev.filter((t) => !removeIds.has(t.id)));
    } else {
      const next = [...chosen];
      for (const t of openRows) {
        if (!chosenIds.has(t.id)) next.push(t);
      }
      setChosen(next);
    }
  };

  const applyDateFilters = (next: SettlementFilters) => {
    resetScope();
    setFrom(next.from);
    setTo(next.to);
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isRefetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        canSelect ? (
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              {chosen.length > 0 ? (
                <>
                  <Text variant="caption" tone="secondary" tabular>
                    已选 {chosen.length} 车 · {tons(chosenKg)}
                  </Text>
                  <Text variant="title-sm" tabular>
                    {money(sum)}
                  </Text>
                </>
              ) : (
                <Text variant="body-sm" tone="secondary">
                  勾选待付款磅单
                </Text>
              )}
            </View>
            <Button
              size="lg"
              className="min-w-[144px]"
              disabled={disabled || !chosen.length || Boolean(uncertain)}
              label={chosen.length ? '去上传凭证' : '去结算'}
              onPress={() => {
                setConflict(false);
                setProofs([]);
                setRemark('');
                setPaying(true);
              }}
            />
          </View>
        ) : canSubmit ? (
          <View className="gap-2">
            <View className="flex-row items-center justify-between gap-2">
              <Text variant="caption" tone="secondary" tabular>
                {chosen.length} 车 · {proofs.length} 张凭证
              </Text>
              <Text variant="body-strong" tabular>
                {money(sum)}
              </Text>
            </View>
            <Button
              size="lg"
              loading={busy}
              disabled={disabled || Boolean(uncertain) || !submitBody}
              label="提交结算申请"
              onPress={() =>
                submitBody &&
                run(
                  `确认提交 ${chosen.length} 车 · ${proofs.length} 张凭证 · ${money(sum)}？`,
                  submitBody,
                )
              }
            />
          </View>
        ) : undefined
      }
    >
      <PageHeader
        title={paying ? '上传付款凭证' : '结算单'}
        onBack={paying ? handleExitPaying : undefined}
      />
      <Tabs.Screen options={screenOptions} />

      {data?.start ? (
        <StepProgressBar steps={['选择磅单', '上传凭证']} currentStep={paying ? 1 : 0} />
      ) : null}

      {conflict && !chosen.length ? (
        <View className="border-y border-warning-border bg-warning-subtle px-4 py-3">
          <Text variant="body-sm" tone="warning">
            磅单已变化，请重新选择
          </Text>
        </View>
      ) : null}

      {isOffline ? <OfflineBanner message="离线，暂不能提交凭证" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      {uncertain ? (
        <View className="gap-2 border-y border-warning-border bg-warning-subtle px-4 py-3.5">
          <Text variant="body-sm" tone="warning">
            上次提交结果未确认，请先核对结算记录
          </Text>
          <View className="flex-row gap-2">
            <Button
              label="核对结算记录"
              variant="secondary"
              size="sm"
              className="flex-1"
              onPress={() => {
                setPaying(false);
                setProofs([]);
                setRemark('');
                router.navigate({
                  pathname: '/(customer)/records',
                  params: { visit: String(Date.now()) },
                });
              }}
            />
            <Button
              label="按原请求重试"
              size="sm"
              className="flex-1"
              disabled={disabled}
              onPress={() => setRequest(uncertain)}
            />
          </View>
          <Button
            label="已完成核对"
            variant="ghost"
            size="sm"
            disabled={busy}
            onPress={() => {
              setUncertain(undefined);
              setChosen([]);
              setPaying(false);
              setProofs([]);
              setRemark('');
            }}
          />
        </View>
      ) : null}

      {paying ? (
        <PaymentForm
          rows={chosen}
          proofs={proofs}
          remark={remark}
          onProofsChange={setProofs}
          onRemarkChange={setRemark}
          disabled={disabled || Boolean(uncertain)}
          submitting={busy}
          oversizeError={oversizeError}
        />
      ) : (
        <>
          <SettlementFilterBar
            filters={{ party: '', from, to }}
            today={businessToday}
            onChange={applyDateFilters}
            onOpenSheet={() => setFilterSheetOpen(true)}
          />

          {data && !data.start ? (
            <View className="border-y border-warning-border bg-warning-subtle px-4 py-3">
              <Text variant="body-sm" tone="warning">
                尚未启用结算
              </Text>
            </View>
          ) : null}

          {data?.start ? (
            <View className="gap-3">
              {selectable.length > 0 ? (
                <View className="flex-row flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    label={allSelected ? '取消全选' : `全选待付 (${selectable.length})`}
                    onPress={() => {
                      setConflict(false);
                      setChosen(allSelected ? [] : selectable);
                    }}
                  />
                  {overdueSelectable.length > 0 ? (
                    <Button
                      variant={allOverdueSelected ? 'primary' : 'outline'}
                      size="sm"
                      disabled={busy}
                      label={`选逾期 (${overdueSelectable.length})`}
                      onPress={() => {
                        setConflict(false);
                        if (allOverdueSelected) {
                          const overdueIds = new Set(overdueSelectable.map((t) => t.id));
                          setChosen((prev) => prev.filter((t) => !overdueIds.has(t.id)));
                        } else {
                          toggleGroupSelection(overdueSelectable);
                        }
                      }}
                    />
                  ) : null}
                </View>
              ) : null}

              <View className="border-y border-border bg-surface px-4">
                {dayGroups.length === 0 ? (
                  <EmptyState
                    title="暂无待付款磅单"
                    actionLabel={from || to ? '显示全部日期' : undefined}
                    onAction={
                      from || to ? () => applyDateFilters({ party: '', from: '', to: '' }) : undefined
                    }
                  />
                ) : (
                  dayGroups.map((group, groupIndex) => {
                    const groupSelected =
                      group.openTickets.length > 0 &&
                      group.openTickets.every((t) => chosenIds.has(t.id));
                    return (
                      <View key={group.day}>
                        {groupIndex > 0 ? <Separator /> : null}
                        <View className="-mx-4 flex-row items-center justify-between gap-2 bg-surface-secondary px-4 py-2.5">
                          <Text variant="caption" tone="secondary" tabular className="font-medium">
                            {group.day} · {group.tickets.length} 车 · {tons(group.totalKg)}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            onPress={() => {
                              setConflict(false);
                              toggleGroupSelection(group.openTickets);
                            }}
                            className="min-h-[36px] justify-center px-1 active:opacity-60"
                          >
                            <Text variant="caption" tone="brand" className="font-semibold">
                              {groupSelected ? '取消当日' : '全选当日'}
                            </Text>
                          </Pressable>
                        </View>

                        {group.tickets.map((t, rowIndex) => {
                          const selected = chosenIds.has(t.id);
                          const Icon = selected ? SquareCheck : Square;
                          return (
                            <React.Fragment key={t.id}>
                              {rowIndex > 0 ? <Separator /> : null}
                              <Pressable
                                className="min-h-[56px] justify-center py-3.5 active:bg-surface-secondary"
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected }}
                                disabled={busy}
                                onPress={() => {
                                  setConflict(false);
                                  setChosen(
                                    selected ? chosen.filter((x) => x.id !== t.id) : [...chosen, t],
                                  );
                                }}
                              >
                                <View className="flex-row items-center gap-2.5">
                                  <Icon size={22} color={c.brandText} />
                                  <View className="min-w-0 flex-1 gap-1">
                                    <View className="flex-row items-center justify-between gap-2">
                                      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
                                        <Text variant="body-strong" tabular>
                                          {t.plate}
                                        </Text>
                                        {t.overdue ? (
                                          <StatusBadge label="已逾期" tone="danger" />
                                        ) : null}
                                      </View>
                                      <Text variant="body-strong" tabular>
                                        {money(t.amount)}
                                      </Text>
                                    </View>
                                    <View className="flex-row items-center justify-between gap-2">
                                      <Text
                                        variant="caption"
                                        tone="secondary"
                                        tabular
                                        numberOfLines={1}
                                        className="flex-1"
                                      >
                                        {t.number}
                                      </Text>
                                      <Text
                                        variant="caption"
                                        tone="secondary"
                                        tabular
                                        numberOfLines={1}
                                        className="flex-none"
                                      >
                                        {tons(t.kg)}
                                        {t.cents > 0 ? ` × ${money(t.cents)}/吨` : ''}
                                      </Text>
                                    </View>
                                  </View>
                                </View>
                              </Pressable>
                            </React.Fragment>
                          );
                        })}
                      </View>
                    );
                  })
                )}
              </View>

              {selectable.length > limit ? (
                <Button
                  label="加载更多"
                  variant="secondary"
                  onPress={() => setLimit((prev) => prev + 20)}
                />
              ) : null}
            </View>
          ) : null}
        </>
      )}

      <SettlementFilterSheet
        visible={filterSheetOpen}
        values={{ party: '', from, to }}
        showPartyFilter={false}
        today={businessToday}
        onApply={applyDateFilters}
        onClose={() => setFilterSheetOpen(false)}
      />

      <ConfirmDialog
        visible={Boolean(request)}
        title={request?.title ?? ''}
        description="提交后等待收款确认"
        loading={busy}
        onCancel={() => setRequest(undefined)}
        onConfirm={() => {
          if (request) void send(request);
        }}
      />

      <ConfirmDialog
        visible={discard}
        title="放弃填写？"
        description="已添加的付款凭证和备注将被清除"
        destructive
        onCancel={() => {
          pendingRepeatRef.current = null;
          setDiscard(false);
        }}
        onConfirm={() => {
          const repeat = pendingRepeatRef.current;
          pendingRepeatRef.current = null;
          setDiscard(false);
          setPaying(false);
          setProofs([]);
          setRemark('');
          if (repeat) {
            repeat();
          }
        }}
      />
    </ScreenScaffold>
  );
}
