import { get, getPage, post, put } from '../../lib/api/client';
import type { PaginatedResult } from '../../types/api';

export interface Category { code: string; name: string; enabled: boolean }
export interface Material { inspectionMethod: 'lab' | 'visual'; code: string; name: string; categoryCode: string | null; spec: string; remark: string; enabled: boolean }
export interface Contact { id: number; name: string; phone: string; purpose: string; remark: string; isDefault: boolean }
export interface Party { identityNumber?: string; hasIdentityNumber?: boolean; code: string; name: string; shortName: string; nature: string; isSupplier: boolean; isCustomer: boolean; isCarrier: boolean; phone: string; address: string; creditCode: string; remark: string; enabled: boolean; contacts: Contact[] }
export interface NetAdjustmentItem { mode: string; amount: string; rateBp: number | null; category: string; categoryName: string; remark: string }
export interface Ticket { entryType?: string; firstWeighedAt?: string; secondWeighedAt?: string; ticketNo: string; previousTicketNo?: string | null; title: string; plate: string; direction: string; materialCode: string; materialName: string; materialSpec: string; partyCode: string; partyName: string; firstConfirmedAt: string; secondConfirmedAt: string; originalGross: string; originalTare: string; finalGross: string; finalTare: string; finalNet?: string; netAdjustment?: string; netAdjustmentMode?: string; netAdjustmentRateBp?: number | null; netAdjustmentCategory?: string; netAdjustmentCategoryName?: string; netAdjustments?: NetAdjustmentItem[] | null; previousFinalGross: string | null; previousFinalTare: string | null; previousFinalNet?: string | null; previousNetAdjustment?: string | null; grossSource: string; tareSource: string; adjustmentRemark: string; adjustedBy: string | null; adjustedAt: string | null; driver: string; driverPhone: string; contactName: string; contactPhone: string; issuedAt: string; issuerName: string }
export interface TicketRecord { siteCode: string; status: string; ticket: Ticket; voidReason: string | null; voidedBy?: string | null; voidedAt: string | null; settled?: boolean; settledRequestId?: number; settledRequestNo?: string }
export interface TicketPrintField { label: string; value: string }
/** 云端按厂端最终单据版式生成的只读打印结构。 */
export interface TicketPrintSheet { template: string; widthMm: number; heightMm: number; layers: number; title: string; marks: string[]; rows: TicketPrintField[][] }
export interface DirectionTotal { direction: string; materialCode: string; partyCode: string; count: number; netMilliTonne: number }
export interface SiteInput { code: string; name: string }
export interface Site extends SiteInput { enabled: boolean }
export interface SyncChangeConfirmation { digest: string; ticketNo: string; changeType: string; digestVersion: number; schemaVersion: number; receivedAt: string }
export interface SyncTicketRef { siteCode: string; ticketNo: string }
export interface SyncSiteReceipt { siteCode: string; siteName: string; enabled: boolean; receivedChanges: number; lastReceivedAt: string | null; lastTicketNo: string | null; lastChangeType: string | null; lastIssuedSiteCode: string | null }
export interface SyncTicketReceipt {
  found: boolean;
  siteCode: string;
  ticketNo: string;
  status: string | null;
  ticket: Ticket | null;
  voidReason: string | null;
  voidedBy: string | null;
  voidedAt: string | null;
  latestDigest: string | null;
  latestDigestVersion: number | null;
  latestChangeType: string | null;
  latestReceivedAt: string | null;
  previousSiteCode: string | null;
  previousTicketNo: string | null;
  reopenedBy: SyncTicketRef | null;
  changes: SyncChangeConfirmation[];
}
const base = '/weighbridge';
export const categories = () => get<Category[]>(`${base}/master/categories`);
export const materials = () => get<Material[]>(`${base}/master/materials`);
export const parties = () => get<Party[]>(`${base}/master/parties`);
export const saveCategory = (input: Omit<Category, 'code'>, code?: string) => code ? put<Category>(`${base}/master/categories/${encodeURIComponent(code)}`, input) : post<Category>(`${base}/master/categories`, input);
export const saveMaterial = (input: Omit<Material, 'code'>, code?: string) => code ? put<Material>(`${base}/master/materials/${encodeURIComponent(code)}`, input) : post<Material>(`${base}/master/materials`, input);
export const saveParty = (input: Omit<Party, 'code'>, code?: string) => code ? put<Party>(`${base}/master/parties/${encodeURIComponent(code)}`, input) : post<Party>(`${base}/master/parties`, input);
export const createSite = (input: SiteInput) => post<Site>(`${base}/sites`, input);
export const updateSite = (site: SiteInput, original: Site) => put<void>(`${base}/sites/${encodeURIComponent(original.code)}`, site);
export const sites = () => get<Site[]>(`${base}/sites`);
export const tickets = (params: Record<string, unknown>): Promise<PaginatedResult<TicketRecord>> => getPage<TicketRecord>(`${base}/tickets`, params);
/** 单车过磅单完整快照，含重量、称重时间、司机与净重调整。 */
export const ticketDetail = (siteCode: string, ticketNo: string) =>
  get<TicketRecord>(`${base}/tickets/${encodeURIComponent(siteCode)}/${encodeURIComponent(ticketNo)}`);
/** 云端按厂端最终单据版式生成的只读打印结构。 */
export const ticketPrintSheet = (siteCode: string, ticketNo: string) =>
  get<TicketPrintSheet>(`${base}/tickets/${encodeURIComponent(siteCode)}/${encodeURIComponent(ticketNo)}/print-sheet`);
export const totals = (params: Record<string, unknown>) => get<DirectionTotal[]>(`${base}/ticket-totals`, params);
export const syncSiteReceipts = () => get<SyncSiteReceipt[]>(`${base}/sync/receipts/sites`);
export const syncTicketReceipt = (siteCode: string, ticketNo: string) => get<SyncTicketReceipt>(`${base}/sync/receipts/ticket`, { siteCode, ticketNo });

export type TemporaryPartyStatus = 'pending' | 'needs_info' | 'merged' | 'disabled';
export type PartyIdentities = Pick<Party, 'isSupplier' | 'isCustomer' | 'isCarrier'>;

export interface TemporaryParty extends PartyIdentities {
  id: number;
  siteCode: string;
  siteName: string;
  temporaryCode: string;
  name: string;
  nature: string;
  version: number;
  status: TemporaryPartyStatus;
  formalPartyCode: string | null;
  reason: string;
  receivedAt: string;
  processedBy: number | null;
  processedAt: string | null;
}

export interface TemporaryPartyDecision {
  version: number;
  status: Exclude<TemporaryPartyStatus, 'pending'>;
  formalPartyCode?: string;
  reason?: string;
}

const temporaryPartiesPath = `${base}/master/temporary-parties`;
export const temporaryParties = () => get<TemporaryParty[]>(temporaryPartiesPath);
export const decideTemporaryParty = (id: number, decision: TemporaryPartyDecision) =>
  post<void>(`${temporaryPartiesPath}/${id}/decision`, decision);

export interface WeighingTask { siteCode: string; siteName: string; taskNo: string; status: string; plate: string; direction: string; materialName: string; partyName: string; firstWeighedAt: string; termination: { at: string; actor: string; reason: string } | null }
export interface TaskSyncStatus { siteCode: string; siteName: string; lastSyncedAt: string | null; awaitingCount: number | null }
export const weighingTasks = (params: Record<string, unknown>) => getPage<WeighingTask>(`${base}/tasks`, params);
export const taskSyncStatus = () => get<TaskSyncStatus[]>(`${base}/task-sync-status`);
