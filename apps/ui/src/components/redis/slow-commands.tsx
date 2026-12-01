import type { SlowCommand } from '~/lib/redis';

export function SlowCommands({ commands }: { commands: SlowCommand[] }) {
  if (commands.length === 0) {
    return <p className="text-sm text-muted-foreground">No slow commands in this range.</p>;
  }
  return (
    <ul className="divide-y divide-border rounded-lg border border-border">
      {commands.map((command) => (
        <li key={`${command.timestamp}-${command.command}-${command.durationMs}`} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
          <span className="font-mono">{command.command || 'unknown'}</span>
          <span className="text-xs text-muted-foreground">{command.instance}</span>
          <span className="tabular-nums">{command.durationMs.toFixed(1)} ms</span>
          <time className="text-xs text-muted-foreground" dateTime={command.timestamp}>{new Date(command.timestamp).toLocaleTimeString()}</time>
        </li>
      ))}
    </ul>
  );
}
