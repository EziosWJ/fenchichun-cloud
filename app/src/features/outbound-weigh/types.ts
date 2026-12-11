export type OutboundTab = 'weigh' | 'history' | 'profile';
export type HistoryType = 'all' | 'first' | 'second';
export type HistoryRange = 'today' | '7d' | '30d' | '3m' | 'custom';
export type PlateSource = 'scale' | 'history' | 'default' | 'manual' | 'locked';

export interface PlateCandidateSource {
  eventRecordId: number;
  cameraId: number;
  cameraName: string;
  recognizedAt?: string;
  receivedAt?: string;
}

export interface PlateCandidate {
  id: string;
  plate: string;
  firstReceivedAt?: string;
  lastReceivedAt?: string;
  expiresAt?: string;
  sourceEvents?: PlateCandidateSource[];
}

export interface PlateCandidatesResponse {
  available: boolean;
  message: string;
  serverTime?: string;
  items: PlateCandidate[];
  recentPlates: string[];
  defaultPlate: string;
}

export interface OutboundAccount {
  partyCode: string;
  partyName: string;
  plate: string;
  siteCode: string;
  siteName: string;
  scaleCode: string;
}

export interface OutboundQr {
  value: string;
  expiresAt: string;
  image: string;
}

export interface OutboundAdmission {
  qrValue: string;
  admitted: boolean;
  admittedAt?: string;
}

export interface OutboundHold {
  active: boolean;
  mine: boolean;
  id?: number;
  action?: 'first' | 'second' | string;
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

export interface OutboundWeighing {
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
  qr?: OutboundQr;
}

export interface OutboundProfile extends OutboundAccount {
  current?: OutboundWeighing;
  admission?: OutboundAdmission;
  hold?: OutboundHold;
}

export interface CurrentResponse {
  current?: OutboundWeighing;
  admission?: OutboundAdmission;
  hold?: OutboundHold;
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

export interface HistoryWeighing {
  id: number;
  type: 'first' | 'second';
  ticketNo: string;
  status: string;
  source: string;
  plate: string;
  firstWeightMilliTonne: number;
  secondWeightMilliTonne: number;
  netMilliTonne: number;
  firstAt: string;
  secondAt?: string;
  factoryTaskNo: string;
}

export interface HistoryPage {
  records: HistoryWeighing[];
  total: number;
  totalNetMilliTonne: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface HistoryQuery {
  page?: number;
  pageSize?: number;
  type?: 'first' | 'second';
  status?: 'pending' | 'completed' | 'expired';
  from?: string;
  to?: string;
}

export interface OutboundPrintAttempt {
  id: number;
  attemptNo: number;
  intent: 'initial' | 'reprint' | string;
  status: 'initiated' | 'printed' | 'failed' | 'unknown' | string;
  source: 'factory' | 'mobile' | string;
  actorName: string;
  reason: string;
  scanVerified: boolean;
  initiatedAt: string;
  resolvedAt?: string;
  resolutionSource: string;
  closeReason: string;
}

export interface OutboundPrintCommand {
  id: number;
  status: string;
  origin: string;
  action: string;
  reason: string;
  scanVerified: boolean;
  factoryAttemptId?: number;
  factoryIntent?: string;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export interface OutboundPrintScan {
  id: number;
  expiresAt: string;
}

export interface OutboundPrintStatus {
  ticketNo: string;
  siteCode: string;
  plate: string;
  netMilliTonne: number;
  printStatus: 'unprinted' | 'printing' | 'printed' | 'failed' | 'unknown' | string;
  reprintCount: number;
  maxReprints: number;
  canPrint: boolean;
  scanRequired: boolean;
  retryAsReprint: boolean;
  needsVerify: boolean;
  lastAttempt?: OutboundPrintAttempt;
  attempts: OutboundPrintAttempt[];
  activeCommand?: OutboundPrintCommand;
  pendingScan?: OutboundPrintScan;
}

export interface OutboundPrintScanResult {
  value: string;
  expiresAt: string;
}

export interface QrView extends OutboundQr {
  action: 'first' | 'second';
  weighingId: number;
}

export interface HistoryItemView {
  id: number;
  type: 'first' | 'second';
  statusLabel: string;
  statusTone: 'success' | 'warning' | 'neutral';
  infoText: string;
  firstText: string;
  secondText: string;
  mainText: string;
  showNetLabel: boolean;
  printable: boolean;
  dateText: string;
}

export interface PrintAttemptView {
  id: number;
  sourceLabel: string;
  intentLabel: string;
  statusLabel: string;
  statusTone: 'success' | 'danger' | 'warning';
  timeText: string;
  reason: string;
  actorText: string;
  scanLabel: string;
}
