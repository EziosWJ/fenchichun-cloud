import { Alert, Button, Space } from 'antd';
import { useNavigate } from 'react-router-dom';
import { paths } from '../../../config/paths';
import { tons } from '../../../features/settlement/format';
import type { Ledger } from '../../../features/settlement/types';
import { collectMenuPaths } from '../../../lib/menus';
import { useAuthStore } from '../../../stores/useAuthStore';

interface SettlementStatusBannersProps {
  data: Ledger;
  showStartBanner?: boolean;
  showUnpricedBanner?: boolean;
}

export function SettlementStatusBanners({
  data,
  showStartBanner = true,
  showUnpricedBanner = false,
}: SettlementStatusBannersProps) {
  const navigate = useNavigate();
  const menus = useAuthStore((s) => s.menus);
  const menuPaths = collectMenuPaths(menus);

  const canOpen = menuPaths.has(paths.grainSettlementOpening);
  const canMergeParty = menuPaths.has(paths.weighbridgeParties);
  const canViewTickets = menuPaths.has(paths.grainSettlementTickets);

  const unpricedCount =
    data.unpricedCount ?? data.tickets.filter((t) => t.state === 'unpriced').length;
  const unmerged = data.unmergedTickets ?? 0;

  return (
    <Space orientation="vertical" size="small" style={{ width: '100%' }}>
      {showStartBanner && !data.start && (
        <Alert
          type="warning"
          showIcon
          title="财务尚未启用酒糟结算"
          action={
            canOpen ? (
              <Button size="small" type="primary" onClick={() => navigate(paths.grainSettlementOpening)}>
                前往启用
              </Button>
            ) : undefined
          }
        />
      )}
      {unmerged > 0 && (
        <Alert
          type="warning"
          showIcon
          title={`存在 ${unmerged} 张未归并临时主体的酒糟出库磅单`}
          action={
            canMergeParty ? (
              <Button
                size="small"
                onClick={() => navigate(paths.weighbridgeTemporaryParties)}
              >
                前往归并
              </Button>
            ) : undefined
          }
        />
      )}
      {showUnpricedBanner && unpricedCount > 0 && (
        <Alert
          type="warning"
          showIcon
          title={`待定价 ${unpricedCount} 车 · ${tons(data.total.unpriced)} 吨`}
          action={
            canViewTickets ? (
              <Button
                size="small"
                onClick={() => navigate(`${paths.grainSettlementTickets}?state=unpriced`)}
              >
                查看待定价
              </Button>
            ) : undefined
          }
        />
      )}
    </Space>
  );
}
