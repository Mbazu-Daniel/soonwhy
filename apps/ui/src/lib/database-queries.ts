import type { QuerySort } from './database-queries.types';

export const SORT_OPTIONS: Array<{ value: QuerySort; label: string }> = [
  { value: 'total', label: 'Total time' },
  { value: 'calls', label: 'Calls' },
  { value: 'average', label: 'Average' },
  { value: 'p95', label: 'p95' },
  { value: 'slowest', label: 'Slowest call' },
];

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

export function durationText(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms';
  if (ms >= HOUR) return `${(ms / HOUR).toFixed(1)} h`;
  if (ms >= MINUTE) return `${(ms / MINUTE).toFixed(1)} min`;
  if (ms >= SECOND) return `${(ms / SECOND).toFixed(1)} s`;
  return `${Number(ms.toPrecision(2))} ms`;
}

export function shareText(share: number): string {
  if (!Number.isFinite(share) || share <= 0) return '0%';
  if (share < 0.001) return '<0.1%';
  return `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;
}

export function changeText(change: number | null, isNew: boolean): string {
  if (isNew) return 'new';
  if (change === null) return '—';
  if (Math.abs(change) < 1) return 'no change';
  return `${change > 0 ? '+' : '−'}${Math.abs(change).toFixed(0)}%`;
}

export function changeTone(change: number | null, isNew: boolean): 'worse' | 'better' | 'neutral' {
  if (isNew || change === null || Math.abs(change) < 10) return 'neutral';
  return change > 0 ? 'worse' : 'better';
}

export function errorText(errors: number, rate: number): string {
  if (errors === 0) return '—';
  return `${errors.toLocaleString()} (${(rate * 100).toFixed(rate < 0.01 ? 1 : 0)}%)`;
}

export function listedShareText(shownShare: number, listed: number, queryCount: number): string {
  if (queryCount <= listed) return 'All queries are listed.';
  return `The ${listed} listed queries use ${shareText(shownShare)} of database time, out of ${queryCount.toLocaleString()} queries.`;
}
