import { QueryClient } from '@tanstack/react-query';
import { ApiError, isRetryableApiError } from '@/services/api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry(failureCount, error) {
        if (error instanceof ApiError && !isRetryableApiError(error)) {
          return false;
        }
        return failureCount < 2;
      },
    },
    mutations: {
      networkMode: 'always',
      retry: false,
    },
  },
});
