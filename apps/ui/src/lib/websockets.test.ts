import { describe, expect, it } from 'vitest';
import { abnormalRate, websocketHealth, websocketPoints, type WebSocketServerSummary } from './websockets';

function server(overrides: Partial<WebSocketServerSummary> = {}): WebSocketServerSummary {
  return { service: 'chat-api', server: 'chat', opened: 100, closed: 100, abnormalCloses: 2, errors: 0, messages: 1000, connections: 50, series: [], ...overrides };
}

describe('websocketHealth', () => {
  it('is dropping when a third or more of closes are abnormal', () => {
    expect(websocketHealth(server({ abnormalCloses: 40 }))).toBe('dropping');
  });

  it('is erroring when socket errors pile up without disconnects', () => {
    expect(websocketHealth(server({ errors: 25 }))).toBe('erroring');
  });

  it('ignores a high rate on too few closes', () => {
    expect(websocketHealth(server({ closed: 4, abnormalCloses: 4 }))).toBe('healthy');
  });

  it('is healthy by default', () => {
    expect(websocketHealth(server())).toBe('healthy');
  });
});

describe('abnormalRate', () => {
  it('is zero with no closes', () => {
    expect(abnormalRate(server({ closed: 0, abnormalCloses: 0 }))).toBe(0);
  });
});

describe('websocketPoints', () => {
  it('converts bucket timestamps to epoch milliseconds', () => {
    const [point] = websocketPoints([{ bucket: '2026-11-23T10:00:00Z', connections: 5, messages: 9 }]);
    expect(point).toEqual({ time: Date.parse('2026-11-23T10:00:00Z'), connections: 5, messages: 9 });
  });
});
