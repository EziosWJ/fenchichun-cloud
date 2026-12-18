import React, { useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, Share, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight, Square, SquareCheck } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  PageHeader,
  ScreenScaffold,
  SearchableSelect,
  SectionHeader,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { selectionValid } from './customer';
import {
  formatSettlementShareText,
  groupTicketsByDay,
  money,
  tons,
} from './format';
import { SettlementBreakdown } from './SettlementBreakdown';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import type { Ticket } from './types';
import { useEmployeeSettlement } from './useEmployeeSettlement';

export default function SettlementFormScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const params = useLocalSearchParams<{ party?: string }>();
  const { businessToday } = useBeijingDayKey();

  const [filters, setFilters] = useState<SettlementFilters>({
    party: params.party ?? '',
    from: '',
    to: '',
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [chosen, setChosen] = useState<Ticket[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [conflict, setConflict] = useState(false);

  const paramParty = params.party ?? '';
  const [syncedParty, setSyncedParty] = useState(paramParty);
  if (syncedParty !== paramParty) {
    setSyncedParty(paramParty);
    setFilters((prev) => ({ ...prev, party: paramParty }));
    setChosen([]);
    setPreviewing(false);
    setConflict(false);
  }

  const { q, data, disabled, isOffline } = useEmployeeSettlement(filters);

  const valid = !chosen.length || !data || selectionValid(chosen, data.tickets);
  if (!valid) {
    setChosen([]);
    setPreviewing(false);
    setConflict(true);
  }

  useEffect(() => {
    if (!previewing) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setPreviewing(false);
      return true;
    });
    return () => listener.remove();
  }, [previewing]);

  const applyFilters = (next: SettlementFilters) => {
    if (chosen.length && (next.party !== filters.party || next.from !== filters.from || next.to !== filters.to)) {
      toast.info('范围已改变，请重新选择磅单');
      setChosen([]);
      setPreviewing(false);
    }
    setConflict(false);
    setFilters(next);
  };

  const openCustomers = useMemo(
    () => (data?.summary ?? []).filter((s) => s.open > 0),
    [data?.summary],
  );

  const openTickets = useMemo(() => {
    if (!filters.party) return [];
    return (data?.tickets ?? []).filter(
      (t) => t.party === filters.party && t.state === 'open',
    );
  }, [data?.tickets, filters.party]);

  const dayGroups = useMemo(() => groupTicketsByDay(openTickets), [openTickets]);
  const overdueSelectable = useMemo(
    () => openTickets.filter((t) => t.overdue),
    [openTickets],
  );
  const chosenIds = useMemo(() => new Set(chosen.map((t) => t.id)), [chosen]);
  const sum = useMemo(() => chosen.reduce((n, t) => n + t.amount, 0), [chosen]);
  const chosenKg = useMemo(() => chosen.reduce((n, t) => n + t.kg, 0), [chosen]);

  const allSelected =
    openTickets.length > 0 && openTickets.every((t) => chosenIds.has(t.id));
  const allOverdueSelected =
    overdueSelectable.length > 0 && overdueSelectable.every((t) => chosenIds.has(t.id));

  const selectedPartyName = useMemo(() => {
    if (!filters.party) return '';
    return (
      data?.parties.find((p) => p.code === filters.party)?.name ??
      chosen[0]?.name ??
      filters.party
    );
  }, [data?.parties, filters.party, chosen]);

  const toggleGroupSelection = (rows: Ticket[]) => {
    const groupAllSelected = rows.every((t) => chosenIds.has(t.id));
    if (groupAllSelected) {
      const removeIds = new Set(rows.map((t) => t.id));
      setChosen((prev) => prev.filter((t) => !removeIds.has(t.id)));
    } else {
      const next = [...chosen];
      for (const t of rows) {
        if (!chosenIds.has(t.id)) next.push(t);
      }
      setChosen(next);
    }
  };

  const handleShare = async () => {
    if (!chosen.length) return;
    try {
      await Share.share({
        message: formatSettlementShareText(selectedPartyName, chosen),
      });
    } catch (e) {
      toast.error('分享失败', e instanceof Error ? e.message : String(e));
    }
  };

  const showFooter = Boolean(data?.start && filters.party && !previewing);

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
      footer={
        showFooter ? (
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
                  勾选待付款磅单生成结算单
                </Text>
              )}
            </View>
            <Button
              disabled={disabled || !chosen.length}
              label="生成结算单"
              onPress={() => {
                setConflict(false);
                setPreviewing(true);
              }}
            />
          </View>
        ) : undefined
      }
    >
      <PageHeader
        title={previewing ? '酒糟结算单' : '选择结算磅单'}
        onBack={previewing ? () => setPreviewing(false) : () => safeBack(router)}
      />

      {isOffline ? <OfflineBanner message="当前离线，暂无法刷新最新磅单" /> : null}
      {conflict && !chosen.length ? (
        <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="warning">
            磅单已变化，请重新选择
          </Text>
        </View>
      ) : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        <>
          {!data.start ? (
            <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          {previewing ? (
            <View className="gap-3">
              <SectionHeader title={selectedPartyName} className="mb-0" />
              <SettlementBreakdown rows={chosen} showTotalHeader />
              <Button label="分享结算单" onPress={() => void handleShare()} />
              <Button
                variant="outline"
                label="查看该客户结算记录"
                onPress={() =>
                  router.push(
                    `/finance/grain-settlement-records?party=${encodeURIComponent(filters.party)}`,
                  )
                }
              />
              <Button
                variant="ghost"
                label="重新勾单"
                onPress={() => setPreviewing(false)}
              />
            </View>
          ) : (
            <View className="gap-3">
              <SearchableSelect
                title="选择客户"
                placeholder="请选择客户"
                searchPlaceholder="搜索客户名称或编码..."
                clearable
                value={filters.party || undefined}
                options={data.parties.map((p) => ({
                  value: p.code,
                  label: p.name,
                  subtitle: p.code,
                }))}
                onChange={(v) => applyFilters({ ...filters, party: v ?? '' })}
              />

              <SettlementFilterBar
                filters={{ ...filters, party: '' }}
                showPartyFilter={false}
                today={businessToday}
                onChange={(next) => applyFilters({ ...next, party: filters.party })}
                onOpenSheet={() => setFilterSheetOpen(true)}
              />

              {!filters.party ? (
                <View className="gap-2">
                  <SectionHeader title="待付款客户" className="mb-0" />
                  <View className="rounded-2xl border border-border bg-surface px-4">
                    {openCustomers.length === 0 ? (
                      <EmptyState title="暂无待付款客户" />
                    ) : (
                      openCustomers.map((s, index) => (
                        <React.Fragment key={s.party}>
                          {index > 0 ? <Separator /> : null}
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => applyFilters({ ...filters, party: s.party })}
                            className="flex-row items-center justify-between gap-2 py-3.5 active:bg-surface-secondary"
                          >
                            <View className="flex-1 gap-0.5">
                              <View className="flex-row flex-wrap items-center gap-2">
                                <Text variant="body-strong" numberOfLines={1}>
                                  {s.name}
                                </Text>
                                {s.overdue > 0 ? <StatusBadge label="有逾期" tone="danger" /> : null}
                              </View>
                              <Text variant="caption" tone="secondary" tabular>
                                {tons(s.openKg)}
                              </Text>
                            </View>
                            <View className="flex-row items-center gap-1">
                              <Text variant="body-strong" tone="brand" tabular>
                                {money(s.open)}
                              </Text>
                              <ChevronRight size={16} color={c.foregroundTertiary} />
                            </View>
                          </Pressable>
                        </React.Fragment>
                      ))
                    )}
                  </View>
                </View>
              ) : (
                <>
                  {openTickets.length > 0 ? (
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        label={allSelected ? '取消全选' : `全选待付 (${openTickets.length})`}
                        onPress={() => {
                          setConflict(false);
                          setChosen(allSelected ? [] : openTickets);
                        }}
                      />
                      {overdueSelectable.length > 0 ? (
                        <Button
                          variant={allOverdueSelected ? 'primary' : 'outline'}
                          size="sm"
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

                  <View className="overflow-hidden rounded-2xl border border-border bg-surface px-4">
                    {dayGroups.length === 0 ? (
                      <EmptyState title="暂无待付款磅单" />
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
                              {group.openTickets.length > 0 ? (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => {
                                    setConflict(false);
                                    toggleGroupSelection(group.openTickets);
                                  }}
                                  className="py-0.5 active:opacity-60"
                                >
                                  <Text variant="caption" tone="brand" className="font-semibold">
                                    {groupSelected ? '取消当日' : '全选当日'}
                                  </Text>
                                </Pressable>
                              ) : null}
                            </View>

                            {group.tickets.map((t, rowIndex) => {
                              const selected = chosenIds.has(t.id);
                              const Icon = selected ? SquareCheck : Square;
                              return (
                                <React.Fragment key={t.id}>
                                  {rowIndex > 0 ? <Separator /> : null}
                                  <Pressable
                                    accessibilityRole="checkbox"
                                    accessibilityState={{ checked: selected }}
                                    onPress={() => {
                                      setConflict(false);
                                      setChosen((prev) =>
                                        selected ? prev.filter((x) => x.id !== t.id) : [...prev, t],
                                      );
                                    }}
                                    className="gap-1.5 py-3.5 active:bg-surface-secondary"
                                  >
                                    <View className="flex-row items-center justify-between gap-2">
                                      <View className="flex-1 flex-row flex-wrap items-center gap-2">
                                        <Icon size={20} color={c.brandText} />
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
                                    <Text variant="caption" tone="secondary" tabular>
                                      {t.site} / {t.number} · {tons(t.kg)} × {money(t.cents)}/吨
                                    </Text>
                                  </Pressable>
                                </React.Fragment>
                              );
                            })}
                          </View>
                        );
                      })
                    )}
                  </View>
                </>
              )}
            </View>
          )}

          <SettlementFilterSheet
            visible={filterSheetOpen}
            values={{ ...filters, party: '' }}
            showPartyFilter={false}
            today={businessToday}
            onApply={(next) => applyFilters({ ...next, party: filters.party })}
            onClose={() => setFilterSheetOpen(false)}
          />
        </>
      ) : null}
    </ScreenScaffold>
  );
}
