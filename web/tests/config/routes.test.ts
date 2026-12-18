import { describe, expect, it } from 'vitest';
import { routeDefinitions } from '../../src/config/routes';
import {
  findRouteDefinition,
  getActiveMenuPath,
  getBreadcrumbs,
} from '../../src/config/routeUtils';
import { canAccessRoute, collectMenuPaths } from '../../src/lib/menus';
import type { CurrentUser, CurrentUserMenu } from '../../src/types/auth';

const BACKEND_MENU_COMPONENTS = [
  'system/user/index',
  'system/role/index',
  'system/menu/index',
  'system/dept/index',
  'system/dict/index',
  'system/config/index',
  'system/file/index',
  'system/login-log/index',
  'system/oper-log/index',
  'system/notification/index',
  'system/announcement/index',
  'monitor/server/index',
  'weighbridge/analytics/statement/index',
  'distiller-grains/index',
  'material-stats/wood-chips/index',
  'material-stats/other/index',
  'material-stats/koji/index',
  'grain-settlement/summary/index',
  'grain-settlement/tickets/index',
  'grain-settlement/payments/index',
  'grain-settlement/receipts/index',
  'grain-settlement/prices/index',
  'grain-settlement/accounts/index',
  'grain-settlement/opening/index',
];

function menu(path: string, component: string | null = null): CurrentUserMenu {
  return {
    id: 1,
    parentId: 0,
    menuName: path,
    menuType: 'MENU',
    path,
    component,
    icon: null,
    permissionCode: null,
    sortOrder: 1,
    visible: 1,
    children: [],
  };
}

const admin: CurrentUser = {
  id: 1,
  username: 'admin',
  nickname: '管理员',
  roles: [{ id: 1, roleName: '超级管理员', roleCode: 'ADMIN' }],
};

const viewer: CurrentUser = {
  id: 2,
  username: 'viewer',
  nickname: '访客',
  roles: [{ id: 2, roleName: '只读', roleCode: 'VIEWER' }],
};

void admin;

describe('local route and backend menu mapping', () => {
  it('registers a local page for every backend system menu component', () => {
    BACKEND_MENU_COMPONENTS.forEach((component) => {
      expect(
        routeDefinitions.some((route) => route.menuComponent === component),
        `missing local page for ${component}`,
      ).toBe(true);
    });
  });

  it('keeps menu path and local route path consistent', () => {
    routeDefinitions
      .filter((route) => route.menuPath)
      .forEach((route) => {
        expect(findRouteDefinition(route.menuPath!)?.route.path).toBe(route.parentPath ?? route.path);
      });
  });

  it('resolves details and tabs to their parent menu entry', () => {
    expect(findRouteDefinition('/notifications/12')?.route.path).toBe('/notifications/:id');
    expect(getActiveMenuPath('/notifications/12')).toBe('/notifications');
    expect(getActiveMenuPath('/system/user')).toBe('/system/user');
  });

  it('guards grain detail URLs with their parent menu permissions', () => {
    for (const path of ['/grain-intake/trips', '/grain-intake/permits']) {
      const detail = findRouteDefinition(`${path}/1`)!.route;
      expect(canAccessRoute(detail, [])).toBe(false);
      expect(canAccessRoute(detail, [menu(path)])).toBe(true);
      expect(getActiveMenuPath(`${path}/1`)).toBe(path);
    }
  });

  it('builds breadcrumbs from the backend menu hierarchy', () => {
    const menus: CurrentUserMenu[] = [
      {
        ...menu('/system'),
        id: 1,
        menuName: '系统管理',
        menuType: 'DIR',
        children: [{ ...menu('/system/user', 'system/user/index'), id: 2, parentId: 1, menuName: '用户管理' }],
      },
    ];
    expect(getBreadcrumbs('/system/user')).toEqual([{ label: '工作台', href: '/dashboard' }, { label: '用户管理' }]);
    expect(collectMenuPaths(menus).has('/system/user')).toBe(true);
  });

  it('guards routes solely by backend menus without adminOnly overrides', () => {
    const menus = [
      menu('/system/user', 'system/user/index'),
      menu('/system/notification', 'system/notification/index'),
      menu('/analytics/reconciliation', 'weighbridge/analytics/statement/index'),
    ];
    const userRoute = routeDefinitions.find((route) => route.path === '/system/user')!;
    const roleRoute = routeDefinitions.find((route) => route.path === '/system/role')!;
    const notifAdminRoute = routeDefinitions.find((route) => route.path === '/system/notification')!;
    const statementDetail = routeDefinitions.find((route) => route.path === '/analytics/reconciliation/detail')!;

    expect(canAccessRoute(userRoute, menus)).toBe(true);
    expect(canAccessRoute(roleRoute, menus)).toBe(false);
    expect(canAccessRoute(notifAdminRoute, menus)).toBe(true);
    expect(canAccessRoute(notifAdminRoute, [])).toBe(false);
    expect(canAccessRoute(statementDetail, menus)).toBe(true);
    expect(canAccessRoute(statementDetail, [])).toBe(false);
    void viewer;
  });

  it('registers menu-driven notification, announcement and cloud sync routes', () => {
    const syncRoute = routeDefinitions.find((item) => item.menuComponent === 'weighbridge/sync/index');
    expect(syncRoute?.path).toBe('/weighbridge/sync');
    expect(syncRoute?.menuPath).toBe('/weighbridge/sync');
    const notifRoute = routeDefinitions.find((item) => item.menuComponent === 'system/notification/index');
    expect(notifRoute?.path).toBe('/system/notification');
    expect(notifRoute?.hideInMenu).toBeFalsy();
  });

  it('guards each grain-settlement menu individually', () => {
    const gmMenus = [
      menu('/grain-settlement/summary', 'grain-settlement/summary/index'),
      menu('/grain-settlement/tickets', 'grain-settlement/tickets/index'),
      menu('/grain-settlement/payments', 'grain-settlement/payments/index'),
      menu('/grain-settlement/prices', 'grain-settlement/prices/index'),
    ];
    const summaryRoute = routeDefinitions.find((r) => r.path === '/grain-settlement/summary')!;
    const receiptsRoute = routeDefinitions.find((r) => r.path === '/grain-settlement/receipts')!;
    const accountsRoute = routeDefinitions.find((r) => r.path === '/grain-settlement/accounts')!;
    const openingRoute = routeDefinitions.find((r) => r.path === '/grain-settlement/opening')!;
    expect(canAccessRoute(summaryRoute, gmMenus)).toBe(true);
    expect(canAccessRoute(receiptsRoute, gmMenus)).toBe(false);
    expect(canAccessRoute(accountsRoute, gmMenus)).toBe(false);
    expect(canAccessRoute(openingRoute, gmMenus)).toBe(false);
  });
});
