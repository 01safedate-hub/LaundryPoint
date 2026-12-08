"use client";

import { useState } from "react";

export type WashedBucket = "day" | "week" | "month" | "all";
export type WashedPoint = { start: string; end: string; pieces: number; orders: number };
export type WashedData = { bucket: WashedBucket; series: WashedPoint[] };

const TABS: { key: WashedBucket; label: string; now: string; before: string }[] = [
  { key: "day", label: "Daily", now: "Today", before: "yesterday" },
  { key: "week", label: "Weekly", now: "This week", before: "last week" },
  { key: "month", label: "Monthly", now: "This month", before: "last month" },
  { key: "all", label: "All time", now: "This month", before: "last month" },
];

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => utc(d).toLocaleDateString("en-NG", { timeZone: "UTC", ...o });
const tick = (p: WashedPoint, b: WashedBucket) => (b === "all" ? fmt(p.start, { month: "short", year: "2-digit" }) : b === "month" ? fmt(p.start, { month: "short" }) : fmt(p.start, { day: "numeric", month: "short" }));
const period = (p: WashedPoint, b: WashedBucket) =>
  b === "day" ? fmt(p.start, { weekday: "short", day: "numeric", month: "short" })
  : b === "week" ? `${fmt(p.start, { day: "numeric", month: "short" })} – ${fmt(p.end, { day: "numeric", month: "short" })}`
  : fmt(p.start, { month: "long", year: "numeric" });

/** Pieces that reached the shop, by day, week or month. A piece counts on the day its order first arrived; cancelled orders never count. */
export function ClothesWashed({ data }: { data: Record<WashedBucket, WashedData | null> }) {
  const [bucket, setBucket] = useState<WashedBucket>("day");
  const tab = TABS.find((t) => t.key === bucket)!;
  const series = data[bucket]?.series ?? [];
  const cur = series[series.length - 1];
  const prev = series[series.length - 2];
  const total = series.reduce((s, p) => s + p.pieces, 0);
  const max = Math.max(1, ...series.map((p) => p.pieces));
  const diff = cur && prev ? cur.pieces - prev.pieces : null;

  return (
    <section aria-label="Clothes washed" className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Clothes washed</h2>
          <p className="mt-1 text-sm text-ink-soft">Pieces that reached the shop. Cancelled orders are left out.</p>
        </div>
        <div role="group" aria-label="Group by" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button key={t.key} type="button" onClick={() => setBucket(t.key)} aria-pressed={bucket === t.key}
              className={`rounded-md px-3 py-1.5 text-sm font-medium ${bucket === t.key ? "bg-ink text-white" : "border border-line bg-white text-ink-soft hover:bg-canvas"}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {!data[bucket] ? <p role="alert" className="mt-4 text-sm text-red-700">Could not load clothes washed. Please refresh.</p> : (
        <>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-sm text-ink-mute">{tab.now}</dt>
              <dd className="text-3xl font-bold tracking-tight">{(cur?.pieces ?? 0).toLocaleString("en-NG")}</dd>
              <dd className="text-xs text-ink-mute">
                {cur?.orders ?? 0} order{cur?.orders === 1 ? "" : "s"}
                {diff !== null && <> · {diff === 0 ? `same as ${tab.before}` : `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)} vs ${tab.before}`}</>}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-mute">{tab.before.charAt(0).toUpperCase() + tab.before.slice(1)}</dt>
              <dd className="text-3xl font-bold tracking-tight">{(prev?.pieces ?? 0).toLocaleString("en-NG")}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-mute">{bucket === "all" ? `All time (since ${series[0] ? fmt(series[0].start, { month: "short", year: "numeric" }) : "start"})` : `Total in chart (${series.length} ${bucket === "day" ? "days" : bucket === "week" ? "weeks" : "months"})`}</dt>
              <dd className="text-3xl font-bold tracking-tight">{total.toLocaleString("en-NG")}</dd>
            </div>
          </dl>

          <div className="mt-5 flex h-40 items-end gap-1" role="img" aria-label={`Pieces washed per ${bucket === "all" ? "month" : bucket}: ${series.map((p) => `${period(p, bucket)} ${p.pieces}`).join(", ")}`}>
            {series.map((p, i) => (
              <div key={p.start} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${period(p, bucket)}: ${p.pieces} pieces, ${p.orders} orders`}>
                {p.pieces > 0 && <span className="mb-0.5 text-center text-[10px] font-medium text-ink-soft">{p.pieces}</span>}
                <div className={`w-full rounded-t ${i === series.length - 1 ? "bg-brand" : "bg-brand/40"}`} style={{ height: `${Math.max(p.pieces > 0 ? 3 : 1, (p.pieces / max) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div aria-hidden className="mt-1 flex gap-1">
            {series.map((p, i) => (
              <span key={p.start} className="min-w-0 flex-1 truncate text-center text-[10px] text-ink-mute">
                {i % (bucket === "day" ? 2 : 1) === 0 || i === series.length - 1 ? tick(p, bucket) : ""}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
