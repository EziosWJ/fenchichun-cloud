import React from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ChartPie, ReceiptText, Scale } from 'lucide-react-native';
import { ScreenScaffold } from '@/components/shared';
import { BrandHeader, LeadAction } from '@/components/shared/BrandHeader';
import { ActionRow } from '@/components/shared/ActionRow';
import { Text } from '@/components/ui';
import { OfflineBanner, LoadingState, ErrorState } from '@/components/feedback';
import { useLedger } from '@/features/settlement/useLedger';
import { money, status } from '@/features/settlement/format';
import { MessageBell, CustomerActivity } from '@/features/messages';
import { useAuthStore } from '@/stores/auth';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useThemeColors } from '@/design-system';
import { queryClient } from '@/lib/query';
import { brand } from '@/generated/branding/brand';

export default function CustomerHome() {
  const router = useRouter();
  const c = useThemeColors();
  const user = useAuthStore((s) => s.user);
  const { isOffline } = useNetworkStatus();
  const q = useLedger();
  const data = q.error ? undefined : q.data;
  const pendingPaymentCount =
    data?.payments.filter((p) => p.state === 'submitted' || p.state === 'review').length ?? 0;
  const open = (view = 'tickets', state = 'all') =>
    router.navigate({
      pathname: '/(customer)/bills',
      params: { view, state, visit: String(Date.now()), payment: '', ticket: '' },
    });
  return (
    <ScreenScaffold
      branded
      scroll
      refreshing={q.isRefetching}
      onRefresh={() => {
        void q.refetch();
        void queryClient.invalidateQueries({ queryKey: ['messages'] });
      }}
    >
      <BrandHeader
        title={user?.customerName}
        subtitle={brand.brandName + ' · 酒糟结算'}
        right={<MessageBell color={c.onNavy} />}
      >
        {data?.start ? (
          <>
            <LeadAction
              label="待付款（元）"
              value={money(data.total.open)}
              action="去结算"
              onPress={() => open('tickets', 'open')}
            />
            {data.total.overdue > 0 ? (
              <Text variant="body-sm" style={{ color: c.onNavySecondary }}>
                其中逾期 {money(data.total.overdue)}
              </Text>
            ) : null}
          </>
        ) : data ? (
          <Text style={{ color: c.champagne }}>尚未启用结算</Text>
        ) : null}
      </BrandHeader>
      <View className="-mt-3 gap-3">
        {isOffline ? <OfflineBanner message="离线，联网后可办理结算" /> : null}
        {q.error ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : q.isLoading ? (
          <LoadingState />
        ) : null}
        {data?.start ? (
          <View className="flex-row flex-wrap rounded-2xl bg-surface py-4">
            {['open', 'pending', 'paid'].map((k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                className="grow min-h-12 items-center justify-center active:opacity-60"
                onPress={() => open('tickets', k)}
              >
                <Text variant="title-sm" tabular>
                  {data.tickets.filter((t) => t.state === k).length} 车
                </Text>
                <Text variant="body-sm" tone="secondary">
                  {status[k]}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View className="rounded-2xl bg-surface p-4">
          <Text variant="body-strong">我的账务</Text>
          <ActionRow title="我的磅单" icon={Scale} onPress={() => open()} />
          <ActionRow
            title="付款记录"
            icon={ReceiptText}
            color={c.moduleSite}
            value={pendingPaymentCount > 0 ? `${pendingPaymentCount} 笔审核中` : undefined}
            onPress={() => open('payments')}
          />
          <ActionRow
            title="账单汇总"
            icon={ChartPie}
            color={c.moduleSettlement}
            onPress={() => open('total')}
          />
        </View>
        <CustomerActivity />
      </View>
    </ScreenScaffold>
  );
}
