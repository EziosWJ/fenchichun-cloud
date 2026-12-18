import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ReceiptText } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import { Text } from '@/components/ui';
import {
  FilterBar,
  GroupedList,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchBar,
  type FilterChipOption,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, OfflineBanner } from '@/components/feedback';
import { useBeijingDayKey } from '@/features/weighbridge/time';
import {
  filterPayments,
  money,
  paymentRecordView,
  paymentStatusLabel,
  settlementDateRangeLabel,
  statusTone,
  tons,
  type PaymentStateFilter,
} from './format';
import {
  SettlementFilterSheet,
  type SettlementFilters,
} from './SettlementFilterSheet';
import { useEmployeeSettlement } from './useEmployeeSettlement';
import type { Payment } from './types';

export default function BossConfirmListScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { businessToday } = useBeijingDayKey();

  const [filters, setFilters] = useState<SettlementFilters>({
    party: '',
    from: '',
    to: '',
  });
  const [keyword, setKeyword] = useState('');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<PaymentStateFilter>('submitted');
  const [limit, setLimit] = useState(20);

  const { q, data, isOffline, paymentCounts } = useEmployeeSettlement(filters);

  const tabOptions = useMemo<readonly FilterChipOption<PaymentStateFilter>[]>(
    () => [
      {
        value: 'submitted',
        label: paymentCounts.submitted > 0 ? `待确认(${paymentCounts.submitted})` : '待确认',
      },
      { value: 'received', label: '已收款' },
      { value: 'returned', label: '已退回' },
      { value: 'all', label: '全部' },
    ],
    [paymentCounts.submitted],
  );

  const filteredPayments = useMemo(() => {
    const base = filterPayments(data?.payments ?? [], paymentFilter);
    const trimmed = keyword.trim().toLowerCase();
    if (!trimmed) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(trimmed) ||
        p.party.toLowerCase().includes(trimmed) ||
        (p.remark ?? '').toLowerCase().includes(trimmed) ||
        p.lines.some((line) => line.plate.toLowerCase().includes(trimmed)),
    );
  }, [data?.payments, paymentFilter, keyword]);

  const visiblePayments = useMemo(
    () => filteredPayments.slice(0, limit),
    [filteredPayments, limit],
  );

  const applyFilters = (next: SettlementFilters) => {
    setFilters(next);
    setLimit(20);
  };

  const activeFilterCount = (filters.party ? 1 : 0) + (filters.from || filters.to ? 1 : 0);
  const partyLabel = filters.party
    ? (data?.parties.find((p) => p.code === filters.party)?.name ?? filters.party)
    : '';
  const filterSummary = [
    partyLabel ? `客户：${partyLabel}` : '',
    filters.from || filters.to ? settlementDateRangeLabel(filters.from, filters.to, businessToday) : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const renderPaymentRow = ({ item: p }: { item: Payment }) => {
    const { totalAmount, totalKg, proofCount, dateLabel, priceLabel, remarkText } =
      paymentRecordView(p);
    const subtitleParts = [
      tons(totalKg),
      priceLabel,
      `${p.lines.length} 车`,
      `${proofCount} 张凭证`,
    ].filter(Boolean);
    const metaText = p.reason
      ? `退回：${p.reason}`
      : remarkText
        ? `备注：${remarkText}`
        : undefined;

    return (
      <RecordRow
        icon={ReceiptText}
        iconColor={colors.moduleSettlement}
        title={p.name}
        badge={{ label: paymentStatusLabel(p), tone: statusTone(p.state) }}
        alertBadge={p.changed ? { label: '磅单已变化', tone: 'danger' } : undefined}
        primaryValue={money(totalAmount)}
        subtitle={subtitleParts.join(' · ')}
        meta={metaText}
        metaRight={dateLabel || undefined}
        onPress={() => router.push(`/finance/grain-settlement-confirm/${p.id}`)}
      />
    );
  };

  const noPermission = Boolean(data && !data.access.confirm);

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="收款确认"
          onBack={() => safeBack(router)}
        />
      }
      stickySubHeader={
        !noPermission ? (
          <View className="gap-2 pb-0.5">
            <SearchBar
              appearance="navy"
              value={keyword}
              onChangeText={(text) => {
                setKeyword(text);
                setLimit(20);
              }}
              placeholder="搜客户、车牌、备注"
            />
            <FilterBar
              tone="navy"
              options={tabOptions}
              value={paymentFilter}
              onChange={(v) => {
                setPaymentFilter(v);
                setLimit(20);
              }}
              onOpenFilterSheet={() => setFilterSheetOpen(true)}
              activeFilterCount={activeFilterCount}
            />
          </View>
        ) : undefined
      }
      banner={isOffline ? <OfflineBanner message="当前离线，联网后才能确认收款" /> : null}
    >
      {noPermission ? (
        <View className="pt-4">
          <EmptyState title="仅具备收款确认权限的人员可访问" />
        </View>
      ) : (
        <GroupedList
          data={visiblePayments}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderPaymentRow}
          loading={q.isPending}
          error={q.error ? q.error.message : null}
          onRetry={() => void q.refetch()}
          refreshing={q.isFetching && !q.isPending}
          onRefresh={() => void q.refetch()}
          hasNextPage={filteredPayments.length > limit}
          onEndReached={() => setLimit((prev) => prev + 20)}
          total={filteredPayments.length}
          unit="单"
          listHeader={
            (data && !data.start) || filterSummary ? (
              <View className="gap-2 pb-1">
                {data && !data.start ? (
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
              </View>
            ) : undefined
          }
          emptyTitle={paymentFilter === 'submitted' ? '暂无待确认收款记录' : '暂无符合条件的记录'}
          emptyActionLabel={keyword || activeFilterCount > 0 ? '重置筛选' : undefined}
          onEmptyAction={
            keyword || activeFilterCount > 0
              ? () => {
                  setKeyword('');
                  applyFilters({ party: '', from: '', to: '' });
                }
              : undefined
          }
        />
      )}

      <SettlementFilterSheet
        visible={filterSheetOpen}
        values={filters}
        parties={data?.parties ?? []}
        showPartyFilter
        today={businessToday}
        onApply={applyFilters}
        onClose={() => setFilterSheetOpen(false)}
      />
    </ScreenScaffold>
  );
}
