import { describe, expect, it } from 'vitest';
import { queueHealth, queuePoints, type QueueSummary } from './queues';

const ZERO = { waiting: 0, active: 0, delayed: 0, failed: 0, completed: 0, paused: 0 };

function summary(first: Partial<typeof ZERO>, last: Partial<typeof ZERO>): QueueSummary {
  return {
    name: 'emails',
    current: { ...ZERO, ...last },
    series: [
      { bucket: '2026-11-23T10:00:00Z', ...ZERO, ...first },
      { bucket: '2026-11-23T11:00:00Z', ...ZERO, ...last },
    ],
  };
}

describe('queueHealth', () => {
  it('is failing when failed jobs grew over the window', () => {
    expect(queueHealth(summary({ failed: 1 }, { failed: 4 }))).toBe('failing');
  });

  it('is backing up when the backlog grew past the floor', () => {
    expect(queueHealth(summary({ waiting: 10 }, { waiting: 40 }))).toBe('backing-up');
  });

  it('ignores a small backlog even if it doubled', () => {
    expect(queueHealth(summary({ waiting: 2 }, { waiting: 5 }))).toBe('healthy');
  });

  it('is healthy when counts are steady', () => {
    expect(queueHealth(summary({ waiting: 20, failed: 3 }, { waiting: 20, failed: 3 }))).toBe('healthy');
  });

  it('is healthy with no data', () => {
    expect(queueHealth({ name: 'x', current: ZERO, series: [] })).toBe('healthy');
  });
});

describe('queuePoints', () => {
  it('converts bucket timestamps to epoch milliseconds', () => {
    const [point] = queuePoints([{ bucket: '2026-11-23T10:00:00Z', ...ZERO, waiting: 3 }]);
    expect(point!.time).toBe(Date.parse('2026-11-23T10:00:00Z'));
    expect(point!.waiting).toBe(3);
  });
});
