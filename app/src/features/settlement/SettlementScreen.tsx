import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight, Users } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import {
  FilterBar,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SectionCard,
  StatusBadge,
  type FilterChipOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, ListSkeleton, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import {
  groupCustomerTicketsByDate,
  groupTicketsByMonth,
  money,
  monthDayLabel,
  settlementDateRangeLabel,
  shortMonthDay,
  status,
  statusTone,
  tons,
} from './format';
import type { Ticket } from './types';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import {
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { SummaryCard } from './SummaryCard';
import { useEmployeeSettlement } from './useEmployeeSettlement';

const TICKET_FILTERS = ['all', 'open', 'unpriced', 'pending', 'paid'] as const;

export default function SettlementScreen() {
  const router = useRouter();
  const c = useThemeColors();
  const params = useLocalSearchParams<{ tab?: string; state?: string; party?: string }>();
  const { businessToday } = useBeijingDayKey();

  const [tab, setTab] = useState<'total' | 'tickets'>(() =>
    params.tab === 'tickets' ? 'tickets' : 'total',
  );
  const [filters, setFilters] = useState<SettlementFilters>({
    party: params.party ?? '',
    from: '',
    to: '',
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [ticketFilter, setTicketFilter] = useState<string>(() =>
    params.state && (TICKET_FILTERS as readonly string[]).includes(params.state)
      ? params.state
      : 'all',
  );
  const [ticketLimit, setTicketLimit] = useState(30);
  const [selectedPaymentId, setSelectedPaymentId] = useState<number | null>(null);
  const [detailParty, setDetailParty] = useState<string | null>(null);

  const paramKey = `${params.tab ?? ''}|${params.state ?? ''}|${params.party ?? ''}`;
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    if (params.tab === 'tickets') setTab('tickets');
    if (params.state && (TICKET_FILTERS as readonly string[]).includes(params.state)) {
      setTicketFilter(params.state);
    }
    if (params.party !== undefined) {
      setFilters((prev) => ({ ...prev, party: params.party ?? '' }));
    }
  }

  const { q, data, isOffline, ticketCounts } = useEmployeeSettlement(filters);

  const filteredTickets = useMemo(() => {
    const list = data?.tickets ?? [];
    if (ticketFilter === 'all') return list;
    return list.filter((t) => t.state === ticketFilter);
  }, [data?.tickets, ticketFilter]);

  const singleCustomer = Boolean(filters.party);
  const slicedTickets = useMemo(
    () => filteredTickets.slice(0, ticketLimit),
    [filteredTickets, ticketLimit],
  );
  const groupedTickets = useMemo(() => groupTicketsByMonth(slicedTickets), [slicedTickets]);
  const customerMonths = useMemo(
    () => groupCustomerTicketsByDate(slicedTickets),
    [slicedTickets],
  );

  const selectedPayment = useMemo(
    () =>
      selectedPaymentId !== null
        ? (data?.payments.find((p) => p.id === selectedPaymentId) ?? null)
        : null,
    [data?.payments, selectedPaymentId],
  );

  const applyFilters = (next: SettlementFilters) => {
    setFilters(next);
    setTicketLimit(30);
    setDetailParty((current) => (current && next.party === current ? current : null));
  };

  const openCustomerDetail = (party: string) => {
    setFilters((prev) => ({ ...prev, party }));
    setDetailParty(party);
    setTicketLimit(30);
    setTab('tickets');
  };

  const changeTab = (next: 'total' | 'tickets') => {
    if (next === 'total' && detailParty !== null) {
      setFilters((prev) => (prev.party === detailParty ? { ...prev, party: '' } : prev));
      setDetailParty(null);
    }
    setTab(next);
  };

  const primaryTabs = useMemo<readonly FilterChipOption<'total' | 'tickets'>[]>(
    () => [
      { value: 'total', label: '汇总' },
      {
        value: 'tickets',
        label: (ticketCounts.open ?? 0) > 0 ? `磅单(${ticketCounts.open})` : '磅单',
      },
    ],
    [ticketCounts.open],
  );

  const activeFilterCount = (filters.party ? 1 : 0) + (filters.from || filters.to ? 1 : 0);
  const partyLabel = filters.party
    ? (data?.parties.find((p) => p.code === filters.party)?.name ?? filters.party)
    : '';
  const filterSummary = [
    partyLabel ? `客户：${partyLabel}` : '',
    filters.from || filters.to
      ? settlementDateRangeLabel(filters.from, filters.to, businessToday)
      : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const renderTicket = (t: Ticket, rowIndex: number, showUnitPrice = false) => {
    const canOpenPayment = t.paymentId > 0;
    const rowInner = (
      <>
        <View className="flex-row items-center justify-between gap-2">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
            <Text variant="body-strong" tabular className="font-semibold">
              {t.plate}
            </Text>
            <StatusBadge
              label={`${status[t.state] ?? t.state}${t.overdue ? ' · 已逾期' : ''}`}
              tone={statusTone(t.state, t.overdue)}
            />
          </View>
          <View className="flex-row items-center gap-1">
            {t.cents ? (
              <Text variant="body-strong" tabular className="font-semibold">
                {money(t.amount)}
              </Text>
            ) : null}
            {canOpenPayment ? <ChevronRight size={16} color={c.foregroundTertiary} /> : null}
          </View>
        </View>
        <Text variant="caption" tone="secondary" tabular>
          {t.site} / {t.number} · {tons(t.kg)}
          {showUnitPrice && t.cents ? ` · ${money(t.cents)}/吨` : ''}
        </Text>
      </>
    );

    return (
      <React.Fragment key={t.id}>
        {rowIndex > 0 ? <Separator /> : null}
        {canOpenPayment ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (data?.access.confirm) {
                router.push(`/finance/grain-settlement-confirm/${t.paymentId}`);
              } else {
                setSelectedPaymentId(t.paymentId);
              }
            }}
            className="gap-1 py-3 active:bg-surface-secondary"
          >
            {rowInner}
          </Pressable>
        ) : (
          <View className="gap-1 py-3">{rowInner}</View>
        )}
      </React.Fragment>
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll
      refreshing={q.isFetching && !q.isPending}
      onRefresh={() => void q.refetch()}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="酒糟账务汇总"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        <View className="pb-0.5">
          <FilterBar
            tone="navy"
            options={primaryTabs}
            value={tab}
            onChange={changeTab}
            onOpenFilterSheet={() => setFilterSheetOpen(true)}
            activeFilterCount={activeFilterCount}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner message="当前离线，联网后才能刷新或核对" /> : null}
      contentClassName="gap-3 pt-3"
    >
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <ListSkeleton count={4} showIcon={false} /> : null}

      {data ? (
        <>
          {!data.start ? (
            <View className="rounded-2xl bg-warning-subtle px-4 py-3">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          {filterSummary ? (
            <View className="flex-row items-center gap-2 px-1">
              <Text variant="caption" tone="secondary" numberOfLines={1} className="flex-1">
                已筛选：{filterSummary}
              </Text>
              <Pressable
                onPress={() => applyFilters({ party: '', from: '', to: '' })}
                accessibilityRole="button"
              >
                <Text variant="caption" tone="brand" className="font-semibold">
                  清除
                </Text>
              </Pressable>
            </View>
          ) : null}

          {tab === 'total' ? (
            <View className="gap-3">
              <SummaryCard
                summary={data.total}
                days={data.days}
                unpricedCount={ticketCounts.unpriced}
                onPressOverdue={
                  data.total.overdue > 0
                    ? () => {
                        setTicketFilter('open');
                        setTab('tickets');
                      }
                    : undefined
                }
              />

              <SectionCard
                title="各客户账务"
                icon={Users}
                meta={data.summary.length > 0 ? `${data.summary.length} 家` : undefined}
                contentPadding="none"
              >
                {data.summary.length === 0 ? (
                  <View className="px-4 py-2">
                    <EmptyState title="暂无客户账务" />
                  </View>
                ) : (
                  data.summary.map((s, index) => (
                    <React.Fragment key={s.party}>
                      {index > 0 ? <Separator /> : null}
                      <RecordRow
                        title={s.name}
                        alertBadge={s.overdue > 0 ? { label: '有逾期', tone: 'danger' } : undefined}
                        primaryValue={`待付 ${money(s.open)}`}
                        primaryValueTone={s.open > 0 ? 'brand' : 'default'}
                        meta={`${s.count} 车 · ${tons(s.kg)} · 待确认 ${money(s.pending)} · 已结清 ${money(s.paid)}`}
                        onPress={() => openCustomerDetail(s.party)}
                      />
                    </React.Fragment>
                  ))
                )}
              </SectionCard>
            </View>
          ) : (
            <View className="gap-3">
              <SegmentedControl
                scrollable
                variant="surface"
                size="sm"
                value={ticketFilter}
                onChange={(v) => {
                  setTicketFilter(v);
                  setTicketLimit(30);
                }}
                options={TICKET_FILTERS.map((value) => {
                  const count = ticketCounts[value] ?? 0;
                  return {
                    value,
                    label: status[value] ?? '全部',
                    badge: count > 0 ? count : undefined,
                  };
                })}
              />

              {slicedTickets.length === 0 ? (
                <SectionCard>
                  <EmptyState title="暂无磅单" />
                </SectionCard>
              ) : singleCustomer ? (
                <View className="gap-3">
                  {customerMonths.map((month) => (
                    <SectionCard key={month.month} contentPadding="none">
                      <View className="flex-row flex-wrap items-center justify-between gap-2 bg-surface-secondary/70 px-4 py-2.5">
                        <Text variant="body-sm" className="font-semibold">
                          {month.label}
                        </Text>
                        <Text variant="caption" tone="secondary" tabular>
                          {month.count} 车 · {tons(month.totalKg)}
                          {month.totalAmount > 0 ? ` · ${money(month.totalAmount)}` : ''}
                        </Text>
                      </View>

                      {month.days.map((day, dayIndex) => (
                        <React.Fragment key={day.day}>
                          {dayIndex > 0 ? <Separator /> : null}
                          <View className="px-4 pb-2">
                            <View className="my-3 flex-row flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-subtle px-3 py-2">
                              <Text variant="body-sm" tone="brand" tabular className="font-semibold">
                                {monthDayLabel(day.day)}
                              </Text>
                              <Text variant="caption" tone="secondary" tabular>
                                {day.count} 车 · {tons(day.totalKg)}
                                {day.totalAmount > 0 ? ` · ${money(day.totalAmount)}` : ''}
                              </Text>
                            </View>
                            {day.tickets.map((t, rowIndex) => renderTicket(t, rowIndex, true))}
                          </View>
                        </React.Fragment>
                      ))}
                    </SectionCard>
                  ))}
                </View>
              ) : (
                <SectionCard contentPadding="none">
                  {groupedTickets.map((month, monthIndex) => (
                    <View key={month.month}>
                      {monthIndex > 0 ? <Separator /> : null}
                      <View className="flex-row flex-wrap items-center justify-between gap-2 bg-surface-secondary/70 px-4 py-2.5">
                        <Text variant="body-sm" className="font-semibold">
                          {month.label}
                        </Text>
                        <Text variant="caption" tone="secondary" tabular>
                          {month.count} 车 · {tons(month.totalKg)}
                          {month.totalAmount > 0 ? ` · ${money(month.totalAmount)}` : ''}
                        </Text>
                      </View>

                      <View className="px-4">
                        {month.parties.map((customer, customerIndex) => (
                          <View key={customer.party}>
                            {customerIndex > 0 ? <Separator /> : null}
                            <View className="flex-row flex-wrap items-center justify-between gap-2 py-3">
                              <Text variant="body-strong" numberOfLines={1} className="flex-1">
                                {customer.name}
                              </Text>
                              <Text variant="caption" tone="secondary" tabular>
                                {customer.count} 车 · {tons(customer.totalKg)}
                                {customer.totalAmount > 0
                                  ? ` · ${money(customer.totalAmount)}`
                                  : ''}
                              </Text>
                            </View>

                            {customer.batches.map((batch, batchIndex) => (
                              <View key={`${batch.day}/${batch.cents}`}>
                                {batchIndex > 0 ? <Separator /> : null}
                                <View className="flex-row flex-wrap items-center justify-between gap-2 py-2">
                                  <Text variant="caption" tone="secondary" tabular className="font-medium">
                                    {shortMonthDay(batch.day)} ·{' '}
                                    {batch.cents ? `${money(batch.cents)}/吨` : '待定价'}
                                  </Text>
                                  <Text variant="caption" tone="secondary" tabular>
                                    {batch.tickets.length} 车 · {tons(batch.totalKg)}
                                    {batch.cents ? ` · ${money(batch.totalAmount)}` : ''}
                                  </Text>
                                </View>
                                {batch.tickets.map((t, rowIndex) => renderTicket(t, rowIndex))}
                              </View>
                            ))}
                          </View>
                        ))}
                      </View>
                    </View>
                  ))}
                </SectionCard>
              )}

              {filteredTickets.length > ticketLimit ? (
                <Button
                  label="加载更多"
                  variant="tonal"
                  className="rounded-full"
                  onPress={() => setTicketLimit((prev) => prev + 30)}
                />
              ) : null}
            </View>
          )}

          <SettlementFilterSheet
            visible={filterSheetOpen}
            values={filters}
            parties={data.parties}
            showPartyFilter
            today={businessToday}
            onApply={applyFilters}
            onClose={() => setFilterSheetOpen(false)}
          />

          <PaymentDetailSheet
            visible={Boolean(selectedPayment)}
            payment={selectedPayment}
            access={data.access}
            onClose={() => setSelectedPaymentId(null)}
          />
        </>
      ) : null}
    </ScreenScaffold>
  );
}
