import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { TELEMETRY_HISTOGRAM_MAX_RANGE_MS } from '@soonwhy/shared/telemetry/constants';
import { api } from '~/lib/api';
import type { LogFieldName, LogFieldValue, LogHistogram, LogPage } from '~/lib/log-types';

export interface LogSearchParams {
  projectId: string | null | undefined;
  rangeKey: string;
  getWindow: () => { from: string; to: string };
  level: string;
  service: string;
  q: string;
}

export function histogramCoversWindow({ from, to }: { from: string; to: string }): boolean {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);
  return Number.isFinite(fromMs) && Number.isFinite(toMs) && fromMs <= toMs && fromMs >= toMs - TELEMETRY_HISTOGRAM_MAX_RANGE_MS;
}

export function canCombineLogHistogram(search: LogSearchParams): boolean {
  return histogramCoversWindow(search.getWindow());
}

export function quickValuesFromHistogram(
  histogram: LogHistogram | undefined,
): Partial<Record<'level' | 'service', LogFieldValue[]>> | undefined {
  if (!histogram) return undefined;
  const values = (buckets: LogHistogram['levels']): LogFieldValue[] =>
    (buckets?.buckets ?? []).slice(0, 10).map(({ key, doc_count }) => ({ value: String(key), count: doc_count }));
  return { level: values(histogram.levels), service: values(histogram.services) };
}

function paramsOf(
  search: LogSearchParams,
  extra: Record<string, string> = {},
  window = search.getWindow(),
): string {
  const params = new URLSearchParams({ ...window, ...extra });
  if (search.level !== 'all') params.set('level', search.level);
  if (search.service) params.set('service', search.service);
  if (search.q) params.set('q', search.q);
  return params.toString();
}

export function exportParams(search: LogSearchParams, format: 'ndjson' | 'csv'): string {
  return paramsOf(search, { format, limit: '1000' });
}

export function useLogPages(search: LogSearchParams, refetchMs: number | false) {
  return useInfiniteQuery({
    queryKey: ['log-pages', search.projectId, search.level, search.service, search.q, search.rangeKey],
    queryFn: ({ pageParam }) => {
      const window = search.getWindow();
      const includeHistogram = !pageParam && histogramCoversWindow(window);
      return api.get<LogPage>(`/projects/${search.projectId}/logs?${paramsOf(search, {
        limit: '50',
        ...(pageParam ? { cursor: pageParam } : {}),
        ...(includeHistogram ? { histogram: 'true' } : {}),
      }, window)}`);
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor || undefined,
    enabled: !!search.projectId,
    refetchInterval: refetchMs,
    placeholderData: keepPreviousData,
    retry: (count, error) => !(error instanceof Error && /Invalid search query/.test(error.message)) && count < 2,
  });
}

export function useLogHistogram(search: LogSearchParams, refetchMs: number | false) {
  return useQuery({
    queryKey: ['log-histogram', search.projectId, search.level, search.service, search.q, search.rangeKey],
    queryFn: () => api.get<LogHistogram>(`/projects/${search.projectId}/logs/histogram?${paramsOf(search)}`),
    enabled: !!search.projectId && !canCombineLogHistogram(search),
    refetchInterval: refetchMs,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useLogFields(search: LogSearchParams) {
  return useQuery({
    queryKey: ['log-fields', search.projectId, search.level, search.service, search.q, search.rangeKey],
    queryFn: () => api.get<{ data: LogFieldName[] }>(`/projects/${search.projectId}/logs/fields?${paramsOf(search)}`),
    enabled: !!search.projectId,
    placeholderData: keepPreviousData,
    retry: false,
  });
}

export function useLogFieldValues(search: LogSearchParams, field: string | null) {
  return useQuery({
    queryKey: ['log-field-values', search.projectId, field, search.level, search.service, search.q, search.rangeKey],
    queryFn: () => api.get<{ data: LogFieldValue[] }>(`/projects/${search.projectId}/logs/fields/values?${paramsOf(search, { field: field!, size: '10' })}`),
    enabled: !!search.projectId && !!field,
    retry: false,
  });
}
