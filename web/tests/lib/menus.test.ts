import { describe, expect, it } from 'vitest';
import { buildSidebarNavigation, findMenuParentKeys } from '../../src/lib/navigation';
import type { CurrentUserMenu } from '../../src/types/auth';

function node(overrides: Partial<CurrentUserMenu>): CurrentUserMenu {
  return {
    id: 1,
    parentId: 0,
    menuName: '节点',
    menuType: 'MENU',
    path: '/',
    component: null,
    externalUrl: null,
    icon: 'User',
    permissionCode: null,
    sortOrder: 1,
    visible: 1,
    children: [],
    ...overrides,
  };
}

describe('sidebar navigation', () => {
  it('builds static workbench and message entries plus backend menus', () => {
    const navigation = buildSidebarNavigation([
      node({ id: 10, menuName: '用户管理', path: '/system/user', component: 'system/user/index' }),
    ]);
    const keys = JSON.stringify(navigation.items);
    expect(keys).toContain('/dashboard');
    expect(keys).toContain('/notifications');
    expect(keys).toContain('/system/user');
    expect(keys).not.toContain('/system/notification');
  });

  it('renders backend directories after workbench and messages in backend order and ignores BUTTON nodes', () => {
    const navigation = buildSidebarNavigation([
      node({
        id: 20,
        menuName: '运维与日志',
        menuType: 'DIR',
        path: '/ops',
        children: [
          node({ id: 21, parentId: 20, menuName: '登录日志', path: '/system/login-log', component: 'system/login-log/index' }),
        ],
      }),
      node({
        id: 1,
        menuName: '原粮入厂',
        menuType: 'DIR',
        path: '/grain-intake',
        children: [
          node({
            id: 2,
            parentId: 1,
            menuName: '流转单',
            path: '/grain-intake/trips',
            component: 'grain-intake/trips/index',
            children: [
              node({ id: 3, parentId: 2, menuName: '确认卸粮', menuType: 'BUTTON', visible: 0, permissionCode: 'grain-intake:unload' }),
            ],
          }),
        ],
      }),
    ]);
    const serialized = JSON.stringify(navigation.items);
    expect(serialized).not.toContain('确认卸粮');
    expect(serialized).toContain('/grain-intake/trips');
    expect(serialized).toContain('/system/login-log');
    const topKeys = navigation.items?.map((item) => (item as { key?: string })?.key);
    expect(topKeys).toEqual(['/dashboard', 'messages', 'dir:20', 'dir:1']);
  });

  it('groups messages and finds the parent of the active page', () => {
    const navigation = buildSidebarNavigation([
      node({ id: 22, menuType: 'DIR', path: '/weighbridge', children: [
        node({ id: 23, path: '/weighbridge/tickets', component: 'weighbridge/tickets/index' }),
      ] }),
    ]);
    expect(findMenuParentKeys(navigation.items, '/notifications')).toEqual(['messages']);
    expect(findMenuParentKeys(navigation.items, '/weighbridge/tickets')).toEqual(['dir:22']);
    expect(findMenuParentKeys(navigation.items, '/dashboard')).toEqual([]);
  });

  it('filters unregistered components, empty directories and hidden menus, and keeps external links', () => {
    const menus: CurrentUserMenu[] = [
      node({ id: 1, menuName: '未注册页面', path: '/missing', component: 'missing/page' }),
      node({
        id: 2,
        menuName: '空目录',
        menuType: 'DIR',
        path: '/empty',
        component: null,
      }),
      node({ id: 3, menuName: '隐藏页面', path: '/system/user', component: 'system/user/index', visible: 0 }),
      node({
        id: 4,
        menuName: '外部文档',
        menuType: 'LINK',
        path: '',
        externalUrl: 'https://example.com/docs',
      }),
    ];
    const navigation = buildSidebarNavigation(menus);
    const serialized = JSON.stringify(navigation.items);
    expect(serialized).not.toContain('/missing');
    expect(serialized).not.toContain('/empty');
    expect(serialized).not.toContain('/system/user');
    expect(navigation.externalUrls.get('external:4')).toBe('https://example.com/docs');
  });
});
