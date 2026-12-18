import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Banknote, FileSpreadsheet, Landmark, type LucideIcon } from 'lucide-react-native';
import { useThemeColors } from '@/design-system';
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
import { OfflineBanner } from '@/components/feedback';
import { fetchBankAccounts } from '@/features/finance/api';
import { ACCOUNT_TYPE_LABELS, fmtMoney } from '@/features/finance/format';
import type { BankAccount } from '@/features/finance/types';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';

const TYPE_OPTIONS: readonly FilterChipOption<string>[] = [
  { value: 'ALL', label: '全部' },
  { value: 'BANK_CURRENT', label: '银行活期' },
  { value: 'CASH', label: '现金户' },
  { value: 'ACCEPTANCE_BILL', label: '承兑票据' },
];

const ACCOUNT_TYPE_ICONS: Record<string, LucideIcon> = {
  BANK_CURRENT: Landmark,
  CASH: Banknote,
  ACCEPTANCE_BILL: FileSpreadsheet,
};

export default function FinanceAccountsScreen() {
  const router = useRouter();
  const colors = useThemeColors();
  const { isOffline } = useNetworkStatus();
  const params = useLocalSearchParams<{ accountType?: string; companyId?: string }>();
  const companyId = params.companyId ? Number(params.companyId) : undefined;
  const [accountType, setAccountType] = useState<string>(params.accountType || 'ALL');
  const [keyword, setKeyword] = useState('');

  const query = useQuery({
    queryKey: ['app-fin-accounts', companyId ?? 0, accountType],
    queryFn: () => fetchBankAccounts(companyId, accountType === 'ALL' ? undefined : accountType),
  });

  const filteredItems = useMemo(() => {
    const raw = query.data ?? [];
    const q = keyword.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((acc) =>
      [acc.accountName, acc.bankName, acc.accountNo, acc.companyName]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(q)),
    );
  }, [query.data, keyword]);

  const renderAccountRow = ({ item: acc }: { item: BankAccount }) => {
    const TypeIcon = ACCOUNT_TYPE_ICONS[acc.accountType] ?? Landmark;
    const metaParts = [acc.companyName, acc.bankName || '未填开户行', acc.accountNo].filter(Boolean);

    return (
      <RecordRow
        icon={TypeIcon}
        iconColor={colors.moduleFinance}
        title={acc.accountName}
        badge={{
          label: ACCOUNT_TYPE_LABELS[acc.accountType] ?? acc.accountType,
          tone: 'neutral',
        }}
        primaryValue={`¥ ${fmtMoney(acc.currentBalance)}`}
        meta={metaParts.join(' · ')}
        onPress={() =>
          router.push(
            `/finance/accounts/${acc.id}?name=${encodeURIComponent(acc.accountName)}&balance=${encodeURIComponent(acc.currentBalance)}&type=${encodeURIComponent(acc.accountType)}` as Href,
          )
        }
      />
    );
  };

  return (
    <ScreenScaffold
      branded
      scroll={false}
      header={
        <PageHeader
          variant="sticky"
          tone="navy"
          title="资金账户"
          onBack={() => safeBack(router, '/finance/dashboard')}
        />
      }
      stickySubHeader={
        <View className="gap-2 pb-0.5">
          <SearchBar
            appearance="navy"
            value={keyword}
            onChangeText={setKeyword}
            placeholder="搜账户名、开户行、账号"
          />
          <FilterBar
            tone="navy"
            options={TYPE_OPTIONS}
            value={accountType}
            onChange={setAccountType}
          />
        </View>
      }
      banner={isOffline ? <OfflineBanner /> : null}
    >
      <GroupedList
        data={filteredItems}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderAccountRow}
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
        unit="个"
        emptyTitle="暂无资金账户"
        emptyActionLabel={keyword || accountType !== 'ALL' ? '重置筛选' : undefined}
        onEmptyAction={
          keyword || accountType !== 'ALL'
            ? () => {
                setKeyword('');
                setAccountType('ALL');
              }
            : undefined
        }
      />
    </ScreenScaffold>
  );
}
