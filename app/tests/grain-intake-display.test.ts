import { describe, expect, it } from 'vitest';
import { buildGrainTripSteps, getGrainTripAlertBadge } from '@/features/grain-intake/display';

describe('grain-intake display helpers', () => {
  it('derives 4 compact step dots for a normal in-progress lab trip', () => {
    const steps = buildGrainTripSteps({
      inspectionMethod: 'lab',
      visualConclusion: '',
      effectiveInspectionId: 12,
      effectiveConclusion: 'accept',
      unloadedAt: '2026-12-18T02:00:00Z',
      ticketId: null,
      exitedAt: null,
      mainStage: 'pending_ticket',
    });

    expect(steps).toEqual([
      { label: '已检验', state: 'done' },
      { label: '已卸粮', state: 'done' },
      { label: '待磅单', state: 'pending' },
      { label: '待开证', state: 'pending' },
    ]);
  });

  it('marks rejected inspection in danger state and returns reject alert badge', () => {
    const steps = buildGrainTripSteps({
      inspectionMethod: 'visual',
      visualConclusion: 'reject',
      effectiveInspectionId: null,
      effectiveConclusion: 'reject',
      unloadedAt: null,
      ticketId: null,
      exitedAt: null,
      mainStage: 'rejected',
    });

    expect(steps[0]).toEqual({ label: '检验拒收', state: 'danger' });
    expect(getGrainTripAlertBadge({ effectiveConclusion: 'reject', warnings: [] })).toEqual({
      label: '拒收',
      tone: 'danger',
    });
  });

  it('surfaces warning count when warnings exist without rejection', () => {
    expect(
      getGrainTripAlertBadge({ effectiveConclusion: 'accept', warnings: ['磅单待核对', '超时'] }),
    ).toEqual({
      label: '2 项异常',
      tone: 'warning',
    });
    expect(getGrainTripAlertBadge({ effectiveConclusion: 'accept', warnings: [] })).toBeUndefined();
  });
});
