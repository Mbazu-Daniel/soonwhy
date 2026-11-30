import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { timeLabel } from '~/lib/host-metrics-view';
import type { RedisChartPoint } from '~/lib/redis';

const GRID = 'rgba(255,255,255,0.08)';
const AXIS = { fontSize: 11, fill: 'rgba(255,255,255,0.55)' };
const TOOLTIP = {
  contentStyle: { background: '#0b1210', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'rgba(255,255,255,0.7)' },
};

interface RedisChartProps {
  points: RedisChartPoint[];
  dataKey: 'memoryUsed' | 'opsRate';
  name: string;
  color: string;
  format?: (value: number) => string;
}

export function RedisChart({ points, dataKey, name, color, format }: RedisChartProps) {
  const span = points.length > 1 ? points[points.length - 1]!.time - points[0]!.time : 0;
  const display = format ?? ((value: number) => value.toLocaleString());
  return (
    <div className="h-36">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="time" type="number" scale="time" domain={['dataMin', 'dataMax']} tick={AXIS} tickLine={false} axisLine={false} minTickGap={48} tickFormatter={(t: number) => timeLabel(t, span)} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} width={56} tickFormatter={(value: number) => display(value)} />
          <Tooltip {...TOOLTIP} labelFormatter={(t) => timeLabel(Number(t), span)} formatter={(value) => display(Number(value))} />
          <Area type="monotone" dataKey={dataKey} name={name} stroke={color} fill={color} fillOpacity={0.15} strokeWidth={2} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

