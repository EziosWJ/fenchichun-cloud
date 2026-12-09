export type PhotoPolicy = 'none' | 'optional' | 'required';

export interface PatrolSite {
  code: string;
  name: string;
}

export interface PatrolOperator {
  id: number;
  name: string;
}

export interface PatrolPoint {
  id: number;
  code: string;
  name: string;
  tagUid: string;
  siteCode?: string | null;
  siteName: string;
  photoPolicy: PhotoPolicy;
  latitude?: number | null;
  longitude?: number | null;
  enabled: boolean;
  recordCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WindowStatus {
  windowId: number;
  name: string;
  startMinute: number;
  endMinute: number;
  rangeText: string;
  punched: boolean;
  status: 'done' | 'active' | 'yellow' | 'missed' | 'upcoming' | string;
}

export interface DashboardPoint {
  pointId: number;
  code: string;
  name: string;
  siteCode: string;
  siteName: string;
  photoPolicy: PhotoPolicy;
  required: boolean;
  yellowHours: number;
  redHours: number;
  templateId?: number | null;
  templateName: string;
  mode: 'interval' | 'windows' | string;
  status: 'normal' | 'yellow' | 'red' | 'off' | string;
  elapsedMinutes: number;
  lastPunchAt?: string | null;
  todayCount: number;
  punchedToday: boolean;
  windowStatuses?: WindowStatus[];
}

export interface ScheduleWindow {
  id?: number;
  name: string;
  startMinute: number;
  endMinute: number;
}

export interface ScheduleTemplate {
  id: number;
  name: string;
  mode: 'interval' | 'windows';
  weekdays: number;
  yellowLeadMinutes: number;
  yellowMinutes: number;
  redMinutes: number;
  enabled: boolean;
  windows: ScheduleWindow[];
}

export interface ScheduleTemplateInput {
  name: string;
  mode: 'interval' | 'windows';
  weekdays: number;
  yellowLeadMinutes: number;
  yellowMinutes: number;
  redMinutes: number;
  enabled?: boolean;
  windows: ScheduleWindow[];
}

export interface PatrolPlan {
  pointId: number;
  code: string;
  name: string;
  siteCode: string;
  siteName: string;
  pointEnabled: boolean;
  required: boolean;
  yellowHours: number;
  redHours: number;
  templateId?: number | null;
  templateName: string;
  mode: string;
  status: string;
  elapsedMinutes: number;
  lastPunchAt?: string | null;
  windowStatuses?: WindowStatus[];
}

export interface PatrolRecord {
  id: number;
  userName: string;
  pointId: number;
  pointCode: string;
  pointName: string;
  tagUid: string;
  siteCode: string;
  siteName: string;
  serverTime: string;
  latitude?: number | null;
  longitude?: number | null;
  locationStatus: 'ok' | 'cached' | 'unavailable' | string;
  isAbnormal: boolean;
  remark: string;
  photoFileIds: number[];
}

export interface PatrolRecordsPage {
  records: PatrolRecord[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface DailyStat {
  date: string;
  actualCount: number;
  abnormalCount: number;
}

export interface StatsSummary {
  expectedCount: number;
  actualCount: number;
  missedCount: number;
  complianceRate: number;
  abnormalCount: number;
  dailyTrend: DailyStat[];
}

export interface MissedItem {
  date: string;
  pointId: number;
  pointCode: string;
  pointName: string;
  siteCode: string;
  siteName: string;
  windowName: string;
  windowRange: string;
}

export interface MissedPage {
  items: MissedItem[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface TimelineNode {
  recordId: number;
  pointId: number;
  pointCode: string;
  pointName: string;
  siteCode: string;
  siteName: string;
  userName: string;
  serverTime: string;
  locationStatus: string;
  latitude?: number | null;
  longitude?: number | null;
  isAbnormal: boolean;
  remark: string;
  photoFileIds: number[];
  durationFromPrevMinutes: number | null;
}
