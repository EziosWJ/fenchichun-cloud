import React from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Text } from '@/components/ui';
import { PageHeader, ScreenScaffold } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { EmptyState, ErrorState, LoadingState, OfflineBanner } from '@/components/feedback';
import { PricingView } from './PricingView';
import { useEmployeeSettlement } from './useEmployeeSettlement';

export default function SettlementPricingScreen() {
  const router = useRouter();
  const { q, data, mutation, runCommand, disabled, isOffline } = useEmployeeSettlement();

  return (
    <ScreenScaffold
      scroll
      refreshing={q.isFetching}
      onRefresh={() => void q.refetch()}
      contentClassName="gap-3"
    >
      <PageHeader title="酒糟定价" onBack={() => safeBack(router)} />

      {isOffline ? <OfflineBanner message="当前离线，联网后才能修改单价" /> : null}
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

          {data.access.owner ? (
            <PricingView
              data={data}
              disabled={disabled}
              submitting={mutation.isPending}
              onSavePrice={({ party, day, cents }) =>
                runCommand({ action: 'price', party, day, cents })
              }
              onViewUnpriced={() =>
                router.push('/finance/grain-settlement?tab=tickets&state=unpriced')
              }
            />
          ) : (
            <EmptyState title="仅酒糟定价人可维护单价" />
          )}
        </>
      ) : null}
    </ScreenScaffold>
  );
}
