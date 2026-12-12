"use client";

import { useState } from "react";
import { getWashedRange, type WashedRange } from "@/app/admin/washed-actions";

export type WashedBucket = "day" | "week" | "month" | "all";
export type WashedPoint = { start: string; end: string; pieces: number; orders: number };
export type WashedData = { bucket: WashedBucket; series: WashedPoint[] };
type View = WashedBucket | "last_month" | "custom";

const TABS: { key: View; label: string }[] = [
  { key: "day", label: "Daily" }, { key: "week", label: "Weekly" }, { key: "month", label: "Monthly" },
  { key: "last_month", label: "Last month" }, { key: "all", label: "All time" }, { key: "custom", label: "Pick dates" },
];
const NOW: Record<WashedBucket, [string, string]> = { day: ["Today", "Yesterday"], week: ["This week", "Last week"], month: ["This month", "Last month"], all: ["This month", "Last month"] };
const SOURCE: Record<string, string> = { walk_in: "Walk-in at the hub", quick_order: "Agent quick orders", one_time: "Pickups", subscription: "Subscription plans" };

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => utc(d).toLocaleDateString("en-NG", { timeZone: "UTC", ...o });
const dShort = (d: string) => fmt(d, { day: "numeric", month: "short" });
const dLong = (d: string) => fmt(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const span = (a: string, b: string) => (a === b ? dLong(a) : `${fmt(a, { weekday: "short", day: "numeric", month: "short" })} – ${dLong(b)}`);
const n = (x: number) => Number(x).toLocaleString("en-NG");

function lagosToday(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return p;
}
function lastMonth(): [string, string] {
  const [y, m] = lagosToday().split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 2, 1)); const last = new Date(Date.UTC(y, m - 1, 0));
  return [first.toISOString().slice(0, 10), last.toISOString().slice(0, 10)];
}

