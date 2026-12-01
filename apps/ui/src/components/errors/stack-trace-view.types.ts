import type { ResolvedFrame } from '~/lib/error-groups';

export interface SourceMapInfo {
  release: string;
  frames: ResolvedFrame[];
}
