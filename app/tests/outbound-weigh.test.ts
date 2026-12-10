import { describe, expect, it, vi } from 'vitest';
import { setApiBaseUrl } from '@/services/api';
import { buildHandoffQrImageUrl } from '@/features/outbound-weigh/api';
import {
  derivePrintDisplay,
  filterVisibleHistory,
  formatHoldCountdown,
  getHistoryRangeBounds,
  getLockedReading,
  getWeighingStatusLabel,
  shouldShowAdmission,
  toHistoryItemView,
} from '@/features/outbound-weigh/utils';
import type { OutboundPrintStatus, OutboundWeighing } from '@/features/outbound-weigh/types';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

vi.mock('expo-constants', () => ({
  default: { expoConfig: { version: '0.1.0', extra: {} } },
}));

function makeWeighing(overrides: Partial<OutboundWeighing> = {}): OutboundWeighing {
  return {
    id: 1,
    status: 'first_qr_ready',
    source: 'mobile_tare_first',
    plate: '晋J·90452',
    partyCode: 'P1',
    partyName: '牧原养殖',
    siteCode: 'S1',
    siteName: '一厂',
    scaleCode: 'D12',
    firstWeightMilliTonne: 14100,
    firstAt: '2026-12-06T08:00:00Z',
    secondWeightMilliTonne: 29400,
    netMilliTonne: 15300,
    ticketNo: 'WB001',
    factoryTaskNo: 'FT001',
    captureStatus: '',
    message: '',
    ...overrides,
  };
}

describe('features/outbound-weigh', () => {
  it('derives locked reading from weighing status', () => {
    expect(getLockedReading(makeWeighing({ status: 'first_qr_ready' }))).toEqual({
      text: '14.100',
      hint: '首磅已锁定 · 刷新二维码重称',
    });
    expect(getLockedReading(makeWeighing({ status: 'second_scanning' }))).toEqual({
      text: '29.400',
      hint: '回磅已锁定 · 厂端正在采集',
    });
    expect(getLockedReading(makeWeighing({ status: 'completed' }))).toBeNull();
  });

  it('controls admission QR visibility against active hold/qr/scanning/completed states', () => {
    expect(
      shouldShowAdmission({
        admitted: false,
        qr: null,
        hold: null,
        current: null,
      }),
    ).toBe(true);

    expect(
      shouldShowAdmission({
        admitted: true,
        qr: null,
        hold: null,
        current: null,
      }),
    ).toBe(false);

    expect(
      shouldShowAdmission({
        admitted: false,
        qr: null,
        hold: { active: true, mine: false, remainingSeconds: 120 },
        current: null,
      }),
    ).toBe(false);

    expect(
      shouldShowAdmission({
        admitted: false,
        qr: null,
        hold: null,
        current: makeWeighing({ status: 'completed' }),
      }),
    ).toBe(false);

    // 首磅确认后直接展示首磅结果和回磅按钮，不再要求重新扫称重码。
    expect(
      shouldShowAdmission({
        admitted: false,
        qr: null,
        hold: null,
        current: makeWeighing({ status: 'first_recorded' }),
      }),
    ).toBe(false);
  });

  it('returns to the first-weigh flow after the return window expires', () => {
    expect(getWeighingStatusLabel('expired')).toBe('首磅已超过回磅有效期');
    expect(
      shouldShowAdmission({
        admitted: false,
        qr: null,
        hold: null,
        current: makeWeighing({ status: 'expired' }),
      }),
    ).toBe(true);
  });

  it('formats hold countdown for held and claimed states', () => {
    expect(
      formatHoldCountdown(
        { active: true, mine: true, status: 'held', remainingSeconds: 125 },
        5,
        125,
        0,
      ),
    ).toEqual({ text: '剩余 2 分 0 秒', remaining: 120 });

    expect(
      formatHoldCountdown(
        { active: true, mine: false, status: 'claimed', remainingSeconds: 0 },
        12,
        0,
        65,
      ),
    ).toEqual({ text: '厂端处理中 1 分 17 秒', remaining: 0 });
  });

  it('filters hidden history statuses and maps view models', () => {
    const visible = filterVisibleHistory([
      {
        id: 1,
        type: 'first',
        ticketNo: '',
        status: 'cancelled',
        source: 'mobile',
        plate: '晋J·1',
        firstWeightMilliTonne: 10000,
        secondWeightMilliTonne: 0,
        netMilliTonne: 0,
        firstAt: '2026-12-06T08:00:00Z',
        factoryTaskNo: '',
      },
      {
        id: 2,
        type: 'second',
        ticketNo: 'WB002',
        status: 'completed',
        source: 'mobile',
        plate: '晋J·2',
        firstWeightMilliTonne: 14100,
        secondWeightMilliTonne: 29400,
        netMilliTonne: 15300,
        firstAt: '2026-12-06T08:00:00Z',
        secondAt: '2026-12-06T09:00:00Z',
        factoryTaskNo: 'FT002',
      },
    ]);

    expect(visible.length).toBe(1);
    const firstVisible = visible[0];
    expect(firstVisible).toBeDefined();
    if (!firstVisible) return;
    const view = toHistoryItemView(firstVisible);
    expect(view.printable).toBe(true);
    expect(view.showNetLabel).toBe(true);
    expect(view.mainText).toBe('15.300');
  });

  it('resolves custom range bounds and print display metadata', () => {
    expect(getHistoryRangeBounds('custom', '2026-11-01', '2026-12-01')).toEqual({
      from: '2026-11-01',
      to: '2026-12-01',
    });

    const baseStatus: OutboundPrintStatus = {
      ticketNo: 'WB003',
      siteCode: 'S1',
      plate: '晋J·3',
      netMilliTonne: 15000,
      printStatus: 'unprinted',
      reprintCount: 0,
      maxReprints: 2,
      canPrint: true,
      scanRequired: true,
      retryAsReprint: true,
      needsVerify: false,
      attempts: [],
    };
    const display = derivePrintDisplay(baseStatus);
    expect(display.isReprint).toBe(true);
    expect(display.scanButton).toBe('生成补打二维码');
  });

  it('builds dynamic handoff QR URL from configured API base URL', () => {
    setApiBaseUrl('https://cloud.fenchichun.test:8443/');
    expect(buildHandoffQrImageUrl('tok/123')).toBe(
      'https://cloud.fenchichun.test:8443/api/v1/grain-outbound/handoffs/qr?value=tok%2F123',
    );
  });
});
