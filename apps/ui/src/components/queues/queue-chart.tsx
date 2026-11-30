import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { timeLabel } from '~/lib/host-metrics-view';
import type { QueuePoint } from '~/lib/queues';

const GRID = 'rgba(255,255,255,0.08)';
const AXIS = { fontSize: 11, fill: 'rgba(255,255,255,0.55)' };
const TOOLTIP = {
  contentStyle: { background: '#0b1210', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'rgba(255,255,255,0.7)' },
};

export function QueueChart({ points }: { points: QueuePoint[] }) {
  const span = points.length > 1 ? points[points.length - 1]!.time - points[0]!.time : 0;
  return (
    <div className="h-44">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} tickFormatter={(t: number) => timeLabel(t, span)} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} width={40} />
          <Tooltip {...TOOLTIP} labelFormatter={(t) => timeLabel(Number(t), span)} />
          <Area type="monotone" dataKey="waiting" name="Waiting" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.15} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Area type="monotone" dataKey="active" name="Active" stroke="#22c55e" fill="#22c55e" fillOpacity={0.15} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Area type="monotone" dataKey="failed" name="Failed" stroke="#ef4444" fill="#ef4444" fillOpacity={0.2} strokeWidth={2} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
