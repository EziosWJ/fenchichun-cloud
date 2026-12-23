import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import {
  Avatar,
  Badge,
  Breadcrumb,
  Button,
  Drawer,
  Dropdown,
  Grid,
  Layout,
  Menu,
  Space,
  Tabs,
  Tooltip,
  type MenuProps,
} from 'antd';
import {
  Bell,
  KeyRound,
  LogOut,
  Menu as MenuIcon,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  UserRound,
} from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BrandLogo } from '../generated/branding/BrandLogo';
import { appConfig } from '../config/app.config';
import { getMobileWebUrl } from '../config/env';
import { paths } from '../config/paths';
import { layoutTokens } from '../config/theme';
import { findRouteDefinition, getActiveMenuPath, getPageTitle, getTabKey } from '../config/routeUtils';
import { useAppPreferences } from '../app/AppProviders';
import { useAuthStore } from '../stores/useAuthStore';
import { HOME_TAB, useTabsStore, type PageTab } from '../stores/useTabsStore';
import { buildBreadcrumbs, canAccessRoute, menuTitleForPath } from '../lib/menus';
import { buildSidebarNavigation, findMenuParentKeys } from '../lib/navigation';
import { getUnreadCount } from '../features/notifications/api';
import { queryKeys } from '../lib/queryKeys';
import { connectMessages, useMessageEvents } from '../stores/useMessageEvents';
import styles from './AppLayout.module.css';

const { Sider } = Layout;
const COLLAPSE_STORAGE_KEY = 'admin-sidebar-collapsed';

/** 客户对账从菜单/页签进入时回到销售客户，但保留日期、厂区、物料等其它筛选。 */
function statementHrefWithoutDirection(href: string): string {
  const [pathname, search = ''] = href.split('?');
  const params = new URLSearchParams(search);
  params.delete('direction');
  const nextSearch = params.toString();
  return nextSearch ? `${pathname}?${nextSearch}` : pathname;
}

