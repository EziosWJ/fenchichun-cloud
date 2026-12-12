import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DistillerGrainsPage from '../../src/pages/distiller-grains/DistillerGrainsPage';
import { renderWithProviders } from '../utils/renderWithProviders';

const api = vi.hoisted(() => ({ distillerGrainsStats: vi.fn(), exportDistillerGrains: vi.fn() }));
const tickets = vi.hoisted(() => ({ ticketDetail: vi.fn(), ticketPrintSheet: vi.fn() }));
const download = vi.hoisted(() => ({ downloadBlob: vi.fn() }));
vi.mock('../../src/features/distiller-grains/api', () => api);
vi.mock('../../src/features/weighbridge/api', () => tickets);
vi.mock('../../src/features/analytics/download', () => download);

const today = {
  from: '2026-11-24',
  to: '2026-11-24',
  totalNetMilliTonne: 73400,
  ticketCount: 3,
  days: [{ date: '2026-11-24', ticketCount: 3, netMilliTonne: 73400 }],
  records: [
    { ticketNo: 'T1', siteCode: 'F001', issuedAt: '2026-11-24T08:10:00+08:00', plate: '晋A8K201', partyCode: 'C-P-0031', partyName: '张帅', netMilliTonne: 24500 },
    { ticketNo: 'T2', siteCode: 'F001', issuedAt: '2026-11-24T10:40:00+08:00', plate: '晋A6M738', partyCode: 'C-P-0066', partyName: '郝耀忠', netMilliTonne: 30200 },
    { ticketNo: 'T3', siteCode: 'F001', issuedAt: '2026-11-24T14:05:00+08:00', plate: '晋A3T526', partyCode: 'C-P-0031', partyName: '张帅', netMilliTonne: 18700 },
  ],
  customers: [
    { code: 'C-P-0031', name: '张帅' },
    { code: 'C-P-0066', name: '郝耀忠' },
  ],
};

const detail = {
  siteCode: 'F001',
  status: 'valid',
  ticket: {
    ticketNo: 'T1',
    title: '酒厂过磅单',
    plate: '晋A8K201',
    direction: 'outbound',
    materialCode: 'C-M-0006',
    materialName: '酒糟',
    materialSpec: '',
    partyCode: 'C-P-0031',
    partyName: '张帅',
    firstConfirmedAt: '2026-11-24T08:02:00+08:00',
    secondConfirmedAt: '2026-11-24T08:10:00+08:00',
    issuedAt: '2026-11-24T08:10:00+08:00',
    originalGross: '30.000',
    originalTare: '5.500',
    finalGross: '30.000',
    finalTare: '5.500',
    finalNet: '24.500',
    netAdjustment: '0',
    netAdjustmentMode: 'none',
    netAdjustments: null,
    previousTicketNo: null,
    previousFinalGross: null,
    previousFinalTare: null,
    grossSource: 'collected',
    tareSource: 'collected',
    adjustmentRemark: '',
    adjustedBy: null,
    adjustedAt: null,
    driver: '李师傅',
    driverPhone: '13800000000',
    contactName: '',
    contactPhone: '',
    issuerName: '王操作',
  },
  voidReason: null,
  voidedBy: null,
  voidedAt: null,
};

const sheet = {
  template: 'weighing-compact-v2',
  widthMm: 241,
  heightMm: 93,
  layers: 5,
  title: '酒厂过磅单',
  marks: [],
  rows: [
    [{ label: '单号', value: 'T1' }],
    [{ label: '车牌', value: '晋A8K201' }, { label: '业务', value: '出厂装货' }],
    [{ label: '收货方', value: '张帅' }, { label: '物料', value: '酒糟' }],
    [{ label: '毛重（吨）', value: '30.000' }, { label: '皮重（吨）', value: '5.500' }, { label: '净重（吨）', value: '24.500' }],
    [{ label: '首次称重', value: '2026-11-24 08:02:00' }, { label: '二次称重', value: '2026-11-24 08:10:00' }],
    [{ label: '操作员', value: '王操作' }, { label: '司机签字', value: '________________' }],
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.distillerGrainsStats.mockResolvedValue(today);
  api.exportDistillerGrains.mockResolvedValue(new Blob(['a']));
  tickets.ticketDetail.mockResolvedValue(detail);
  tickets.ticketPrintSheet.mockResolvedValue(sheet);
  download.downloadBlob.mockReset();
});

