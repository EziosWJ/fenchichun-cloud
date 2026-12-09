import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { MenuAccessGuard } from '../../src/components/auth/RouteGuards';
import { routeDefinitions } from '../../src/config/routes';
import ExitBasisPage from '../../src/pages/grain-intake/ExitBasisPage';
import PermitsPage from '../../src/pages/grain-intake/PermitsPage';
import TripWorkspace from '../../src/pages/grain-intake/TripWorkspace';
import { renderWithProviders } from '../utils/renderWithProviders';
import { useAuthStore } from '../../src/stores/useAuthStore';
import type { Trip, TripDetail } from '../../src/features/grain-intake/api';
import type { CurrentUserMenu } from '../../src/types/auth';

const api = vi.hoisted(() => ({ tripDetail: vi.fn(), tripAction: vi.fn(), ticketCandidates: vi.fn(), permits: vi.fn(), rejections: vi.fn() }));
vi.mock('../../src/features/grain-intake/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/features/grain-intake/api')>(),
  ...api,
  stageLabel: (v: string) => v,
}));
vi.mock('../../src/features/weighbridge/api', () => ({ sites: async () => [] }));
vi.mock('../../src/features/granary/api', () => ({ granaries: async () => [] }));
vi.mock('../../src/pages/laboratory/InspectionFormModal', () => ({ default: () => <div>化验录入</div> }));
vi.mock('../../src/features/laboratory/api', () => ({ inspections: vi.fn(), createInspection: vi.fn() }));
const trip: Trip = {
  id: 1, number: 'LZ-000001', version: 9, siteCode: 'F001', plate: '晋A12345', materialCode: 'M1', materialName: '高粱', partyCode: 'P1', partyName: '供货方', driver: '', driverPhone: '', contractNo: '', remark: '',
  inspectionMethod: 'lab', visualConclusion: '', visualReason: '', visualInspectedAt: null, visualInspectedBy: null,
  inspectionId: 11, inspectionConclusion: 'accept',
  effectiveInspectionId: 11, effectiveSelectedAt: '2026-11-06T08:00:00Z', effectiveSelectedBy: 1, effectiveConclusion: 'accept', unloadingLocation: '东仓', unloadedAt: '2026-11-06T09:00:00Z', unloadedBy: 1,
  ticketId: 21, createdBy: 1, createdAt: '2026-11-06T07:00:00Z', updatedAt: '2026-11-06T09:00:00Z', exitedAt: null, exitedBy: null, exitBasis: '', exitInspectionId: null, stage: 'permit_approved',
};
function evidence(): TripDetail {
  return {
    trip: { ...trip },
    inspections: [{ id: 11, number: 'HY-000001', tripId: 1, siteCode: trip.siteCode, status: 'confirmed', version: 2, originalId: null, plate: trip.plate, materialCode: 'M1', materialName: '高粱', partyCode: 'P1', partyName: '供货方', moisture: '14.1', impurity: '', bulkDensity: '750', conclusion: 'accept', reason: '', remark: '', driver: '', driverPhone: '', contractNo: '', createdBy: 1, createdAt: trip.createdAt, updatedAt: trip.updatedAt, confirmedBy: 1, confirmedAt: trip.createdAt, voidedBy: null, voidedAt: null, voidReason: '' }],
    permit: { id: 31, number: 'CM-000001', tripId: 1, version: 2, status: 'approved', inspectionId: 11, ticketId: 21, createdBy: 1, createdAt: trip.createdAt, approvedBy: 1, approvedAt: trip.updatedAt, tripNumber: trip.number, plate: trip.plate, siteCode: trip.siteCode, exitedAt: null, stage: 'permit_approved' },
    ticket: null, events: [], deductions: [],
  };
}
function menu(path: string): CurrentUserMenu {
  return { id: 1, parentId: 0, menuName: '核验', menuType: 'MENU', path, component: null, icon: null, permissionCode: null, sortOrder: 1, visible: 1, children: [] };
}
beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ menus: [menu('/grain-intake/permits')], permissions: ['grain-intake:release','grain-intake:approve-permit','grain-intake:issue-permit','grain-intake:trip-edit','grain-intake:unload','grain-intake:ticket','grain-intake:visual','laboratory:inspect'] });
  api.tripDetail.mockResolvedValue(evidence());
  api.tripAction.mockResolvedValue(evidence());
});
function CurrentSearch() {
  return <output aria-label="当前查询参数">{useLocation().search}</output>;
}

describe('permit list navigation for a gate-only user', () => {
  it.each([
    ['permits', '正常出门证', 'CM-000001'],
    ['rejections', '拒收退厂', '出厂核验'],
  ])('opens %s verification and returns with the same filters', async (mode, tab, link) => {
    useAuthStore.setState({ permissions: ['grain-intake:permits', 'grain-intake:release'] });
    api.permits.mockResolvedValue({ items: [evidence().permit], total: 1 });
    api.rejections.mockResolvedValue({ items: [{ ...trip, stage: 'rejected' }], total: 1 });
    const listPath = '/grain-intake/permits';
    const search = `?mode=${mode}&q=LZ-000001&siteCode=F001&pageSize=20`;
    const pages = {
      [listPath]: PermitsPage,
      '/grain-intake/permits/:id': ExitBasisPage,
      '/grain-intake/trips/:id': TripWorkspace,
    };
    renderWithProviders(<>
      <CurrentSearch />
      <Routes>
        {Object.entries(pages).map(([path, Page]) => <Route
          key={path}
          path={path}
          element={<MenuAccessGuard menuPath={routeDefinitions.find((route) => route.path === path)!.menuPath!}><Page /></MenuAccessGuard>}
        />)}
      </Routes>
    </>, { route: listPath + search });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: link }));
    await screen.findByRole('heading', { name: /^出厂核验 ·/ });
    expect(api.tripDetail).toHaveBeenCalledWith(1, true);
    await user.click(screen.getByRole('button', { name: '返回' }));
    expect(await screen.findByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByPlaceholderText(/搜索.*车牌/)).toHaveValue('LZ-000001');
    expect(screen.getByLabelText('当前查询参数')).toHaveTextContent(search);
  });
});

