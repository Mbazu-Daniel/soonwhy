import type { FrameContext } from '~/lib/error-groups';

export function CodeContext({ context }: { context: FrameContext }) {
  const first = context.line - context.before.length;
  const rows = [
    ...context.before.map((text, index) => ({ number: first + index, text, failing: false })),
    { number: context.line, text: context.text, failing: true },
    ...context.after.map((text, index) => ({ number: context.line + 1 + index, text, failing: false })),
  ];
  return (
    <pre aria-label="Source code around the failing line" className="overflow-x-auto border-t border-border bg-muted/40 py-2 font-mono text-xs leading-5">
      {rows.map((row) => (
        <div key={row.number} className={`flex gap-3 px-3 ${row.failing ? 'bg-[#FDE8E6] font-medium text-[#8A1C13]' : 'text-muted-foreground'}`}>
          <span className="w-8 shrink-0 select-none text-right">{row.number}</span>
          <span className="whitespace-pre">{row.text || ' '}</span>
        </div>
      ))}
    </pre>
  );
}
