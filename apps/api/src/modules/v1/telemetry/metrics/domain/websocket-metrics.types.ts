export interface WebSocketTotals {
  service: string;
  server: string;
  opened: number;
  closed: number;
  abnormalCloses: number;
  errors: number;
  messages: number;
  connections: number;
}

export interface WebSocketPoint {
  bucket: string;
  connections: number;
  messages: number;
}

export interface WebSocketSummary extends WebSocketTotals {
  series: WebSocketPoint[];
}

export interface WebSocketTotalsBucket {
  key: string;
  by_server?: {
    buckets?: Array<{
      key: string;
      by_name?: {
        buckets?: Array<{ key: string; total?: { value?: number | null }; latest?: { value?: number | null } }>;
      };
    }>;
  };
}

export interface WebSocketAbnormalBucket {
  key: string;
  by_server?: { buckets?: Array<{ key: string; doc_count: number }> };
}

export interface WebSocketSeriesBucket {
  key_as_string?: string;
  by_server?: {
    buckets?: Array<{
      key: string;
      by_name?: { buckets?: Array<{ key: string; average?: { value?: number | null }; total?: { value?: number | null } }> };
    }>;
  };
}
