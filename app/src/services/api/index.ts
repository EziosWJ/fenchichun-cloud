export {
  apiClient,
  del,
  generateIdempotencyKey,
  get,
  getApiBaseUrl,
  getPage,
  patch,
  post,
  put,
  request,
  setApiBaseUrl,
  setAuthTokenProvider,
  setUnauthorizedHandler,
  toPaginated,
} from './client';
export type { ApiRequestConfig, AuthTokenSnapshot } from './client';
export {
  ApiError,
  classifyApiCode,
  isConflictError,
  isRetryableApiError,
  isUnauthorizedError,
  normalizeApiError,
} from './errors';
export type { ApiErrorKind } from './errors';
export type { ApiEnvelope, ApiErrorBody, BackendPage, PaginatedResult } from './types';
