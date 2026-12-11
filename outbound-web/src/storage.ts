import type { Phase, Weighing } from './types';

export interface StoredTrip {
  weighingId: number;
  plate: string;
  partyCode: string;
  partyName: string;
  firstWeightMilliTonne: number;
  firstAt: string;
  phase: Phase;
  updatedAt: string;
  snapshot?: Weighing;
}

const TRIP_KEY = 'fcc.outbound.web.trip.v1';

// The active trip is per-tab: refresh restores it, closing the page starts a
// new trip next time. The anonymous session itself stays in localStorage.
export function loadTrip(): StoredTrip | null {
  try {
    const raw = window.sessionStorage.getItem(TRIP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredTrip;
    if (!parsed.weighingId || !parsed.plate) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveTrip(trip: StoredTrip): void {
  try {
    window.sessionStorage.setItem(TRIP_KEY, JSON.stringify(trip));
  } catch {
    // ignore
  }
}

export function updateTripFromWeighing(weighing: Weighing, phase: Phase): StoredTrip {
  const trip: StoredTrip = {
    weighingId: weighing.id,
    plate: weighing.plate,
    partyCode: weighing.partyCode,
    partyName: weighing.partyName,
    firstWeightMilliTonne: weighing.firstWeightMilliTonne,
    firstAt: weighing.firstAt,
    phase,
    updatedAt: new Date().toISOString(),
    snapshot: weighing,
  };
  saveTrip(trip);
  return trip;
}

export function clearTrip(): void {
  try {
    window.sessionStorage.removeItem(TRIP_KEY);
  } catch {
    // ignore
  }
}
