export interface WebSocketPoint {
  bucket: string;
  connections: number;
  messages: number;
}

export interface WebSocketServerSummary {
  service: string;
  server: string;
  opened: number;
  closed: number;
  abnormalCloses: number;
  errors: number;
  messages: number;
  connections: number;
  series: WebSocketPoint[];
}

export interface WebSocketChartPoint {
  time: number;
  connections: number;
  messages: number;
}

export type WebSocketHealth = 'healthy' | 'dropping' | 'erroring';

const MIN_CLOSES = 10;
const DROPPING_RATE = 0.3;
const ERROR_FLOOR = 10;

export function abnormalRate(server: WebSocketServerSummary): number {
  return server.closed > 0 ? server.abnormalCloses / server.closed : 0;
}

export function websocketHealth(server: WebSocketServerSummary): WebSocketHealth {
  if (server.closed >= MIN_CLOSES && abnormalRate(server) >= DROPPING_RATE) return 'dropping';
  if (server.errors >= ERROR_FLOOR) return 'erroring';
  return 'healthy';
}

export function websocketPoints(series: WebSocketPoint[]): WebSocketChartPoint[] {
  return series.map(({ bucket, ...rest }) => ({ time: new Date(bucket).getTime(), ...rest }));
}

export const WEBSOCKET_HEALTH_LABEL: Record<WebSocketHealth, string> = {
  healthy: 'Healthy',
  dropping: 'Dropping clients',
  erroring: 'Erroring',
};

export const WEBSOCKET_HEALTH_DOT: Record<WebSocketHealth, string> = {
  healthy: 'bg-[#16931F]',
  dropping: 'bg-[#DC2626]',
  erroring: 'bg-[#F59E0B]',
};
