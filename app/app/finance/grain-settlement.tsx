import { Redirect, useLocalSearchParams } from 'expo-router';
import SettlementScreen from '@/features/settlement/SettlementScreen';
import { useAuthStore } from '@/stores/auth';

export default function SettlementRoute() {
  const identity = useAuthStore((state) => state.user?.appIdentity);
  const params = useLocalSearchParams<{
    pending?: string;
    payment?: string;
    price?: string;
  }>();

  if (identity === 'customer') {
    if (params.payment) {
      return <Redirect href={`/(customer)/records?payment=${params.payment}`} />;
    }
    return <Redirect href="/(customer)/settle" />;
  }

  if (params.pending === '1' || params.payment) {
    const query = new URLSearchParams();
    if (params.pending) query.set('pending', params.pending);
    if (params.payment) query.set('payment', params.payment);
    return <Redirect href={`/finance/grain-settlement-records?${query.toString()}`} />;
  }

  if (params.price === '1') {
    return <Redirect href="/finance/grain-settlement-pricing" />;
  }

  return <SettlementScreen />;
}
