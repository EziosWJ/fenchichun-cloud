import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
import {
  GroupedList,
  MetricSummaryStrip,
  PageHeader,
  RecordRow,
  ScreenScaffold,
  SearchBar,
} from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { OfflineBanner } from '@/components/feedback';
import { fetchUnbilledReport } from '@/features/finance/api';
import { fmtMoney } from '@/features/finance/format';
import type { UnbilledReportItem } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

export default function FinanceUnbilledScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ companyId?: string }>();
  const companyId = params.companyId ? Number(params.companyId) : undefined;
  const [keyword, setKeyword] = useState('');

  const query = useQuery({
    queryKey: ['app-fin-unbilled', companyId ?? 0],
    queryFn: () => fetchUnbilledReport(companyId),
  });

  const filteredItems = useMemo(() => {
    const raw = query.data ?? [];
    const q = keyword.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((item) => item.partyName.toLowerCase().includes(q));
  }, [query.data, keyword]);

  const totalUnbilled = useMemo(
    () => filteredItems.reduce((acc, it) => acc + Number(it.unbilledAmount || 0), 0),
    [filteredItems],
  );
  const totalRequests = useMemo(
    () => filteredItems.reduce((acc, it) => acc + it.requestCount, 0),
    [filteredItems],
  );

  const renderUnbilledRow = ({ item }: { item: UnbilledReportItem }) => (
    <RecordRow
      icon={Receipt}
      iconColor={Number(item.unbilledAmount) > 0 ? colors.danger : colors.moduleFinance}
      title={item.partyName}
      badge={{ label: `${item.requestCount} 笔`, tone: 'neutral' }}
      primaryValue={`¥ ${fmtMoney(item.unbilledAmount)}`}
      primaryValueTone={Number(item.unbilledAmount) > 0 ? 'danger' : 'default'}
      meta={`实付 ¥${fmtMoney(item.paidAmount)} · 已回票 ¥${fmtMoney(item.invoicedAmount)}`}
      onPress={() =>
        router.push(`/finance/requests?keyword=${encodeURIComponent(item.partyName)}` as Href)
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
          title="往来欠票明细"
          onBack={() => safeBack(router, '/finance/dashboard')}
        />
      }
      stickySubHeader={
        <View className="gap-2.5 pb-3">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜往来单位名称"
          />
          {!query.isLoading && !query.isError ? (
            <MetricSummaryStrip
              tone="navy"
              items={[
                { label: '涉及单位', value: `${filteredItems.length} 家` },
                { label: '欠票笔数', value: `${totalRequests} 笔` },
                {
                  label: '欠票总额',
                  value: `¥${fmtMoney(totalUnbilled)}`,
                  tone: totalUnbilled > 0 ? 'danger' : 'default',
                },
              ]}
            />
          ) : null}
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <GroupedList
        data={filteredItems}
        keyExtractor={(item) => String(item.partyId)}
        renderItem={renderUnbilledRow}
        loading={query.isLoading}
        error={
          query.isError
            ? query.error instanceof Error
              ? query.error.message
              : '请稍后重试'
            : null
        }
        onRetry={() => void query.refetch()}
        refreshing={query.isRefetching}
        onRefresh={() => void query.refetch()}
        total={filteredItems.length}
        unit="家"
        emptyTitle="暂无欠票记录"
        emptyActionLabel={keyword ? '清空搜索' : undefined}
        onEmptyAction={keyword ? () => setKeyword('') : undefined}
      />
    </ScreenScaffold>
  );
}