export default function AppLayout() {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const location = useLocation();
  const navigate = useNavigate();
  const { themeMode, toggleTheme } = useAppPreferences();
  const user = useAuthStore((state) => state.user);
  const menus = useAuthStore((state) => state.menus);
  const status = useAuthStore((state) => state.status);
  const logout = useAuthStore((state) => state.logout);
  const token = useAuthStore((state) => state.token);
  const queryClient = useQueryClient();
  const notificationVersion = useMessageEvents((state) => state.notificationVersion);

  const [collapsed, setCollapsed] = useState(() => {
    try {
      const stored = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
      return stored !== null ? stored === 'true' : window.innerWidth < 1200;
    } catch {
      return window.innerWidth < 1200;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const lastLocationPathRef = useRef(location.pathname);

  const tabs = useTabsStore((state) => state.tabs);
  const openTab = useTabsStore((state) => state.openTab);
  const closeTab = useTabsStore((state) => state.closeTab);
  const closeTabs = useTabsStore((state) => state.closeTabs);
  const [tabMenu, setTabMenu] = useState<{ tabKey: string; x: number; y: number } | null>(null);

  const matched = findRouteDefinition(location.pathname);
  const accessible = matched ? canAccessRoute(matched.route, menus) : false;
  const hasKnownRoute = Boolean(matched) && accessible;
  const activeMenuPath = getActiveMenuPath(location.pathname);
  const tabKey = getTabKey(location.pathname);
  const tabLabel = matched
    ? menuTitleForPath(location.pathname, menus, matched.route.label)
    : '页面未找到';
  const pageTitle = getPageTitle(location.pathname);
  const breadcrumbs = buildBreadcrumbs(location.pathname, menus);
  const navigation = useMemo(() => buildSidebarNavigation(menus), [menus]);
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  useEffect(() => {
    setOpenKeys((current) => [...new Set([...current, ...findMenuParentKeys(navigation.items, activeMenuPath)])]);
  }, [navigation, activeMenuPath]);
  const displayTabs =
    !hasKnownRoute || tabs.some((tab) => tab.key === tabKey)
      ? tabs
      : [
          ...tabs,
          {
            key: tabKey,
            label: tabLabel,
            href: `${location.pathname}${location.search}`,
            closable: tabKey !== HOME_TAB.key,
          },
        ];

  const tabMenuIndex = tabMenu
    ? displayTabs.findIndex((tab) => tab.key === tabMenu.tabKey)
    : -1;
  const tabMenuTab = tabMenuIndex >= 0 ? displayTabs[tabMenuIndex] : null;
  const tabMenuItems: MenuProps['items'] = [
    {
      key: 'close-left',
      label: '关闭左侧',
      disabled: !displayTabs.slice(0, Math.max(0, tabMenuIndex)).some((tab) => tab.closable),
    },
    {
      key: 'close-right',
      label: '关闭右侧',
      disabled: !displayTabs.slice(tabMenuIndex + 1).some((tab) => tab.closable),
    },
    {
      key: 'close-others',
      label: '关闭其他',
      disabled: !displayTabs.some(
        (tab) => tab.closable && tab.key !== tabMenuTab?.key,
      ),
    },
    { type: 'divider' },
    {
      key: 'close-all',
      label: '关闭所有',
      disabled: !displayTabs.some((tab) => tab.closable),
    },
  ];

  const unreadQuery = useQuery({
    queryKey: queryKeys.notifications.unread,
    queryFn: getUnreadCount,
    enabled: status === 'authenticated',
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (status !== 'authenticated' || !token) return;
    return connectMessages(token);
  }, [status, token]);

  useEffect(() => {
    if (notificationVersion === 0) return;
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({
      predicate: (query) =>
        Array.isArray(query.queryKey) &&
        typeof query.queryKey[0] === 'string' &&
        query.queryKey[0].startsWith('cs-'),
    });
    void queryClient.invalidateQueries({ queryKey: ['weighbridge', 'statements'] });
    void queryClient.invalidateQueries({ queryKey: ['weighbridge', 'statement-detail'] });
    void queryClient.invalidateQueries({ queryKey: ['weighbridge', 'statement-tickets'] });
  }, [notificationVersion, queryClient]);

  useEffect(() => {
    if (!hasKnownRoute) return;
    openTab({
      key: tabKey,
      label: tabLabel,
      href: `${location.pathname}${location.search}`,
      closable: tabKey !== HOME_TAB.key,
    });
  }, [hasKnownRoute, location.pathname, location.search, openTab, tabKey, tabLabel]);

  useEffect(() => {
    document.title = `${pageTitle} · ${appConfig.brandName}`;
  }, [pageTitle]);

  useEffect(() => {
    if (lastLocationPathRef.current === location.pathname) return;
    lastLocationPathRef.current = location.pathname;
    // 路由切换后把焦点交给主内容，键盘/读屏用户不会停留在已卸载的触发元素上。
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  const persistCollapsed = (value: boolean) => {
    try {
      window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(value));
    } catch {
      // 存储不可用时仍允许本次会话折叠。
    }
  };

  const handleToggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      persistCollapsed(next);
      return next;
    });
  };

  const setBreadcrumbRef = useCallback((node: { nativeElement: HTMLElement } | null) => {
    node?.nativeElement.setAttribute('aria-label', '面包屑');
  }, []);

  const handleMenuClick: MenuProps['onClick'] = ({ key }) => {
    const menuKey = String(key);
    const external = navigation.externalUrls.get(menuKey);
    if (external) {
      window.open(external, '_blank', 'noopener,noreferrer');
      return;
    }
    if (menuKey === paths.analyticsStatement) {
      const statementTab = tabs.find((tab) => tab.key === paths.analyticsStatement);
      navigate(
        statementTab ? statementHrefWithoutDirection(statementTab.href) : paths.analyticsStatement,
      );
    } else {
      navigate(menuKey);
    }
    setMobileMenuOpen(false);
  };

  const handleCloseTab = (targetKey: string) => {
    const index = displayTabs.findIndex((tab) => tab.key === targetKey);
    const closingActive = targetKey === tabKey;
    if (closingActive) {
      const fallback = displayTabs[index - 1] ?? displayTabs[index + 1] ?? HOME_TAB;
      closeTab(targetKey);
      navigate(fallback.href);
    } else {
      closeTab(targetKey);
    }
  };

  const navigateToTab = useCallback(
    (tab: PageTab) => {
      navigate(
        tab.key === paths.analyticsStatement
          ? statementHrefWithoutDirection(tab.href)
          : tab.href,
      );
    },
    [navigate],
  );

  const handleTabContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    const node = (event.target as HTMLElement).closest<HTMLElement>('[data-node-key]');
    if (!node) return;
    const key = (node.dataset.nodeKey ?? '').replaceAll('TABS_DQ', '"');
    if (!displayTabs.some((tab) => tab.key === key)) return;
    event.preventDefault();
    // 固定定位菜单，靠近视口边缘时向内收，避免被裁掉。
    const menuWidth = 176;
    const menuHeight = 196;
    setTabMenu({
      tabKey: key,
      x: Math.max(8, Math.min(event.clientX, window.innerWidth - menuWidth)),
      y: Math.max(8, Math.min(event.clientY, window.innerHeight - menuHeight)),
    });
  };

  const handleTabMenuClick: MenuProps['onClick'] = ({ key }) => {
    const target = tabMenuTab;
    setTabMenu(null);
    if (!target) return;
    const index = displayTabs.findIndex((tab) => tab.key === target.key);
    let closing: string[] = [];
    if (key === 'close-left') {
      closing = displayTabs
        .slice(0, index)
        .filter((tab) => tab.closable)
        .map((tab) => tab.key);
    } else if (key === 'close-right') {
      closing = displayTabs
        .slice(index + 1)
        .filter((tab) => tab.closable)
        .map((tab) => tab.key);
    } else if (key === 'close-others') {
      closing = displayTabs
        .filter((tab) => tab.closable && tab.key !== target.key)
        .map((tab) => tab.key);
    } else if (key === 'close-all') {
      closing = displayTabs.filter((tab) => tab.closable).map((tab) => tab.key);
    }
    if (!closing.length) return;
    closeTabs(closing);
    if (closing.includes(tabKey)) {
      navigateToTab(key === 'close-all' ? HOME_TAB : target);
    }
  };

  useEffect(() => {
    if (!tabMenu) return;
    const closeMenu = () => setTabMenu(null);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeMenu();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', closeMenu);
      window.removeEventListener('scroll', closeMenu, true);
    };
  }, [tabMenu]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const menu = (
    <Menu
      mode="inline"
      theme={themeMode}
      selectedKeys={[activeMenuPath]}
      openKeys={openKeys}
      onOpenChange={setOpenKeys}
      items={navigation.items}
      onClick={handleMenuClick}
      className={styles.sideMenu}
      aria-label="主导航"
    />
  );

  const collapseButton = (
    <Tooltip title={collapsed ? '展开侧边栏' : '折叠侧边栏'}>
      <Button
        type="text"
        size="small"
        aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
        aria-expanded={!collapsed}
        aria-controls="app-sider"
        icon={collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        onClick={handleToggleCollapsed}
      />
    </Tooltip>
  );

  const userMenuItems: MenuProps['items'] = [
    {
      key: 'profile',
      icon: <UserRound size={15} aria-hidden="true" />,
      label: '个人中心',
    },
    {
      key: 'password',
      icon: <KeyRound size={15} aria-hidden="true" />,
      label: '修改密码',
    },
    { type: 'divider' },
    {
      key: 'logout',
      danger: true,
      icon: <LogOut size={15} aria-hidden="true" />,
      label: '退出登录',
    },
  ];

  const handleUserMenuClick: MenuProps['onClick'] = ({ key }) => {
    if (key === 'profile') void navigate('/account/profile');
    if (key === 'password') void navigate('/account/change-password');
    if (key === 'logout') void handleLogout();
  };

  const isCustomer =
    user?.appIdentity === 'customer' ||
    (!user?.appIdentity && Boolean(user?.roles?.some((role) => role.roleCode === 'DG_CUSTOMER')));
  const blocked = user?.appIdentity ? user.appIdentity !== 'employee' : isCustomer;
  const mobileWebUrl = isCustomer ? getMobileWebUrl() : '';
  if (blocked) {
    return (
      <div className={styles.mobileOnly}>
        <div className={styles.mobileOnlyCard}>
          <h1>{isCustomer ? '请使用客户网页端或移动 APP' : '账号暂无法进入'}</h1>
          {!isCustomer ? (
            <p>账号未绑定有效客户或当前状态受限，请联系管理员。</p>
          ) : null}
          <div className={styles.mobileOnlyActions}>
            {mobileWebUrl ? (
              <Button type="primary" size="large" href={mobileWebUrl}>
                前往客户网页端
              </Button>
            ) : null}
            <Button
              type={mobileWebUrl ? 'default' : 'primary'}
              size="large"
              onClick={() => void handleLogout()}
            >
              退出登录
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Layout className={styles.shell}>
      <a className={styles.skipLink} href="#main-content">
        跳到主要内容
      </a>
      {!isMobile && (
        <Sider
          id="app-sider"
          width={layoutTokens.siderWidth}
          collapsedWidth={layoutTokens.siderCollapsedWidth}
          collapsible
          collapsed={collapsed}
          onCollapse={setCollapsed}
          theme={themeMode}
          className={styles.sider}
          trigger={null}
          aria-label="侧边导航"
        >
          <div className={`${styles.brand} ${collapsed ? styles.brandCollapsed : ''}`}>
            <BrandLogo
              placement={collapsed ? 'web.sidebarCollapsed' : 'web.sidebar'}
              background={themeMode}
              decorative={!collapsed}
              fallbackClassName={styles.brandMark}
            />
            {!collapsed && (
              <div className={styles.brandText}>
                <span className={styles.brandName} title={appConfig.brandName}>
                  {appConfig.brandName}
                </span>
                <span className={styles.brandSubtitle}>{appConfig.brandSubtitle}</span>
              </div>
            )}
            {collapseButton}
          </div>
          {menu}
          {!collapsed && <div className={styles.sidebarFoot}>{appConfig.sidebarCaption}</div>}
        </Sider>
      )}

      <Layout className={styles.main}>
        <div className={styles.stickyTop}>
          <header className={styles.header}>
            <div className={styles.heading}>
              {isMobile && (
                <Tooltip title="打开导航菜单">
                  <Button
                    type="text"
                    className={styles.headerIconButton}
                    aria-label="打开导航菜单"
                    aria-expanded={mobileMenuOpen}
                    icon={<MenuIcon size={20} />}
                    onClick={() => setMobileMenuOpen(true)}
                  />
                </Tooltip>
              )}
              <Breadcrumb
                ref={setBreadcrumbRef}
                className={styles.breadcrumb}
                items={(isMobile ? breadcrumbs.slice(-2) : breadcrumbs).map((item, index, list) => ({
                  title:
                    item.href && index < list.length - 1 ? (
                      <Link to={item.href}>{item.label}</Link>
                    ) : (
                      item.label
                    ),
                }))}
              />
            </div>
            <Space size="small">
              <Tooltip title="我的通知">
                <Badge count={unreadQuery.data ?? 0} size="small" overflowCount={99}>
                  <Button
                    type="text"
                    className={styles.headerIconButton}
                    aria-label="我的通知"
                    onClick={() => navigate('/notifications')}
                    icon={<Bell size={18} />}
                  />
                </Badge>
              </Tooltip>
              <Tooltip title={themeMode === 'dark' ? '切换浅色主题' : '切换深色主题'}>
                <Button
                  type="text"
                  className={styles.headerIconButton}
                  aria-label={themeMode === 'dark' ? '切换浅色主题' : '切换深色主题'}
                  aria-pressed={themeMode === 'dark'}
                  icon={themeMode === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                  onClick={toggleTheme}
                />
              </Tooltip>
              <Dropdown menu={{ items: userMenuItems, onClick: handleUserMenuClick }} trigger={['click']} placement="bottomRight">
                <Button type="text" className={styles.headerIconButton} aria-label="账号菜单" style={{ width: 'auto', paddingInline: 8 }}>
                  <Space size={8}>
                    <Avatar size={28} style={{ background: appConfig.platformColor }}>
                      {(user?.nickname || user?.username || 'U').slice(0, 1)}
                    </Avatar>
                    <span style={{ maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {user?.nickname || user?.username}
                    </span>
                  </Space>
                </Button>
              </Dropdown>
            </Space>
          </header>

          <nav
            className={styles.tabBar}
            aria-label="已打开的页面"
            onContextMenu={handleTabContextMenu}
          >
            <Tabs
              type="editable-card"
              hideAdd
              size="small"
              tabBarGutter={8}
              activeKey={tabKey}
              onChange={(key) => {
                const tab = displayTabs.find((item) => item.key === key);
                if (tab) navigateToTab(tab);
              }}
              onEdit={(targetKey, action) => {
                if (action === 'remove') handleCloseTab(String(targetKey));
              }}
              items={displayTabs.map((tab) => ({
                key: tab.key,
                label: tab.label,
                closable: tab.closable,
              }))}
              className={styles.tabs}
              locale={{ removeAriaLabel: '关闭标签', dropdownAriaLabel: '更多标签' }}
            />
          </nav>
        </div>

        {tabMenu && tabMenuTab && (
          <>
            <div
              className={styles.tabMenuBackdrop}
              onPointerDown={() => setTabMenu(null)}
              onContextMenu={(event) => {
                event.preventDefault();
                setTabMenu(null);
              }}
            />
            <div
              className={styles.tabContextMenu}
              style={{ left: tabMenu.x, top: tabMenu.y }}
            >
              <Menu
                mode="vertical"
                selectable={false}
                items={tabMenuItems}
                onClick={handleTabMenuClick}
                className={styles.tabContextMenuList}
                aria-label="标签页操作"
              />
            </div>
          </>
        )}

        <main
          id="main-content"
          ref={mainRef}
          className={`${styles.content} ${collapsed ? styles.contentCollapsed : ''}`}
          tabIndex={-1}
          aria-label={pageTitle}
        >
          <Outlet />
        </main>
        <footer className={styles.footer}>{appConfig.footerText}</footer>
      </Layout>

      {isMobile && (
        <Drawer
          title={
            <div className={styles.drawerBrand}>
              <BrandLogo placement="web.drawer" background={themeMode} decorative fallbackClassName={styles.brandMark} />
              <div className={styles.brandText}>
                <span className={styles.brandName}>{appConfig.brandName}</span>
                <span className={styles.brandSubtitle}>{appConfig.brandSubtitle}</span>
              </div>
            </div>
          }
          placement="left"
          open={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
          size={layoutTokens.siderWidth}
          styles={{ body: { padding: 8 } }}
          destroyOnHidden
        >
          {menu}
        </Drawer>
      )}
    </Layout>
  );
}