describe('酒糟统计', () => {
  it('本日出库展示合计吨数、车次与逐车记录', async () => {
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/today' });
    expect((await screen.findAllByText('73.40')).length).toBeGreaterThan(0);
    expect(screen.getByText('出库车次')).toBeInTheDocument();
    expect(screen.getAllByText('晋A8K201').length).toBeGreaterThan(0);
    expect(screen.getAllByText('张帅').length).toBeGreaterThan(0);
    expect(api.distillerGrainsStats).toHaveBeenCalledWith(expect.objectContaining({ period: 'today' }));
  });

  it('本周出库在每日分组下直接展示逐车记录，不再弹窗', async () => {
    api.distillerGrainsStats.mockResolvedValue({
      ...today,
      from: '2026-11-23',
      to: '2026-11-24',
      totalNetMilliTonne: 132900,
      ticketCount: 5,
      days: [
        { date: '2026-11-23', ticketCount: 2, netMilliTonne: 59500 },
        { date: '2026-11-24', ticketCount: 3, netMilliTonne: 73400 },
      ],
      records: [
        { ticketNo: 'W1', siteCode: 'F001', issuedAt: '2026-11-23T09:00:00+08:00', plate: '晋A11111', partyCode: 'C-P-0031', partyName: '张帅', netMilliTonne: 30000 },
        { ticketNo: 'W2', siteCode: 'F001', issuedAt: '2026-11-23T11:00:00+08:00', plate: '晋A22222', partyCode: 'C-P-0066', partyName: '郝耀忠', netMilliTonne: 29500 },
        ...today.records,
      ],
    });
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/week' });
    expect(await screen.findByText('晋A11111')).toBeInTheDocument();
    expect(screen.getByText('晋A22222')).toBeInTheDocument();
    expect(screen.getByText('11月23日 周一')).toBeInTheDocument();
    expect(screen.queryByText('11月23日出库明细')).not.toBeInTheDocument();
    expect(api.distillerGrainsStats).toHaveBeenCalledTimes(1);
    expect(api.distillerGrainsStats).toHaveBeenCalledWith(expect.objectContaining({ period: 'week' }));
  });

  it('凌晨 03:00 前的记录归入前一业务日并展示实际日期', async () => {
    api.distillerGrainsStats.mockResolvedValue({
      ...today,
      totalNetMilliTonne: 98400,
      ticketCount: 4,
      days: [{ date: '2026-11-24', ticketCount: 4, netMilliTonne: 98400 }],
      records: [
        ...today.records,
        { ticketNo: 'T4', siteCode: 'F001', issuedAt: '2026-11-25T02:10:00+08:00', plate: '晋A00001', partyCode: 'C-P-0031', partyName: '张帅', netMilliTonne: 25000 },
      ],
    });
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/today' });
    expect((await screen.findAllByText('98.40')).length).toBeGreaterThan(0);
    expect(screen.getByText('晋A00001')).toBeInTheDocument();
    expect(screen.getByText('11月25日 02:10')).toBeInTheDocument();
  });

  it('UTC Z 时间戳按北京时间与 03:00 业务日切分，并传递 dateMode', async () => {
    api.distillerGrainsStats.mockResolvedValue({
      ...today,
      totalNetMilliTonne: 20000,
      ticketCount: 1,
      days: [{ date: '2026-11-24', ticketCount: 1, netMilliTonne: 20000 }],
      records: [
        {
          ticketNo: 'TZ1',
          siteCode: 'F001',
          // 2026-11-24T18:30:00Z === 2026-11-25 02:30:00+08:00（属 11-24 业务日）
          issuedAt: '2026-11-24T18:30:00Z',
          plate: '晋AZ9999',
          partyCode: 'C-P-0031',
          partyName: '张帅',
          netMilliTonne: 20000,
        },
      ],
    });
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/today' });
    expect(await screen.findByText('晋AZ9999')).toBeInTheDocument();
    expect(screen.getByText('11月24日 周二')).toBeInTheDocument();
    expect(screen.getByText('11月25日 02:30')).toBeInTheDocument();
    expect(api.distillerGrainsStats).toHaveBeenCalledWith(
      expect.objectContaining({ period: 'today', dateMode: 'business' }),
    );
  });

  it('导出当前筛选为 Excel 可打开的表格', async () => {
    const user = userEvent.setup();
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/today' });
    await screen.findAllByText('73.40');
    await user.click(screen.getByRole('button', { name: '导出 Excel' }));
    await waitFor(() => expect(download.downloadBlob).toHaveBeenCalledWith(expect.any(Blob), '酒糟统计-2026-11-24至2026-11-24.csv'));
    expect(api.exportDistillerGrains).toHaveBeenCalledWith(
      expect.objectContaining({ period: 'today', dateMode: 'business', exportVersion: 2 }),
    );
  });

  it('详细查询提供日期范围并按时间段请求', async () => {
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/detail' });
    expect(await screen.findByPlaceholderText('开始日期')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('结束日期')).toBeInTheDocument();
    expect(api.distillerGrainsStats).toHaveBeenCalledWith(expect.objectContaining({ period: 'range', from: expect.any(String), to: expect.any(String) }));
  });

  it('逐车详情使用弹窗，磅单弹窗只展示单据', async () => {
    const user = userEvent.setup();
    renderWithProviders(<DistillerGrainsPage />, { route: '/distiller-grains/today' });
    await screen.findAllByText('73.40');
    await user.click(screen.getAllByRole('button', { name: '详情' })[0]);
    expect(await screen.findByText('出库详情 · T1')).toBeInTheDocument();
    expect(tickets.ticketDetail).toHaveBeenCalledWith('F001', 'T1');
    expect(await screen.findByText('李师傅 / 13800000000')).toBeInTheDocument();
    expect((await screen.findAllByText('王操作')).length).toBeGreaterThan(0);
    expect(document.querySelector('.ant-modal')).not.toBeNull();
    await user.click(screen.getAllByRole('button', { name: '关闭' })[0]);

    await user.click(screen.getAllByRole('button', { name: '磅单' })[0]);
    expect((await screen.findAllByText('酒厂过磅单')).length).toBeGreaterThan(0);
    expect(tickets.ticketPrintSheet).toHaveBeenCalledWith('F001', 'T1');
    expect(screen.getAllByText(/毛重（吨）/).length).toBeGreaterThan(0);
    expect(await screen.findByText('过磅单 · T1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '打印过磅单' })).not.toBeInTheDocument();
    expect(screen.queryByText('24.50 吨')).not.toBeInTheDocument();
    expect(screen.queryByText(/电子预览/)).not.toBeInTheDocument();
    expect(screen.queryByText(/按 A4 横向打印/)).not.toBeInTheDocument();
  });
});
