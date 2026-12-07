export interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
}

export interface ApiErrorBody {
  code?: number;
  message?: string;
  data?: unknown;
  details?: unknown;
}

export interface BackendPage<T> {
  records: T[];
  total?: number;
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
