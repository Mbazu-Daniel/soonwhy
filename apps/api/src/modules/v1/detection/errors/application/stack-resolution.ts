import { resolveStack } from "../../../telemetry/source-maps/domain/source-map-resolver";
import { parseFrame } from "../../../telemetry/source-maps/domain/stack-frames";
import type { SourceMapFiles } from "../../../telemetry/source-maps/domain/source-map.types";
import type { ErrorGroupDetail } from "../domain/error.types";

export type MapLoader = (release: string, urls: string[]) => Promise<SourceMapFiles>;

function urlsOf(stack: string | undefined): string[] {
  return (stack ?? "").split("\n").flatMap((line) => {
    const frame = parseFrame(line);
    return frame ? [frame.url] : [];
  });
}

function urlsByRelease(detail: ErrorGroupDetail): Map<string, string[]> {
  const byRelease = new Map<string, string[]>();
  for (const occurrence of detail.occurrences) {
    if (!occurrence.release) continue;
    const urls = byRelease.get(occurrence.release) ?? [];
    urls.push(...urlsOf(occurrence.stackTrace), ...urlsOf(detail.exception), ...urlsOf(detail.traceException?.stacktrace));
    byRelease.set(occurrence.release, urls);
  }
  return byRelease;
}

async function loadAll(byRelease: Map<string, string[]>, load: MapLoader): Promise<Map<string, SourceMapFiles>> {
  const loaded = new Map<string, SourceMapFiles>();
  for (const [release, urls] of byRelease) {
    try {
      loaded.set(release, await load(release, [...new Set(urls)]));
    } catch {
      loaded.set(release, new Map());
    }
  }
  return loaded;
}

export async function resolveDetailStacks(detail: ErrorGroupDetail, load: MapLoader): Promise<ErrorGroupDetail> {
  const maps = await loadAll(urlsByRelease(detail), load);
  if ([...maps.values()].every((files) => files.size === 0)) return detail;

  const occurrences = detail.occurrences.map((occurrence) => {
    const files = maps.get(occurrence.release);
    if (!files || !occurrence.stackTrace) return occurrence;
    const resolved = resolveStack(occurrence.stackTrace, files);
    return { ...occurrence, stackTrace: resolved.stack, frames: resolved.frames };
  });

  const lead = occurrences.find((item) => item.traceId && item.traceId === detail.traceId) ?? occurrences[0];
  const leadFiles = lead ? maps.get(lead.release) : undefined;
  const exception = leadFiles && detail.exception ? resolveStack(detail.exception, leadFiles) : null;
  const traceStack = detail.traceException?.stacktrace;
  const traceResolved = leadFiles && traceStack ? resolveStack(traceStack, leadFiles) : null;

  return {
    ...detail,
    exception: exception?.stack ?? detail.exception,
    exceptionFrames: (traceResolved ?? exception)?.frames ?? [],
    traceException: detail.traceException && traceResolved
      ? { ...detail.traceException, stacktrace: traceResolved.stack }
      : detail.traceException,
    occurrences,
  };
}
