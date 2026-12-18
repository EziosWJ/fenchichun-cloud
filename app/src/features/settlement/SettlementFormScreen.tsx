import React, { useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, Share, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Square, SquareCheck, Users } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, Separator, Text } from '@/components/ui';
import {
  DetailHero,
  FloatingActionDock,
  FormRow,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchableSelect,
  SectionCard,
  StatusBadge,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  ListSkeleton,
  OfflineBanner,
  toast,
} from '@/components/feedback';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { selectionValid } from './customer';
import {
  formatSettlementShareText,
  groupTicketsByDay,
  money,
  settlementDateRangeLabel,
  tons,
} from './format';
import { SettlementBreakdown } from './SettlementBreakdown';
import {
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

  const { requestLeave, confirmDialogProps } = useUnsavedChangesGuard({
    dirty: chosen.length > 0 && !previewing,
    title: '放弃已选磅单？',
    description: `当前已勾选 ${chosen.length} 车待结算磅单，离开后选择将被清空。`,
    onLeave: () => safeBack(router),
  });

  useEffect(() => {
    if (!previewing) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setPreviewing(false);
      return true;
    });
    return () => listener.remove();
  }, [previewing]);

  const applyFilters = (next: SettlementFilters) => {
    if (
      chosen.length &&
      (next.party !== filters.party || next.from !== filters.from || next.to !== filters.to)
    ) {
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

  const dateLabel = settlementDateRangeLabel(filters.from, filters.to, businessToday);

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

  const showPickFooter = Boolean(data?.start && filters.party && !previewing);
  const showPreviewFooter = Boolean(data && previewing);

  const dockFooter = showPreviewFooter ? (
    <FloatingActionDock
      secondary={{
        label: '重新勾单',
        onPress: () => setPreviewing(false),
      }}
      primary={{
        label: '分享结算单',
        icon: 'arrow',
        onPress: () => void handleShare(),
      }}
    />
  ) : showPickFooter ? (
    <FloatingActionDock
      hint={
        chosen.length > 0
          ? `已选 ${chosen.length} 车 · ${tons(chosenKg)} · ${money(sum)}`
          : undefined
      }
      primary={{
        label: chosen.length > 0 ? `生成结算单 (${chosen.length})` : '生成结算单',
        icon: 'arrow',
        disabled: disabled || !chosen.length,
        onPress: () => {
          setConflict(false);
          setPreviewing(true);
        },
      }}
    />
  ) : undefined;

  return (
    <ScreenScaffold
      branded
      scroll
      footerStyle="dock"
      refreshing={q.isFetching && !q.isPending}
      onRefresh={() => void q.refetch()}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          bordered={previewing}
          title={previewing ? '酒糟结算单' : '选择结算磅单'}
          onBack={previewing ? () => setPreviewing(false) : requestLeave}
        />
      }
      footer={dockFooter}
      banner={isOffline ? <OfflineBanner message="当前离线，暂无法刷新最新磅单" /> : null}
      contentClassName={previewing ? 'gap-0' : 'gap-3 pt-3'}
    >
      {conflict && !chosen.length ? (
        <View className="mb-3 rounded-2xl bg-warning-subtle px-4 py-3">
          <Text variant="body-sm" tone="warning">
            磅单已变化，请重新选择
          </Text>
        </View>
      ) : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <ListSkeleton count={4} showIcon={false} /> : null}

      {data ? (
        <>
          {!data.start ? (
            <View className="mb-3 rounded-2xl bg-warning-subtle px-4 py-3">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          {previewing ? (
            <>
              <DetailHero
                eyebrow={dateLabel}
                title={selectedPartyName}
                primaryLabel="结算总额"
                primaryValue={money(sum)}
                metrics={[
                  { label: '勾选车次', value: `${chosen.length} 车` },
                  { label: '总重量', value: tons(chosenKg) },
                ]}
              />

              <View className="-mt-4 gap-3">
                <SectionCard contentPadding="md">
                  <SettlementBreakdown rows={chosen} flat />
                </SectionCard>

                <SectionCard contentPadding="none">
                  <FormRow
                    label="客户结算记录"
                    value="查看历史"
                    onPress={() =>
                      router.push(
                        `/finance/grain-settlement-records?party=${encodeURIComponent(filters.party)}`,
                      )
                    }
                  />
                </SectionCard>
              </View>
            </>
          ) : (
            <View className="gap-3">
              <SectionCard contentPadding="none">
                <SearchableSelect
                  title="选择客户"
                  placeholder="请选择客户"
                  searchPlaceholder="搜索客户名称或编码"
                  clearable
                  value={filters.party || undefined}
                  options={data.parties.map((p) => ({
                    value: p.code,
                    label: p.name,
                    subtitle: p.code,
                  }))}
                  onChange={(v) => applyFilters({ ...filters, party: v ?? '' })}
                  renderTrigger={({ open }) => (
                    <FormRow
                      label="结算客户"
                      required
                      value={selectedPartyName || undefined}
                      placeholder="请选择客户"
                      onPress={open}
                    />
                  )}
                />
                <Separator />
                <FormRow
                  label="业务日范围"
                  value={dateLabel}
                  tabular
                  onPress={() => setFilterSheetOpen(true)}
                />
              </SectionCard>

              {!filters.party ? (
                <SectionCard
                  title="待付款客户"
                  icon={Users}
                  meta={openCustomers.length > 0 ? `${openCustomers.length} 家` : undefined}
                  contentPadding="none"
                >
                  {openCustomers.length === 0 ? (
                    <View className="px-4 py-2">
                      <EmptyState title="暂无待付款客户" />
                    </View>
                  ) : (
                    openCustomers.map((s, index) => (
                      <React.Fragment key={s.party}>
                        {index > 0 ? <Separator /> : null}
                        <RecordRow
                          title={s.name}
                          alertBadge={s.overdue > 0 ? { label: '有逾期', tone: 'danger' } : undefined}
                          primaryValue={money(s.open)}
                          primaryValueTone="brand"
                          meta={tons(s.openKg)}
                          onPress={() => applyFilters({ ...filters, party: s.party })}
                        />
                      </React.Fragment>
                    ))
                  )}
                </SectionCard>
              ) : (
                <>
                  {openTickets.length > 0 ? (
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Button
                        variant="tonal"
                        size="sm"
                        className="rounded-full"
                        label={allSelected ? '取消全选' : `全选待付 (${openTickets.length})`}
                        onPress={() => {
                          setConflict(false);
                          setChosen(allSelected ? [] : openTickets);
                        }}
                      />
                      {overdueSelectable.length > 0 ? (
                        <Button
                          variant={allOverdueSelected ? 'primary' : 'tonal'}
                          size="sm"
                          className="rounded-full"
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

                  {dayGroups.length === 0 ? (
                    <SectionCard>
                      <EmptyState title="暂无待付款磅单" />
                    </SectionCard>
                  ) : (
                    <View className="gap-3">
                      {dayGroups.map((group) => {
                        const groupSelected =
                          group.openTickets.length > 0 &&
                          group.openTickets.every((t) => chosenIds.has(t.id));
                        return (
                          <SectionCard key={group.day} contentPadding="none">
                            <View className="flex-row items-center justify-between gap-2 bg-surface-secondary/70 px-4 py-2.5">
                              <Text variant="caption" tone="secondary" tabular className="font-semibold">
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
                                    className="gap-1.5 px-4 py-3.5 active:bg-surface-secondary"
                                  >
                                    <View className="flex-row items-center justify-between gap-2">
                                      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-2">
                                        <Icon size={20} color={c.brandText} />
                                        <Text variant="body-strong" tabular className="font-semibold">
                                          {t.plate}
                                        </Text>
                                        {t.overdue ? (
                                          <StatusBadge label="已逾期" tone="danger" />
                                        ) : null}
                                      </View>
                                      <Text variant="body-strong" tabular className="font-semibold">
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
                          </SectionCard>
                        );
                      })}
                    </View>
                  )}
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

      <ConfirmDialog {...confirmDialogProps} />
    </ScreenScaffold>
  );
}
