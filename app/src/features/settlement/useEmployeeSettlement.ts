import { useMemo, useRef } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from '@/components/feedback';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { queryClient } from '@/lib/query';
import { generateIdempotencyKey, normalizeApiError } from '@/services/api';
import { useAuthStore } from '@/stores/auth';
import { executeWithKey, ledger } from './api';
import type { SettlementFilters } from './SettlementFilterSheet';

export function useEmployeeSettlement(
  filters: SettlementFilters = { party: '', from: '', to: '' },
  onSuccess?: (action: string) => void,
) {
  const user = useAuthStore((s) => s.user);
  const version = useAuthStore((s) => s.sessionVersion);
  const { isOffline } = useNetworkStatus();

  const q = useQuery({
    queryKey: ['grain-settlement', version, user?.id, filters],
    queryFn: () => ledger(filters as unknown as Record<string, string>),
    retry: false,
    gcTime: 0,
  });

  const data = q.data;
  const attempt = useRef<{ payload: string; key: string } | null>(null);
  const current = () => useAuthStore.getState().sessionVersion === version;

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => {
      const payload = JSON.stringify(body);
      if (attempt.current?.payload !== payload) {
        attempt.current = { payload, key: generateIdempotencyKey() };
      }
      return executeWithKey(body, attempt.current.key);
    },
    retry: false,
  });

  const runCommand = async (body: Record<string, unknown>): Promise<boolean> => {
    if (isOffline || mutation.isPending || q.isFetching || q.error) return false;
    try {
      await mutation.mutateAsync(body);
      attempt.current = null;
      if (!current()) return false;
      await Promise.all([
        q.refetch(),
        queryClient.invalidateQueries({ queryKey: ['messages'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace'] }),
      ]);
      if (!current()) return false;

      const action = typeof body.action === 'string' ? body.action : '';
      onSuccess?.(action);
      switch (action) {
        case 'confirm':
          toast.success('已确认收款');
          break;
        case 'return':
          toast.success('已退回付款凭证');
          break;
        case 'price':
          toast.success('单价已更新');
          break;
        default:
          toast.success('操作成功');
      }
      return true;
    } catch (e) {
      if (!current()) return false;
      const error = normalizeApiError(e);
      const uncertain = ['timeout', 'server', 'network'].includes(error.kind);
      if (!uncertain) attempt.current = null;
      void q.refetch();
      if (uncertain) {
        toast.warning('结果未确认，请先核对付款记录或单价', error.message);
      } else {
        toast.error('操作失败', error.message);
      }
      return false;
    }
  };

  const ticketCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: 0,
      open: 0,
      unpriced: 0,
      pending: 0,
      paid: 0,
    };
    for (const t of data?.tickets ?? []) {
      counts.all = (counts.all ?? 0) + 1;
      counts[t.state] = (counts[t.state] ?? 0) + 1;
    }
    return counts;
  }, [data?.tickets]);

  const paymentCounts = useMemo(() => {
    const counts = {
      all: 0,
      todo: 0,
      submitted: 0,
      confirmed: 0,
      received: 0,
      paid: 0,
      closed: 0,
      returned: 0,
    };
    for (const p of data?.payments ?? []) {
      counts.all += 1;
      if (p.state === 'submitted') {
        counts.submitted += 1;
        counts.todo += 1;
      } else if (p.state === 'confirmed') {
        counts.confirmed += 1;
        counts.received += 1;
      } else if (p.state === 'paid') {
        counts.paid += 1;
        counts.received += 1;
      } else if (p.state === 'returned') {
        counts.returned += 1;
        counts.closed += 1;
      } else if (p.state === 'withdrawn') {
        counts.closed += 1;
      }
    }
    return counts;
  }, [data?.payments]);

  const disabled = isOffline || mutation.isPending || q.isFetching || Boolean(q.error);

  return {
    q,
    data,
    mutation,
    runCommand,
    disabled,
    isOffline,
    ticketCounts,
    paymentCounts,
  };
}
