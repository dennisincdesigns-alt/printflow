"use client";
// Chart primitives built on Recharts, following one system:
// single-series charts use one hue; multi-series use the validated categorical
// order (fixed, never cycled); one y-axis only; recessive grid; hover tooltips; legends for ≥2 series.
import { useTheme } from "next-themes";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

const LIGHT = { series: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"], grid: "#e2e8f0", text: "#64748b", surface: "#ffffff" };
const DARK = { series: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"], grid: "#1e293b", text: "#94a3b8", surface: "#111827" };

export function useChartTheme() {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? DARK : LIGHT;
}

function TooltipBox({ active, payload, label, format }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; format?: (v: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-lift">
      {label && <p className="mb-1 font-semibold">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          <span className="text-muted-foreground">{p.name}</span>
          <span className="ml-auto pl-3 font-semibold tabular-nums">{format ? format(p.value) : p.value.toLocaleString()}</span>
        </p>
      ))}
    </div>
  );
}

export interface Series { key: string; name: string }

export function BarsChart({ data, xKey, series, height = 260, format, horizontal, colors }: {
  data: Record<string, unknown>[]; xKey: string; series: Series[]; height?: number; format?: (v: number) => string; horizontal?: boolean; colors?: string[];
}) {
  const t = useChartTheme();
  const multi = series.length > 1;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 12, left: horizontal ? 8 : -8, bottom: 0 }} barGap={2} barCategoryGap="28%">
        <CartesianGrid stroke={t.grid} strokeDasharray="0" vertical={!!horizontal} horizontal={!horizontal} />
        {horizontal ? <>
          <XAxis type="number" tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => (format ? format(v) : v.toLocaleString())} />
          <YAxis type="category" dataKey={xKey} tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} width={110} />
        </> : <>
          <XAxis dataKey={xKey} tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => (format ? format(v) : v.toLocaleString())} width={56} />
        </>}
        <Tooltip cursor={{ fill: t.grid, opacity: 0.5 }} content={<TooltipBox format={format} />} />
        {multi && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: t.text }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={t.series[i]} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} stroke={t.surface} strokeWidth={multi ? 1 : 0}>
            {colors && !multi && data.map((_, j) => <Cell key={j} fill={colors[j] ?? t.series[0]} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function LinesChart({ data, xKey, series, height = 260, format }: { data: Record<string, unknown>[]; xKey: string; series: Series[]; height?: number; format?: (v: number) => string }) {
  const t = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
        <CartesianGrid stroke={t.grid} vertical={false} />
        <XAxis dataKey={xKey} tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fill: t.text, fontSize: 11 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v) => (format ? format(v) : v.toLocaleString())} />
        <Tooltip cursor={{ stroke: t.text, strokeDasharray: "3 3" }} content={<TooltipBox format={format} />} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, color: t.text }} />}
        {series.map((s, i) => (
          <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={t.series[i]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: t.surface, fill: t.series[i] }} activeDot={{ r: 5 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function NoData({ height = 260, text = "No data for this period yet" }: { height?: number; text?: string }) {
  return <div className="flex items-center justify-center text-sm text-muted-foreground" style={{ height }}>{text}</div>;
}
