import { Redirect } from 'expo-router';
import SettlementScreen from '@/features/settlement/SettlementScreen';
import { useAuthStore } from '@/stores/auth';

export default function SettlementRoute() {
  const identity = useAuthStore((state) => state.user?.appIdentity);
  return identity === 'customer' ? <Redirect href="/(customer)/bills" /> : <SettlementScreen />;
}
