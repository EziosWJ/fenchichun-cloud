import type { StepDotItem } from '@/components/shared';
import type { GrainTrip } from './types';

type GrainTripStepInput = Pick<
  GrainTrip,
  | 'inspectionMethod'
  | 'visualConclusion'
  | 'effectiveInspectionId'
  | 'effectiveConclusion'
  | 'unloadedAt'
  | 'ticketId'
  | 'exitedAt'
  | 'mainStage'
>;

/**
 * 将原粮流转单的 4 个核心事实节点映射为紧凑无框点状步骤条。
 */
export function buildGrainTripSteps(trip: GrainTripStepInput): StepDotItem[] {
  const inspDone =
    trip.inspectionMethod === 'visual'
      ? trip.visualConclusion !== ''
      : Boolean(trip.effectiveInspectionId);
  const inspReject = trip.effectiveConclusion === 'reject';
  const unloadDone = Boolean(trip.unloadedAt);
  const ticketDone = Boolean(trip.ticketId);
  const exitDone = Boolean(trip.exitedAt);
  const readyToExit = trip.mainStage === 'ready_to_exit';

  return [
    {
      label: inspReject
        ? '检验拒收'
        : inspDone
          ? '已检验'
          : trip.inspectionMethod === 'visual'
            ? '待目测'
            : '待化验',
      state: inspReject ? 'danger' : inspDone ? 'done' : 'pending',
    },
    {
      label: unloadDone ? '已卸粮' : '待卸粮',
      state: unloadDone ? 'done' : 'pending',
    },
    {
      label: ticketDone ? '已磅单' : '待磅单',
      state: ticketDone ? 'done' : 'pending',
    },
    {
      label: exitDone ? '已出厂' : readyToExit ? '待放行' : '待开证',
      state: exitDone || readyToExit ? 'done' : 'pending',
    },
  ];
}

export function getGrainTripAlertBadge(
  trip: Pick<GrainTrip, 'warnings' | 'effectiveConclusion'>,
): { label: string; tone: 'danger' | 'warning' } | undefined {
  if (trip.effectiveConclusion === 'reject') {
    return { label: '拒收', tone: 'danger' };
  }
  const warningCount = trip.warnings?.length ?? 0;
  if (warningCount > 0) {
    return { label: `${warningCount} 项异常`, tone: 'warning' };
  }
  return undefined;
}
