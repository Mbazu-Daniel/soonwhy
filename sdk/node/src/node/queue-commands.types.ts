export interface RetryableJob {
  retry(): Promise<void>;
}

export interface CommandQueue {
  name: string;
  getJob(id: string): Promise<RetryableJob | undefined | null>;
}

export interface QueueCommandOptions {
  apiEndpoint: string;
  apiKey: string;
  queues: CommandQueue[];
  fetch?: typeof fetch;
  intervalMs?: number;
  timeoutMs?: number;
  onError?: (error: unknown) => void;
}

export interface QueueCommandListener {
  stop(): void;
  poll(): Promise<number>;
}

export interface ClaimedCommand {
  id: string;
  queue: string;
  jobId: string;
  action: string;
}
