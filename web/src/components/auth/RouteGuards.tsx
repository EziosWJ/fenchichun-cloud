import { useMemo, type ReactNode } from 'react';
import { useAuthStore } from '../../stores/useAuthStore';
import { collectMenuPaths } from '../../lib/menus';
import { ForbiddenPage } from '../../pages/ForbiddenPage';

export function MenuAccessGuard({ menuPath, children }: { menuPath: string; children: ReactNode }) {
  const menus = useAuthStore((state) => state.menus);
  const paths = useMemo(() => collectMenuPaths(menus), [menus]);

  if (!paths.has(menuPath)) {
    return (
      <ForbiddenPage
        description="当前账号可访问的菜单中没有这个页面。请联系管理员调整角色菜单后重新登录。"
      />
    );
  }
  return <>{children}</>;
}
