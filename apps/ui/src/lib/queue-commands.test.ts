import { describe, expect, it } from 'vitest';
import { isSettled, latestCommandFor, type QueueCommand } from './queue-commands';

const command = (overrides: Partial<QueueCommand>): QueueCommand => ({ id: 'c', queue: 'emails', jobId: '1', action: 'retry', status: 'pending', requestedAt: '2026-01-01T00:00:00Z', result: null, ...overrides });

describe('queue commands', () => {
  it('treats only finished states as settled', () => {
    expect(['pending', 'claimed'].map((status) => isSettled(status as never))).toEqual([false, false]);
    expect(['succeeded', 'failed', 'expired'].map((status) => isSettled(status as never))).toEqual([true, true, true]);
  });

  it('finds the newest command for one job', () => {
    const older = command({ id: 'old', requestedAt: '2026-01-01T00:00:00Z' });
    const newer = command({ id: 'new', requestedAt: '2026-01-01T00:05:00Z' });

    expect(latestCommandFor([older, newer, command({ id: 'other', jobId: '2' })], 'emails', '1')?.id).toBe('new');
    expect(latestCommandFor([older], 'payments', '1')).toBeUndefined();
  });
});

describe('commands from an earlier failure', () => {
  it('hides a finished command that predates this failure', () => {
    const old = command({ status: 'succeeded', requestedAt: '2026-01-01T00:00:00Z' });

    expect(latestCommandFor([old], 'emails', '1', '2026-01-02T00:00:00Z')).toBeUndefined();
  });

  it('still shows a finished command made after the failure', () => {
    const after = command({ status: 'succeeded', requestedAt: '2026-01-02T00:01:00Z' });

    expect(latestCommandFor([after], 'emails', '1', '2026-01-02T00:00:00Z')).toBe(after);
  });

  it('keeps showing an open command whenever it was made', () => {
    const open = command({ status: 'pending', requestedAt: '2026-01-01T00:00:00Z' });

    expect(latestCommandFor([open], 'emails', '1', '2026-01-02T00:00:00Z')).toBe(open);
  });
});
