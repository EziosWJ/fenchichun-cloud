import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Button, SegmentedControl, Separator, Text } from '@/components/ui';
import { PageHeader, ScreenScaffold, StatusBadge } from '@/components/shared';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { useThemeColors } from '@/design-system';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import {
  groupTicketsByDay,
  money,
  status,
  statusTone,
  tons,
} from '@/features/settlement/format';
import {
  SettlementFilterBar,
  SettlementFilterSheet,
  type SettlementFilters,
} from '@/features/settlement/SettlementFilterSheet';
import { SummaryCard } from '@/features/settlement/SummaryCard';
import { useLedger } from '@/features/settlement/useLedger';

type ViewTab = 'tickets' | 'total';
type TicketFilterValue = 'open' | 'pending' | 'paid' | 'unpriced' | 'all';

const VIEWS: { value: ViewTab; label: string }[] = [
  { value: 'tickets', label: '我的磅单' },
  { value: 'total', label: '账单汇总' },
];

const TICKET_FILTER_VALUES: TicketFilterValue[] = ['all', 'open', 'pending', 'paid', 'unpriced'];

export default function CustomerBills() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    view?: string;
    state?: string;
    ticket?: string;
    payment?: string;
    visit?: string;
  }>();

  const c = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const { businessToday } = useBeijingDayKey();

  const [tab, setTab] = useState<ViewTab>(() =>
    params.view === 'total' ? 'total' : 'tickets',
  );
  const [ticketFilter, setTicketFilter] = useState<TicketFilterValue>(() => {
    if (Number(params.ticket) > 0) return 'all';
    if (params.state && TICKET_FILTER_VALUES.includes(params.state as TicketFilterValue)) {
      return params.state as TicketFilterValue;
    }
    return 'all';
  });
  const [focusTicketId, setFocusTicketId] = useState<number>(() => Number(params.ticket) || 0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [limit, setLimit] = useState(20);

  const paramKey = [
    params.view ?? '',
    params.state ?? '',
    params.ticket ?? '',
    params.visit ?? '',
  ].join('|');
  const [syncedParamKey, setSyncedParamKey] = useState(paramKey);
  if (syncedParamKey !== paramKey) {
    setSyncedParamKey(paramKey);
    const paramTicket = Number(params.ticket) || 0;
    setLimit(20);
    if (paramTicket > 0) {
      setTab('tickets');
      setTicketFilter('all');
      setFocusTicketId(paramTicket);
    } else {
      if (params.view === 'total' || params.view === 'tickets') {
        setTab(params.view);
      }
      if (params.state && TICKET_FILTER_VALUES.includes(params.state as TicketFilterValue)) {
        setTicketFilter(params.state as TicketFilterValue);
      }
      setFocusTicketId(0);
    }
  }

  const q = useLedger(from, to);
  const data = q.data;

  const ticketCounts = useMemo(() => {
    const counts: Record<TicketFilterValue, number> = {
      open: 0,
      pending: 0,
      paid: 0,
      unpriced: 0,
      all: 0,
    };
    for (const t of data?.tickets ?? []) {
      counts.all += 1;
      if (t.state in counts) {
        const k = t.state as TicketFilterValue;
        counts[k] += 1;
      }
    }
    return counts;
  }, [data?.tickets]);

  const tickets = useMemo(
    () =>
      (data?.tickets ?? []).filter(
        (t) =>
          (!focusTicketId || focusTicketId === t.id) &&
          (ticketFilter === 'all' || ticketFilter === t.state),
      ),
    [data?.tickets, focusTicketId, ticketFilter],
  );

  const dayGroups = useMemo(
    () => groupTicketsByDay(tickets.slice(0, limit)),
    [tickets, limit],
  );

  const total = data?.total;

  if (Number(params.payment) > 0) {
    return <Redirect href={`/(customer)/records?payment=${params.payment}`} />;
  }
  if (params.view === 'payments') {
    return <Redirect href="/(customer)/records" />;
  }

  const applyDateFilters = (next: SettlementFilters) => {
    setFocusTicketId(0);
    setLimit(20);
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
        data?.start && ticketCounts.open > 0 ? (
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text variant="caption" tone="secondary" tabular>
                {ticketCounts.open} 车待付款
              </Text>
              <Text variant="title-sm" tabular>
                {money(total?.open ?? 0)}
              </Text>
            </View>
            <Button
              label="去结算"
              onPress={() =>
                router.navigate({
                  pathname: '/(customer)/settle',
                  params: { visit: String(Date.now()) },
                })
              }
            />
          </View>
        ) : undefined
      }
    >
      <PageHeader
        title="酒糟账单"
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/(customer)/home'))}
      />

      {isOffline ? <OfflineBanner message="离线，暂不能刷新最新账单" /> : null}
      {q.error ? <ErrorState message={q.error.message} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? <LoadingState /> : null}

      <SegmentedControl
        value={tab}
        options={VIEWS}
        onChange={(v) => {
          setFocusTicketId(0);
          setLimit(20);
          setTab(v);
        }}
      />

      <SettlementFilterBar
        filters={{ party: '', from, to }}
        today={businessToday}
        onChange={applyDateFilters}
        onOpenSheet={() => setFilterSheetOpen(true)}
      />

      {data && !data.start ? (
        <View className="rounded-xl border border-warning-border bg-warning-subtle px-3.5 py-2.5">
          <Text variant="body-sm" tone="warning">
            尚未启用结算
          </Text>
        </View>
      ) : null}

      {data?.start && tab === 'tickets' ? (
        <View className="gap-3">
          {focusTicketId > 0 ? (
            <Button
              variant="ghost"
              label="显示全部磅单"
              onPress={() => {
                setFocusTicketId(0);
                setLimit(20);
              }}
            />
          ) : (
            <SegmentedControl
              scrollable
              size="sm"
              value={ticketFilter}
              options={TICKET_FILTER_VALUES.map((value) => ({
                value,
                label: status[value] ?? '全部',
                badge: ticketCounts[value] > 0 ? ticketCounts[value] : undefined,
              }))}
              onChange={(v) => {
                setFocusTicketId(0);
                setLimit(20);
                setTicketFilter(v);
              }}
            />
          )}

          <View className="overflow-hidden rounded-2xl border border-border bg-surface px-4">
            {dayGroups.length === 0 ? (
              <EmptyState title="暂无符合条件的磅单" />
            ) : (
              dayGroups.map((group, groupIndex) => (
                <View key={group.day}>
                  {groupIndex > 0 ? <Separator /> : null}
                  <View className="-mx-4 flex-row items-center justify-between gap-2 bg-surface-secondary px-4 py-2.5">
                    <Text variant="caption" tone="secondary" tabular className="font-medium">
                      {group.day} · {group.tickets.length} 车 · {tons(group.totalKg)}
                    </Text>
                    {group.totalAmount > 0 ? (
                      <Text variant="caption" tone="secondary" tabular>
                        {money(group.totalAmount)}
                      </Text>
                    ) : null}
                  </View>

                  {group.tickets.map((t, rowIndex) => {
                    const canPress = t.state === 'open' || t.paymentId > 0;
                    return (
                      <React.Fragment key={t.id}>
                        {rowIndex > 0 ? <Separator /> : null}
                        <Pressable
                          className="gap-1.5 py-3.5 active:bg-surface-secondary"
                          accessibilityRole={canPress ? 'button' : 'text'}
                          disabled={!canPress}
                          onPress={() => {
                            if (t.state === 'open') {
                              router.navigate({
                                pathname: '/(customer)/settle',
                                params: { visit: String(Date.now()) },
                              });
                            } else if (t.paymentId > 0) {
                              router.navigate({
                                pathname: '/(customer)/records',
                                params: {
                                  payment: String(t.paymentId),
                                  visit: String(Date.now()),
                                },
                              });
                            }
                          }}
                        >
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
                              {t.state !== 'unpriced' ? (
                                <Text variant="body-strong" tabular>
                                  {money(t.amount)}
                                </Text>
                              ) : null}
                              {canPress ? (
                                <ChevronRight size={16} color={c.foregroundTertiary} />
                              ) : null}
                            </View>
                          </View>
                          <Text variant="caption" tone="secondary" tabular>
                            {t.number} · {tons(t.kg)}
                            {t.state !== 'unpriced' ? ` × ${money(t.cents)}/吨` : ''}
                          </Text>
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>
              ))
            )}
          </View>
        </View>
      ) : null}

      {data?.start && tab === 'total' && total ? (
        <SummaryCard
          summary={total}
          days={data.days}
          unpricedCount={ticketCounts.unpriced}
          title="过磅业务日汇总"
          onPressOverdue={
            total.overdue > 0
              ? () => {
                  setFocusTicketId(0);
                  setTicketFilter('open');
                  setTab('tickets');
                }
              : undefined
          }
        />
      ) : null}

      {tab === 'tickets' && tickets.length > limit ? (
        <Button
          label="加载更多"
          variant="secondary"
          onPress={() => setLimit((prev) => prev + 20)}
        />
      ) : null}

      <SettlementFilterSheet
        visible={filterSheetOpen}
        values={{ party: '', from, to }}
        showPartyFilter={false}
        today={businessToday}
        onApply={applyDateFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </ScreenScaffold>
  );
}
