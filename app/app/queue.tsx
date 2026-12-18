import React, { useState } from 'react';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ScreenScaffold, PageHeader } from '@/components/shared';
import { safeBack } from '@/components/navigation';
import { ActionRow } from '@/components/shared/ActionRow';
import { Button, Text } from '@/components/ui';
import { ErrorState, LoadingState } from '@/components/feedback';
import { fetchGrainTrips } from '@/features/grain-intake/api';
import { useAuthStore } from '@/stores/auth';

export default function Queue() {
  const { queue } = useLocalSearchParams<{ queue: string }>();
  const router = useRouter();
  const [page, setPage] = useState(1);
  const allowed = useAuthStore((s) => s.user?.moduleIds?.includes('grain-intake-' + queue));
  const q = useQuery({
    queryKey: ['app-grain-trips', queue, page],
    queryFn: () => fetchGrainTrips({ queue, page, pageSize: 20 }),
    enabled: !!allowed,
    staleTime: 0,
  });
  return (
    <ScreenScaffold scroll onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <PageHeader
        title={queue === 'guard' ? '待出厂核验' : queue === 'lab' ? '待化验' : '待卸粮确认'}
        onBack={() => safeBack(router)}
      />
      {!allowed ? (
        <Text>无访问权限</Text>
      ) : q.error ? (
        <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
      ) : q.data ? (
        <>
          {q.data.items.map((t) => (
            <ActionRow
              key={t.id}
              title={t.plate}
              subtitle={[
                t.siteCode,
                t.materialName,
                t.stage === 'rejected' ? '拒收退厂' : queue === 'guard' ? '出门证已开具' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
              onPress={() =>
                router.push(
                  (queue === 'guard'
                    ? '/grain-intake/exit-check?trip=' +
                      t.id +
                      (t.stage === 'rejected' ? '&rejected=1' : '')
                    : '/grain-intake/trips/' + t.id) as Href,
                )
              }
            />
          ))}
          {!q.data.total ? <Text>暂无待办</Text> : null}
          {page > 1 ? <Button variant="ghost" label="上一页" onPress={() => setPage(page - 1)} /> : null}
          {page * 20 < q.data.total ? (
            <Button variant="ghost" label="下一页" onPress={() => setPage(page + 1)} />
          ) : null}
        </>
      ) : (
        <LoadingState />
      )}
    </ScreenScaffold>
  );
}
