import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Spin } from 'antd';
import { paths } from '../../config/paths';
import { ledger } from '../../features/settlement/api';
import { collectMenuPaths, walkMenus } from '../../lib/menus';
import { useAuthStore } from '../../stores/useAuthStore';
import { useTabsStore } from '../../stores/useTabsStore';
import { ForbiddenPage } from '../ForbiddenPage';

export default function SettlementEntryPage() {
  const navigate = useNavigate();
  const menus = useAuthStore((s) => s.menus);
  const status = useAuthStore((s) => s.status);
  const closeTab = useTabsStore((s) => s.closeTab);

  const menuPaths = useMemo(() => collectMenuPaths(menus), [menus]);
  const firstAvailable = useMemo(() => {
    let first: string | undefined;
    walkMenus(menus, (menu) => {
      if (
        !first &&
        menu.visible === 1 &&
        menu.menuType === 'MENU' &&
        menu.path?.startsWith(`${paths.grainSettlement}/`)
      ) {
        first = menu.path;
      }
    });
    return first;
  }, [menus]);
  const canOpening = menuPaths.has(paths.grainSettlementOpening);

  const q = useQuery({
    queryKey: ['dg-entry-check'],
    queryFn: () => ledger({}),
    enabled: status === 'authenticated' && Boolean(firstAvailable) && canOpening,
    retry: false,
  });

  useEffect(() => {
    if (status !== 'authenticated' || !firstAvailable) return;
    if (canOpening && q.isPending) return;

    const target =
      canOpening && q.data && !q.data.start && q.data.access.finance
        ? paths.grainSettlementOpening
        : firstAvailable;

    closeTab(paths.grainSettlement);
    navigate(target, { replace: true });
  }, [status, firstAvailable, canOpening, q.isPending, q.data, closeTab, navigate]);

  if (status === 'authenticated' && !firstAvailable) {
    return (
      <ForbiddenPage description="当前账号可访问的菜单中没有酒糟结算页面。请联系管理员调整角色菜单后重新登录。" />
    );
  }

  return (
    <div className="routeLoading" aria-live="polite" aria-busy="true">
      <Spin size="large" />
    </div>
  );
}
