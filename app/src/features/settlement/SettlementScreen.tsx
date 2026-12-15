import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, SectionHeader, StatusBadge } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import { groups, money, status, statusTone, tons } from './format';
import { PaymentDetailSheet } from './PaymentDetailSheet';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { CustomerSummaryRow, SummaryCard } from './SummaryCard';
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

  const { q, data, mutation, runCommand, disabled, isOffline, ticketCounts } =
    useEmployeeSettlement(filters, (action) => {
      if (action === 'confirm' || action === 'return') {
        setSelectedPaymentId(null);
      }
    });

  const filteredTickets = useMemo(() => {
    const list = data?.tickets ?? [];
    if (ticketFilter === 'all') return list;
    return list.filter((t) => t.state === ticketFilter);
  }, [data?.tickets, ticketFilter]);

  const groupedTickets = useMemo(() => groups(filteredTickets), [filteredTickets]);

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
  };

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="酒糟账务汇总" onBack={() => router.back()} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能刷新或核对" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isPending ? <LoadingState /> : null}

      {data ? (
        <>
          <SegmentedControl
            value={tab}
            options={[
              { value: 'total', label: '汇总' },
              {
                value: 'tickets',
                label: '磅单',
                badge: (ticketCounts.open ?? 0) > 0 ? ticketCounts.open : undefined,
              },
            ]}
            onChange={setTab}
          />

          {!data.start ? (
            <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
              <Text variant="body-sm" tone="warning">
                财务尚未启用结算
              </Text>
            </View>
          ) : null}

          <SettlementFilterBar
            filters={filters}
            parties={data.parties}
            showPartyFilter
            today={businessToday}
            onChange={applyFilters}
            onOpenSheet={() => setFilterSheetOpen(true)}
          />

          {tab === 'total' ? (
            <View className="gap-4">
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

              <View>
                <SectionHeader title="各客户账务" />
                <View className="rounded-2xl border border-border bg-surface px-4">
                  {data.summary.length === 0 ? (
                    <EmptyState title="暂无客户账务" />
                  ) : (
                    data.summary.map((s, index) => (
                      <React.Fragment key={s.party}>
                        {index > 0 ? <Separator /> : null}
                        <CustomerSummaryRow
                          summary={s}
                          onPress={() => {
                            applyFilters({ ...filters, party: s.party });
                            setTab('tickets');
                          }}
                        />
                      </React.Fragment>
                    ))
                  )}
                </View>
              </View>
            </View>
          ) : (
            <View className="gap-3">
              <SegmentedControl
                scrollable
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

              <View className="overflow-hidden rounded-2xl border border-border bg-surface px-4">
                {groupedTickets.length === 0 ? (
                  <EmptyState title="暂无磅单" />
                ) : (
                  groupedTickets.slice(0, ticketLimit).map((batch, batchIndex) => {
                    const first = batch[0];
                    if (!first) return null;
                    const batchKg = batch.reduce((n, t) => n + t.kg, 0);
                    const batchAmount = batch.reduce((n, t) => n + t.amount, 0);
                    return (
                      <View key={[first.party, first.day, first.cents].join('/')}>
                        {batchIndex > 0 ? <Separator /> : null}
                        <View className="-mx-4 flex-row flex-wrap items-center justify-between gap-2 bg-surface-secondary px-4 py-2.5">
                          <Text variant="caption" tone="secondary" className="font-medium">
                            {first.name} · {first.day} ·{' '}
                            {first.cents ? `${money(first.cents)}/吨` : '待定价'}
                          </Text>
                          <Text variant="caption" tone="secondary" tabular>
                            {batch.length} 车 · {tons(batchKg)}
                            {first.cents ? ` · ${money(batchAmount)}` : ''}
                          </Text>
                        </View>
                        {batch.map((t, rowIndex) => {
                          const canOpenPayment = t.paymentId > 0;
                          const rowInner = (
                            <>
                              <View className="flex-row items-center justify-between gap-2">
                                <View className="flex-1 flex-row flex-wrap items-center gap-2">
                                  <Text variant="body-strong" tabular>
                                    {t.plate}
                                  </Text>
                                  <StatusBadge
                                    label={`${status[t.state] ?? t.state}${t.overdue ? ' · 已逾期' : ''}`}
                                    tone={statusTone(t.state, t.overdue)}
                                  />
                                </View>
                                <View className="flex-row items-center gap-1">
                                  {t.cents ? (
                                    <Text variant="body-strong" tabular>
                                      {money(t.amount)}
                                    </Text>
                                  ) : null}
                                  {canOpenPayment ? (
                                    <ChevronRight size={16} color={c.foregroundTertiary} />
                                  ) : null}
                                </View>
                              </View>
                              <Text variant="caption" tone="secondary" tabular>
                                {t.site} / {t.number} · {tons(t.kg)}
                              </Text>
                            </>
                          );

                          return (
                            <React.Fragment key={t.id}>
                              {rowIndex > 0 ? <Separator /> : null}
                              {canOpenPayment ? (
                                <Pressable
                                  accessibilityRole="button"
                                  onPress={() => setSelectedPaymentId(t.paymentId)}
                                  className="gap-1 py-3 active:bg-surface-secondary"
                                >
                                  {rowInner}
                                </Pressable>
                              ) : (
                                <View className="gap-1 py-3">{rowInner}</View>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </View>
                    );
                  })
                )}
              </View>

              {groupedTickets.length > ticketLimit ? (
                <Button
                  label="加载更多"
                  variant="secondary"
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
            disabled={disabled}
            submitting={mutation.isPending}
            onClose={() => setSelectedPaymentId(null)}
            onExecute={(body) => void runCommand(body)}
          />
        </>
      ) : null}
    </ScreenScaffold>
  );
}
