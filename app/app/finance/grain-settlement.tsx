import { Redirect, useLocalSearchParams } from 'expo-router';
import SettlementScreen from '@/features/settlement/SettlementScreen';
import { useAuthStore } from '@/stores/auth';

export default function SettlementRoute() {
  const user = useAuthStore((state) => state.user);
  const identity = user?.appIdentity;
  const canConfirm = Boolean(user?.moduleIds?.includes('grain-settlement-confirm'));
  const params = useLocalSearchParams<{
    pending?: string;
    payment?: string;
    price?: string;
  }>();

  if (identity === 'customer') {
    if (params.payment) {
      return <Redirect href={`/customer-payment-detail?id=${params.payment}`} />;
    }
    return <Redirect href="/(customer)/settle" />;
  }

  if (canConfirm && params.payment) {
    return <Redirect href={`/finance/grain-settlement-confirm/${params.payment}`} />;
  }

  if (canConfirm && params.pending === '1') {
    return <Redirect href="/finance/grain-settlement-confirm" />;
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