describe('exit evidence', () => {
  it('requires explicit confirmation of actual exit, using the viewed basis and version', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TripWorkspace gate />, { route: '/grain-intake/permits/1', path: '/grain-intake/permits/:id' });
    await screen.findByText('出厂核验 · LZ-000001');
    expect(api.tripAction).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '确认出厂' }));
    expect(api.tripAction).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: /^确\s*认$/ }));
    await waitFor(() => expect(api.tripAction).toHaveBeenCalledWith(expect.objectContaining({ id: 1, version: 9 }), 'confirm-exit', { basis: 'permit', permitId: 31 }));
  });
  it('shows visual rejection evidence and lets gate confirm exit without a lab report', async () => {
    const value = evidence();
    value.trip = { ...value.trip, inspectionMethod: 'visual', visualConclusion: 'reject', visualReason: '夹杂异物', visualInspectedAt: trip.createdAt, visualInspectedBy: 1, effectiveInspectionId: null, effectiveConclusion: 'reject', stage: 'rejected', mainStage: 'ready_to_exit', ticketId: null, unloadedAt: null };
    value.inspections = []; value.permit = null;
    api.tripDetail.mockResolvedValue(value);
    const user = userEvent.setup();
    renderWithProviders(<TripWorkspace gate />, { route: '/grain-intake/permits/1', path: '/grain-intake/permits/:id' });
    await screen.findByText('夹杂异物');
    await user.click(screen.getByRole('button', { name: '确认拒收出厂' }));
    await user.click(await screen.findByRole('button', { name: /^确\s*认$/ }));
    await waitFor(() => expect(api.tripAction).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 'confirm-exit', expect.objectContaining({ basis: 'rejection' })));
  });
  it('shows unified one-page workspace with unloading action even when ticket is pre-linked', async () => {
    const value = evidence();
    value.trip = { ...value.trip, stage: 'pending_unload', mainStage: 'in_progress', unloadedAt: null, unloadingLocation: '', ticketId: 21, ticketConfirmedAt: null };
    value.permit = null;
    value.ticket = null;
    api.tripDetail.mockResolvedValue(value);
    renderWithProviders(<TripWorkspace />, { route: '/grain-intake/trips/1', path: '/grain-intake/trips/:id' });
    expect(await screen.findByRole('button', { name: '确认卸货' })).toBeInTheDocument();
  });
  it('offers inline laboratory entry after the only inspection was voided', async () => {
    const value = evidence();
    value.trip = { ...value.trip, stage: 'pending_inspection', mainStage: 'in_progress', effectiveInspectionId: null, effectiveSelectedAt: null, effectiveSelectedBy: null, effectiveConclusion: '', inspectionId: null, inspectionConclusion: '', unloadedAt: null, ticketId: null, ticketConfirmedAt: null };
    value.inspections = [{ ...value.inspections[0], id: 20, status: 'void', voidedAt: value.trip.createdAt, voidReason: '录入错误' }];
    value.permit = null;
    value.ticket = null;
    api.tripDetail.mockResolvedValue(value);
    renderWithProviders(<TripWorkspace />, { route: '/grain-intake/trips/1', path: '/grain-intake/trips/:id' });
    expect(await screen.findByRole('button', { name: '直接录入化验结果' })).toBeInTheDocument();
  });
  it('shows non-blocking time warning while keeping issue-permit available when facts are ready', async () => {
    const value = evidence();
    value.permit = null;
    value.trip.mainStage = 'in_progress';
    value.trip.warnings = ['回磅早于卸粮（时间顺序提醒，请核对现场实际发生时间）'];
    value.ticket = { siteCode: 'F001', status: 'valid', ticket: { ticketNo: 'WB-1', title: '酒厂过磅单', plate: '晋A12345', direction: 'inbound', materialCode: 'M1', materialName: '高粱', materialSpec: '', partyCode: 'P1', partyName: '供货方', firstConfirmedAt: trip.createdAt, secondConfirmedAt: trip.updatedAt, issuedAt: trip.updatedAt, originalGross: '30', originalTare: '10', finalGross: '30', finalTare: '10', finalNet: '20', previousFinalGross: null, previousFinalTare: null, grossSource: 'collected', tareSource: 'collected', adjustmentRemark: '', adjustedBy: null, adjustedAt: null, driver: '', driverPhone: '', contactName: '', contactPhone: '', issuerName: '门卫' }, voidReason: null, voidedAt: null };
    api.tripDetail.mockResolvedValue(value);
    renderWithProviders(<TripWorkspace />, { route: '/grain-intake/trips/1', path: '/grain-intake/trips/:id' });
    await screen.findByText('异常提醒（不阻断办理，请核对）');
    expect(screen.getByText(/回磅早于卸粮/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '一键开具出门证' })).toBeInTheDocument();
  });
  it('hides release actions when the trip is cancelled', async () => {
    const value = evidence();
    value.trip.cancelledAt = trip.updatedAt;
    value.trip.cancelReason = '重复登记';
    value.trip.mainStage = 'cancelled';
    api.tripDetail.mockResolvedValue(value);
    renderWithProviders(<TripWorkspace gate />, { route: '/grain-intake/permits/1', path: '/grain-intake/permits/:id' });
    await screen.findByText(/流转单已于/);
    expect(screen.queryByRole('button', { name: '确认出厂' })).not.toBeInTheDocument();
  });
});
