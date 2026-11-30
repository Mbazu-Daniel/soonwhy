export interface SourceMapUploadOptions {
  apiKey: string;
  apiUrl: string;
  release: string;
  dir: string;
  urlPrefix?: string;
  deleteAfterUpload?: boolean;
  fetch?: typeof fetch;
  retryDelayMs?: number;
}

export interface SourceMapUploadResult {
  uploaded: number;
  skipped: string[];
  deleted: number;
}

export interface CollectedMap {
  file: string;
  bundlePath: string;
  size: number;
}
