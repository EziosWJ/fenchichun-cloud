import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import DashboardPage from '../../src/pages/DashboardPage';
import { paths } from '../../src/config/paths';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { renderWithProviders } from '../utils/renderWithProviders';

const notificationsApi = vi.hoisted(() => ({ getUnreadCount: vi.fn() }));
const announcementsApi = vi.hoisted(() => ({ listAnnouncements: vi.fn() }));
const monitoringApi = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn() }));
const analyticsApi = vi.hoisted(() => ({ analyticsOverview: vi.fn() }));
const weighbridgeApi = vi.hoisted(() => ({ taskSyncStatus: vi.fn() }));

vi.mock('../../src/features/notifications/api', () => notificationsApi);
vi.mock('../../src/features/announcements/api', () => announcementsApi);
vi.mock('../../src/features/monitoring/api', () => monitoringApi);
vi.mock('../../src/features/analytics/api', () => analyticsApi);
vi.mock('../../src/features/weighbridge/api', () => weighbridgeApi);

describe('DashboardPage 待回磅同步状态', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationsApi.getUnreadCount.mockResolvedValue(0);
    announcementsApi.listAnnouncements.mockResolvedValue({ items: [], total: 0 });
    useAuthStore.setState({
      user: {
        userId: 1,
        username: 'tester',
        nickname: '测试员',
        roles: [{ roleKey: 'USER', roleName: '业务员' }],
      } as never,
      menus: [
        {
          path: paths.weighbridgeTasks,
          menuName: '称重任务',
          component: 'weighbridge/tasks',
          visible: 1,
          children: [],
        },
      ] as never,
    });
  });

  it('全部厂区未同步时主数字显示 —，厂区卡片显示尚未同步', async () => {
    weighbridgeApi.taskSyncStatus.mockResolvedValue([
      { siteCode: 'F001', siteName: '一厂', lastSyncedAt: null, awaitingCount: null },
      { siteCode: 'F002', siteName: '二厂', lastSyncedAt: null, awaitingCount: null },
    ]);

    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText('已同步 0/2 个厂区')).toBeInTheDocument();
    const awaitingCard = screen.getByText('待回磅车辆').closest('.ant-card');
    expect(awaitingCard).toHaveTextContent('—');
    expect(screen.getAllByText('尚未同步').length).toBeGreaterThanOrEqual(2);
  });

  it('部分厂区同步、且某厂区滞后 >=5 分钟时正确区分 0 车、未同步与滞后', async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    weighbridgeApi.taskSyncStatus.mockResolvedValue([
      { siteCode: 'F001', siteName: '一厂', lastSyncedAt: tenMinutesAgo, awaitingCount: 0 },
      { siteCode: 'F002', siteName: '二厂', lastSyncedAt: null, awaitingCount: null },
    ]);

    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText('已同步 1/2 个厂区')).toBeInTheDocument();
    expect(screen.getByText('滞后')).toBeInTheDocument();
    expect(screen.getAllByText('尚未同步').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2);
  });
});
