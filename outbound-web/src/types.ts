export type PlateSource = 'scale' | 'manual' | 'recent';

export interface WebSession {
  token: string;
  siteCode: string;
  siteName: string;
  scaleCode: string;
  expiresAt: string;
}

export interface Customer {
  code: string;
  name: string;
  shortName: string;
}

export interface PlateCandidate {
  id: string;
  plate: string;
  firstReceivedAt?: string;
  lastReceivedAt?: string;
  expiresAt?: string;
  sourceEvents?: Array<{
    eventRecordId: number;
    cameraId: number;
    cameraName: string;
    recognizedAt?: string;
    receivedAt?: string;
  }>;
}

export interface PlateCandidates {
  available: boolean;
  message: string;
  serverTime?: string;
  items: PlateCandidate[];
  recentPlates: string[];
  defaultPlate: string;
}

export interface ScaleReading {
  available: boolean;
  online: boolean;
  stable: boolean;
  deviceOk: boolean;
  weightMilliTonne: number;
  receivedAt?: string;
  mock: boolean;
  message: string;
}

export interface Weighing {
  id: number;
  status: string;
  source: string;
  plate: string;
  partyCode: string;
  partyName: string;
  siteCode: string;
  siteName: string;
  scaleCode: string;
  firstWeightMilliTonne: number;
  firstAt: string;
  secondWeightMilliTonne: number;
  secondAt?: string;
  netMilliTonne: number;
  ticketNo: string;
  factoryTaskNo: string;
  captureStatus: string;
  message: string;
  expiresAt?: string;
  qr?: {
    value: string;
    expiresAt: string;
  };
}

export interface ScaleHold {
  active: boolean;
  mine: boolean;
  id?: number;
  weighingId?: number;
  action?: string;
  status?: string;
  plate?: string;
  mobileAccount?: string;
  weightMilliTonne?: number;
  lockedAt?: string;
  expiresAt?: string;
  claimedAt?: string;
  remainingSeconds: number;
  claimElapsedSeconds?: number;
  claimExpired?: boolean;
  canForceRelease?: boolean;
}

export interface CurrentResponse {
  current?: Weighing;
  hold?: ScaleHold;
}

export interface PrintAttempt {
  id: number;
  attemptNo: number;
  intent: string;
  status: string;
  source: string;
  actorName: string;
  reason: string;
  scanVerified: boolean;
  initiatedAt: string;
  resolvedAt?: string;
  resolutionSource: string;
  closeReason: string;
}

export interface PrintCommand {
  id: number;
  status: string;
  origin: string;
  action: string;
  reason: string;
  scanVerified: boolean;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrintScan {
  id: number;
  expiresAt: string;
}

export interface PrintStatus {
  ticketNo: string;
  siteCode: string;
  plate: string;
  netMilliTonne: number;
  printStatus: string;
  reprintCount: number;
  maxReprints: number;
  canPrint: boolean;
  scanRequired: boolean;
  retryAsReprint: boolean;
  needsVerify: boolean;
  lastAttempt?: PrintAttempt;
  attempts: PrintAttempt[];
  activeCommand?: PrintCommand;
  pendingScan?: PrintScan;
}

export type PrintContext = 'completion' | 'history';

export interface WebHistoryItem {
  id: number;
  ticketNo: string;
  plate: string;
  partyCode: string;
  partyName: string;
  firstWeightMilliTonne: number;
  secondWeightMilliTonne: number;
  netMilliTonne: number;
  firstAt: string;
  secondAt?: string;
  printStatus: string;
  reprintCount: number;
}

export type Phase =
  | 'select'
  | 'first_qr'
  | 'first_scanning'
  | 'first_recorded'
  | 'second_qr'
  | 'second_scanning'
  | 'completed';

export type View = 'vehicle' | 'first' | 'first_success' | 'return' | 'ticket';
