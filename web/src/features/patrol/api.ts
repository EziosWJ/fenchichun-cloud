import { del, get, getBlob, patch, post } from '../../lib/api/client';
import type {
  DashboardPoint,
  MissedPage,
  PatrolOperator,
  PatrolPlan,
  PatrolPoint,
  PatrolRecordsPage,
  PatrolSite,
  PhotoPolicy,
  ScheduleTemplate,
  ScheduleTemplateInput,
  StatsSummary,
  TimelineNode,
} from './types';

export const listSites = () => get<{ sites: PatrolSite[] }>('/patrol/sites');
export const listOperators = () => get<{ operators: PatrolOperator[] }>('/patrol/operators');
export const listDashboard = (siteCode?: string) =>
  get<{ points: DashboardPoint[] }>('/patrol/dashboard', siteCode ? { siteCode } : undefined);

export const listPoints = (siteCode?: string) =>
  get<{ points: PatrolPoint[] }>('/patrol/points', siteCode ? { siteCode } : undefined);

export const updatePoint = (
  id: number,
  input: { enabled?: boolean; photoPolicy?: PhotoPolicy; siteCode?: string | null; name?: string },
) => patch<{ point: PatrolPoint }>(`/patrol/points/${id}`, input);

export const listPlans = (siteCode?: string) =>
  get<{ plans: PatrolPlan[] }>('/patrol/plans', siteCode ? { siteCode } : undefined);

export const updatePlan = (
  pointId: number,
  input: { required: boolean; yellowHours: number; redHours: number; templateId?: number | null },
) => patch<{ plan: PatrolPlan }>(`/patrol/plans/${pointId}`, input);

export const listScheduleTemplates = () =>
  get<{ templates: ScheduleTemplate[] }>('/patrol/schedule-templates');

export const createScheduleTemplate = (input: ScheduleTemplateInput) =>
  post<{ template: ScheduleTemplate }>('/patrol/schedule-templates', input);

export const updateScheduleTemplate = (id: number, input: ScheduleTemplateInput) =>
  patch<{ template: ScheduleTemplate }>(`/patrol/schedule-templates/${id}`, input);

export const deleteScheduleTemplate = (id: number) =>
  del<void>(`/patrol/schedule-templates/${id}`);

export const bindTemplatePoints = (id: number, pointIds: number[], required = true) =>
  post<void>(`/patrol/schedule-templates/${id}/bind-points`, { pointIds, required });

export const listRecords = (params: {
  siteCode?: string;
  pointId?: number;
  userId?: number;
  from?: string;
  to?: string;
  isAbnormal?: boolean;
  page?: number;
  pageSize?: number;
}) => get<PatrolRecordsPage>('/patrol/records', params);

export const exportRecordsCsv = (params: {
  siteCode?: string;
  pointId?: number;
  userId?: number;
  from?: string;
  to?: string;
  isAbnormal?: boolean;
}) => getBlob('/patrol/records/export', params);

export const getStatsSummary = (params: { from?: string; to?: string; siteCode?: string }) =>
  get<{ summary: StatsSummary }>('/patrol/stats/summary', params);

export const listMissedStats = (params: {
  from?: string;
  to?: string;
  siteCode?: string;
  page?: number;
  pageSize?: number;
}) => get<MissedPage>('/patrol/stats/missed', params);

export const getRouteTimeline = (params: { date?: string; userId?: number; siteCode?: string }) =>
  get<{ nodes: TimelineNode[]; date: string }>('/patrol/routes/timeline', params);

export function fileDownloadUrl(fileId: number): string {
  return `/api/v1/patrol/photos/${fileId}`;
}
