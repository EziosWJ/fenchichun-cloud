import { useQuery } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/auth';
import { ledger } from './api';

export function useLedger(from = '', to = '') {
  const { user, sessionVersion } = useAuthStore();
  return useQuery({
    queryKey: ['grain-settlement', sessionVersion, user?.customerParty, from, to],
    retry: false,
    gcTime: 0,
    staleTime: 0,
    enabled: user?.appIdentity === 'customer',
    queryFn: async () => {
      const data = await ledger({ from, to });
      if (
        !data.access.customer ||
        data.access.party !== user?.customerParty ||
        data.access.confirm ||
        data.access.finance ||
        data.access.owner ||
        data.access.admin
      ) {
        if (useAuthStore.getState().sessionVersion === sessionVersion)
          void useAuthStore.getState().refreshContext();
        throw new Error('绑定已变化，请重新进入');
      }
      return { ...data, tickets: data.tickets ?? [], payments: data.payments ?? [] };
    },
  });
}
