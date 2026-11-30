"use client";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useT } from "@/lib/i18n/client";
import { formatMoney } from "@/lib/money";

const GRAPHITE = "#24272B";
const PALETTE = ["#24272B", "#5B6470", "#8E97A3", "#C2C8D0", "#3B82F6", "#16A34A", "#F59E0B", "#DC2626", "#7C3AED", "#0891B2", "#DB2777", "#65A30D"];

function shortMoney(v: number) {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1000) return `${Math.round(v / 1000)}k`;
  return String(Math.round(v));
}

function fmtDateLabel(d: string) {
  if (d.length === 7) return d.slice(5) + "." + d.slice(2, 4);
  return `${d.slice(8, 10)}.${d.slice(5, 7)}`;
}

export function AreaSeries({ data, height = 240 }: { data: { date: string; total: number }[]; height?: number }) {
  const { locale, t } = useT();
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-muted">{t("common.noData")}</div>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={GRAPHITE} stopOpacity={0.18} />
            <stop offset="100%" stopColor={GRAPHITE} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="#EEF0F3" vertical={false} />
        <XAxis dataKey="date" tickFormatter={fmtDateLabel} tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} minTickGap={16} />
        <YAxis tickFormatter={shortMoney} tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} width={44} />
        <Tooltip formatter={(v) => formatMoney(Number(v), locale)} labelFormatter={(l) => fmtDateLabel(String(l))} contentStyle={{ borderRadius: 10, border: "1px solid #E6E8EC", fontSize: 12 }} />
        <Area type="monotone" dataKey="total" stroke={GRAPHITE} strokeWidth={2} fill="url(#g)" name={t("an.purchases")} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function HBar({ data, height }: { data: { label: string; total: number }[]; height?: number }) {
  const { locale, t } = useT();
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-muted">{t("common.noData")}</div>;
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(160, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" width={140} tick={{ fontSize: 12, fill: GRAPHITE }} axisLine={false} tickLine={false} />
        <Tooltip formatter={(v) => formatMoney(Number(v), locale)} contentStyle={{ borderRadius: 10, border: "1px solid #E6E8EC", fontSize: 12 }} cursor={{ fill: "#F5F6F8" }} />
        <Bar dataKey="total" fill={GRAPHITE} radius={[0, 6, 6, 0]} barSize={18} name={t("an.purchases")} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data }: { data: { label: string; total: number }[] }) {
  const { locale, t } = useT();
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-muted">{t("common.noData")}</div>;
  return (
    <ResponsiveContainer width="100%" height={260}>
      <PieChart>
        <Pie data={data} dataKey="total" nameKey="label" innerRadius={60} outerRadius={95} paddingAngle={1} stroke="#fff">
          {data.map((_, i) => <Cell key={i} fill={PALETTE[i % PALETTE.length]} />)}
        </Pie>
        <Tooltip formatter={(v) => formatMoney(Number(v), locale)} contentStyle={{ borderRadius: 10, border: "1px solid #E6E8EC", fontSize: 12 }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
}

/** Динаміка ціни по постачальниках (кожна лінія — постачальник). */
export function PriceLines({ data, series, unit }: { data: Record<string, number | string | null>[]; series: string[]; unit: string }) {
  const { locale, t } = useT();
  if (!data.length) return <div className="flex h-40 items-center justify-center text-sm text-muted">{t("common.noData")}</div>;
  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid stroke="#EEF0F3" vertical={false} />
        <XAxis dataKey="date" tickFormatter={fmtDateLabel} tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} />
        <YAxis tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} width={48} domain={["auto", "auto"]} />
        <Tooltip formatter={(v) => `${formatMoney(Number(v), locale)}/${unit}`} labelFormatter={(l) => fmtDateLabel(String(l))} contentStyle={{ borderRadius: 10, border: "1px solid #E6E8EC", fontSize: 12 }} />
        <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => <Line key={s} type="stepAfter" dataKey={s} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={{ r: 3 }} connectNulls />)}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function StatusBars({ data }: { data: { label: string; count: number; color: string }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid stroke="#EEF0F3" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} interval={0} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#6B7079" }} axisLine={false} tickLine={false} width={32} />
        <Tooltip contentStyle={{ borderRadius: 10, border: "1px solid #E6E8EC", fontSize: 12 }} cursor={{ fill: "#F5F6F8" }} />
        <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={28}>
          {data.map((d, i) => <Cell key={i} fill={d.color} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