function Bars({ series, unit }: { series: WashedPoint[]; unit: string }) {
  const max = Math.max(1, ...series.map((p) => p.pieces));
  const label = (p: WashedPoint) => (unit === "day" ? dLong(p.start) : span(p.start, p.end));
  const tick = (p: WashedPoint) => (unit === "month" ? fmt(p.start, { month: "short", year: "2-digit" }) : dShort(p.start));
  const every = series.length > 20 ? Math.ceil(series.length / 8) : series.length > 12 ? 2 : 1;
  // Numbers on top of the bars only when there is room for them; otherwise tap a bar to read it.
  const roomy = series.length <= 14;
  const [sel, setSel] = useState<number | null>(null);
  const picked = sel !== null ? series[sel] : null;
  return (
    <>
      {!roomy && (
        <p className="mt-4 min-h-[1.25rem] text-sm" aria-live="polite">
          {picked ? <><strong>{label(picked)}</strong>: {n(picked.pieces)} pieces · {n(picked.orders)} order{picked.orders === 1 ? "" : "s"}</> : <span className="text-ink-mute">Tap a bar to see its date and number.</span>}
        </p>
      )}
      <div className={`${roomy ? "mt-5" : "mt-2"} flex h-40 items-end gap-0.5 sm:gap-1`} role="group" aria-label={`Pieces per ${unit}`}>
        {series.map((p, i) => (
          <button key={p.start} type="button" onClick={() => setSel(sel === i ? null : i)} aria-pressed={sel === i}
            aria-label={`${label(p)}: ${p.pieces} pieces, ${p.orders} orders`} title={`${label(p)}: ${p.pieces} pieces, ${p.orders} orders`}
            className="flex h-full min-w-0 flex-1 flex-col justify-end focus:outline-none focus-visible:ring-2 focus-visible:ring-brand">
            {roomy && p.pieces > 0 && <span className="mb-0.5 text-center text-[10px] font-medium text-ink-soft">{p.pieces}</span>}
            <div className={`w-full rounded-t ${sel === i ? "bg-ink" : i === series.length - 1 ? "bg-brand" : "bg-brand/40"}`} style={{ height: `${Math.max(p.pieces > 0 ? 3 : 1, (p.pieces / max) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1 flex gap-0.5 sm:gap-1">
        {series.map((p, i) => <span key={p.start} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-[10px] text-ink-mute">{i % every === 0 ? tick(p) : ""}</span>)}
      </div>
    </>
  );
}

function DetailTable({ series, unit }: { series: WashedPoint[]; unit: string }) {
  return (
    <details className="mt-4 rounded-md border border-line">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">See every {unit} with exact dates ({series.length})</summary>
      <div className="max-h-80 overflow-y-auto">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-canvas text-ink-soft"><tr><th className="p-2 font-medium">{unit === "day" ? "Date" : "Dates"}</th><th className="p-2 text-right font-medium">Pieces</th><th className="p-2 text-right font-medium">Orders</th></tr></thead>
          <tbody>{[...series].reverse().map((p) => (
            <tr key={p.start} className="border-t border-line"><td className="p-2">{unit === "day" ? dLong(p.start) : span(p.start, p.end)}</td><td className="p-2 text-right font-medium">{n(p.pieces)}</td><td className="p-2 text-right">{n(p.orders)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

function RangeView({ r }: { r: WashedRange }) {
  const sources = Object.entries(r.by_source).sort((a, b) => b[1].pieces - a[1].pieces);
  return (
    <>
      <p className="mt-4 text-sm font-medium">Showing {span(r.from, r.to)} · {r.days} day{r.days === 1 ? "" : "s"}</p>
      <dl className="mt-3 grid gap-4 sm:grid-cols-4">
        <div><dt className="text-sm text-ink-mute">Pieces washed</dt><dd className="text-3xl font-bold tracking-tight">{n(r.pieces)}</dd></div>
        <div><dt className="text-sm text-ink-mute">Orders</dt><dd className="text-3xl font-bold tracking-tight">{n(r.orders)}</dd></div>
        <div><dt className="text-sm text-ink-mute">Average a day</dt><dd className="text-3xl font-bold tracking-tight">{n(Math.round((r.pieces / r.days) * 10) / 10)}</dd></div>
        <div><dt className="text-sm text-ink-mute">Busiest day</dt><dd className="text-xl font-bold">{r.busiest_day ? `${n(r.busiest_day.pieces)} pieces` : "-"}</dd>{r.busiest_day && <dd className="text-xs text-ink-mute">{dLong(r.busiest_day.day)}</dd>}</div>
      </dl>
      <Bars series={r.series} unit={r.unit} />
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Where the clothes came from</h3>
          {sources.length === 0 ? <p className="text-sm text-ink-mute">Nothing in this range.</p> : <ul className="mt-1 space-y-1 text-sm">{sources.map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span>{SOURCE[k] ?? k}</span><span><strong>{n(v.pieces)}</strong> pieces · {n(v.orders)} orders</span></li>)}</ul>}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Most washed items</h3>
          {r.top_items.length === 0 ? <p className="text-sm text-ink-mute">Nothing in this range.</p> : <ol className="mt-1 space-y-1 text-sm">{r.top_items.map((t, i) => <li key={t.name} className="flex justify-between gap-2"><span>{i + 1}. {t.name}</span><strong>{n(t.pieces)}</strong></li>)}</ol>}
        </div>
      </div>
      <DetailTable series={r.series} unit={r.unit} />
    </>
  );
}

/** Pieces that reached the shop. A piece counts on the day its order first arrived; cancelled orders never count. */
export function ClothesWashed({ data }: { data: Record<WashedBucket, WashedData | null> }) {
  const [view, setView] = useState<View>("day");
  const [range, setRange] = useState<WashedRange | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function load(a: string, b: string) {
    setBusy(true); setErr(null); setRange(null);
    const r = await getWashedRange(a, b);
    setBusy(false);
    if (r.ok && r.data) setRange(r.data); else setErr(r.message);
  }
  function pick(v: View) {
    setView(v); setErr(null);
    if (v === "last_month") { const [a, b] = lastMonth(); void load(a, b); }
    if (v === "custom") setRange(null);
  }

  const bucket = (view === "last_month" || view === "custom") ? null : view;
  const series = bucket ? data[bucket]?.series ?? [] : [];
  const cur = series[series.length - 1];
  const prev = series[series.length - 2];
  const total = series.reduce((s, p) => s + p.pieces, 0);
  const diff = cur && prev ? cur.pieces - prev.pieces : null;
  const unit = bucket === "day" ? "day" : bucket === "week" ? "week" : "month";
  const when = (p: WashedPoint | undefined) => (!p ? "" : unit === "day" ? dLong(p.start) : span(p.start, p.end));

  return (
    <section aria-label="Clothes washed" className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Clothes washed</h2>
          <p className="mt-1 text-sm text-ink-soft">Pieces that reached the shop, counted on the day the order arrived (Lagos time). Cancelled orders are left out.</p>
        </div>
        <div role="group" aria-label="Choose period" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => pick(t.key)} aria-pressed={view === t.key}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === t.key ? "bg-ink text-white" : "border border-line bg-white text-ink-soft hover:bg-canvas"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {view === "custom" && (
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (from && to) void load(from, to); }}>
          <div><label htmlFor="cw-from" className="block text-xs font-medium text-ink-soft">From</label><input id="cw-from" type="date" value={from} max={to || lagosToday()} onChange={(e) => setFrom(e.target.value)} className="rounded-md border border-line px-3 py-1.5 text-sm" required /></div>
          <div><label htmlFor="cw-to" className="block text-xs font-medium text-ink-soft">To</label><input id="cw-to" type="date" value={to} min={from || undefined} max={lagosToday()} onChange={(e) => setTo(e.target.value)} className="rounded-md border border-line px-3 py-1.5 text-sm" required /></div>
          <button className="btn-primary !py-1.5" disabled={busy || !from || !to}>{busy ? "Loading" : "Show"}</button>
        </form>
      )}

      {err && <p role="alert" className="mt-4 text-sm text-red-700">{err}</p>}
      {busy && <p className="mt-4 text-sm text-ink-soft">Loading…</p>}

      {(view === "last_month" || view === "custom") ? (range && <RangeView r={range} />) : !data[bucket!] ? <p role="alert" className="mt-4 text-sm text-red-700">Could not load clothes washed. Please refresh.</p> : (
        <>
          {series.length > 0 && <p className="mt-4 text-sm font-medium">Showing {span(series[0].start, series[series.length - 1].end)}</p>}
          <dl className="mt-3 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-ink-mute">{NOW[bucket!][0]}</dt>
              <dd className="text-xs text-ink-mute">{when(cur)}</dd>
              <dd className="text-3xl font-bold tracking-tight">{n(cur?.pieces ?? 0)}</dd>
              <dd className="text-xs text-ink-mute">{cur?.orders ?? 0} order{cur?.orders === 1 ? "" : "s"}{diff !== null && <> · {diff === 0 ? "same as before" : `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)} vs ${NOW[bucket!][1].toLowerCase()}`}</>}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-mute">{NOW[bucket!][1]}</dt>
              <dd className="text-xs text-ink-mute">{when(prev)}</dd>
              <dd className="text-3xl font-bold tracking-tight">{n(prev?.pieces ?? 0)}</dd>
              <dd className="text-xs text-ink-mute">{prev?.orders ?? 0} order{prev?.orders === 1 ? "" : "s"}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-mute">{bucket === "all" ? "All time" : `Total, ${series.length} ${unit}s`}</dt>
              <dd className="text-xs text-ink-mute">{series.length > 0 ? span(series[0].start, series[series.length - 1].end) : ""}</dd>
              <dd className="text-3xl font-bold tracking-tight">{n(total)}</dd>
            </div>
          </dl>
          <Bars series={series} unit={unit} />
          <DetailTable series={series} unit={unit} />
        </>
      )}
    </section>
  );
}
