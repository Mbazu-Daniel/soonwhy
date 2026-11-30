import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { parseStackTrace } from '~/lib/stack-trace';
import type { ResolvedFrame } from '~/lib/error-groups';
import type { StackFrame, StackSection } from '~/lib/stack-trace.types';
import { CodeContext } from './code-context';
import type { SourceMapInfo } from './stack-trace-view.types';

const BROWSER_FILE = /^https?:\/\//i;

function keyOf(file: string, line: number | null, column: number | null): string {
  return `${file}:${line}:${column}`;
}

function FrameRow({ frame, resolved, open, onToggle }: { frame: StackFrame; resolved: ResolvedFrame | undefined; open: boolean; onToggle: () => void }) {
  const app = frame.origin === 'app';
  const context = resolved?.context ?? null;
  return (
    <li className={app ? 'bg-[#FDE8E6]/40' : 'text-muted-foreground'}>
      <div className="flex flex-wrap items-baseline gap-x-2 px-3 py-1.5 font-mono text-xs leading-5">
        <span className={app ? 'font-semibold text-foreground' : ''}>{frame.fn}</span>
        <span className="break-all">
          {frame.file}
          {frame.line !== null && `:${frame.line}`}
          {frame.column !== null && `:${frame.column}`}
        </span>
        {context && (
          <button type="button" onClick={onToggle} aria-expanded={open} className="ml-auto text-[11px] font-sans text-foreground underline underline-offset-2">
            {open ? 'Hide code' : 'Show code'}
          </button>
        )}
      </div>
      {context && open && <CodeContext context={context} />}
    </li>
  );
}

function Section({ section, showAll, resolved, openKey, onToggle }: { section: StackSection; showAll: boolean; resolved: Map<string, ResolvedFrame>; openKey: string; onToggle: (key: string) => void }) {
  const visible = showAll ? section.frames : section.frames.filter((frame) => frame.origin === 'app');
  const hidden = section.frames.length - visible.length;
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      {section.header && (
        <p className="whitespace-pre-wrap break-words bg-muted px-3 py-2 font-mono text-xs font-medium">
          {section.isCause && <span className="mr-2 text-muted-foreground">Caused by</span>}
          {section.header}
        </p>
      )}
      {visible.length > 0 && <ul className="divide-y divide-border">{visible.map((frame, index) => {
        const key = keyOf(frame.file, frame.line, frame.column);
        return <FrameRow key={`${frame.raw}-${index}`} frame={frame} resolved={resolved.get(key)} open={openKey === key} onToggle={() => onToggle(key)} />;
      })}</ul>}
      {!showAll && hidden > 0 && <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">{hidden} library and internal {hidden === 1 ? 'frame' : 'frames'} hidden</p>}
    </div>
  );
}

function SourceMapHint({ release }: { release: string }) {
  return (
    <p className="rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
      {release
        ? <>Source maps for release <span className="font-mono">{release}</span> were not found, so this browser stack is still minified. Upload them from your build with <span className="font-mono">soonwhy-sourcemaps upload --release {release} --dir &lt;build dir&gt;</span>.</>
        : 'This browser error has no release, so source maps cannot be matched to it. Send the release with your events.'}
    </p>
  );
}

export function StackTraceView({ stack, sourceMaps }: { stack: string; sourceMaps?: SourceMapInfo }) {
  const [showAll, setShowAll] = useState(false);
  const [copied, setCopied] = useState(false);
  const sections = parseStackTrace(stack);
  const resolved = new Map((sourceMaps?.frames ?? []).map((frame) => [keyOf(frame.source, frame.line, frame.column), frame]));
  const firstWithCode = sections.flatMap((section) => section.frames).find((frame) => frame.origin === 'app' && resolved.get(keyOf(frame.file, frame.line, frame.column))?.context);
  const [openKey, setOpenKey] = useState(firstWithCode ? keyOf(firstWithCode.file, firstWithCode.line, firstWithCode.column) : '');
  const toggle = (key: string) => setOpenKey((current) => (current === key ? '' : key));
  const minified = Boolean(sourceMaps) && resolved.size === 0 && sections.some((section) => section.frames.some((frame) => BROWSER_FILE.test(frame.file)));
  const hasFrames = sections.some((section) => section.frames.length > 0);
  const hasApp = sections.some((section) => section.frames.some((frame) => frame.origin === 'app'));
  const expanded = showAll || !hasApp;

  const copy = () => {
    void navigator.clipboard.writeText(stack).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  if (!hasFrames) return <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs leading-5">{stack}</pre>;

  return (
    <div className="space-y-2">
      {minified && sourceMaps && <SourceMapHint release={sourceMaps.release} />}
      <div className="flex items-center justify-between">
        {hasApp ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => setShowAll((value) => !value)}>
            {showAll ? <ChevronDown className="mr-1 h-3.5 w-3.5" /> : <ChevronRight className="mr-1 h-3.5 w-3.5" />}
            {showAll ? 'Hide library frames' : 'Show all frames'}
          </Button>
        ) : <span />}
        <Button type="button" size="sm" variant="ghost" onClick={copy}>
          {copied ? <Check className="mr-1 h-3.5 w-3.5" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div className="max-h-96 space-y-2 overflow-auto">
        {sections.map((section, index) => <Section key={`${section.header}-${index}`} section={section} showAll={expanded} resolved={resolved} openKey={openKey} onToggle={toggle} />)}
      </div>
    </div>
  );
}
