export interface RawFrame {
  name: string;
  url: string;
  line: number;
  column: number;
}

export interface FrameContext {
  line: number;
  before: string[];
  text: string;
  after: string[];
}

export interface ResolvedFrame {
  name: string;
  source: string;
  line: number;
  column: number;
  generatedUrl: string;
  context: FrameContext | null;
}

export interface ResolvedStack {
  stack: string;
  frames: ResolvedFrame[];
}

export type SourceMapFiles = ReadonlyMap<string, string>;

export interface UploadedMapFile {
  buffer: Buffer;
  size: number;
}

export interface PreparedMap {
  path: string;
  json: string;
  size: number;
}

export interface SourceMapScope {
  orgId: string;
  projectId: string;
}
