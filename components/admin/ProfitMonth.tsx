"use client";

import { useState } from "react";
import { getProfitMonth, type ProfitMonth as PM } from "@/app/admin/profit-actions";

const n = (k: number) => "₦" + Math.round(Number(k) / 100).toLocaleString("en-NG");
const day = (d: string, year = false) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-NG", { timeZone: "UTC", day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}) });
const cycleName = (s: string, e: string) => `${day(s)} – ${day(e, true)}`;
const MODE: Record<string, string> = { cash: "Cash", transfer: "Bank transfer", pos: "POS", online: "Online (card)" };
const ym = (d: string) => d.slice(0, 7);

/** Profit for one business cycle (10th to the 9th): the same figures staff see in Company money. */
export function ProfitMonth({ initial }: { initial: PM | null }) {
  const [data, setData] = useState<PM | null>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  if (!data) return <section className="card p-5"><p role="alert" className="text-sm text-red-700">Could not load profit. Please refresh.</p></section>;
  const thisMonth = data.months[data.months.length - 1]?.month ?? data.month;
  const lastMonth = data.months[data.months.length - 2]?.month;
  const profit = Number(data.revenue_kobo) - Number(data.costs_kobo);
  const running = data.to_date < data.end;

  async function load(m: string) {
    setBusy(true); setErr(null); setOpen(null);
    const r = await getProfitMonth(m);
    setBusy(false);
    if (r.ok && r.data) setData(r.data); else setErr(r.message);
  }
  const btn = (active: boolean) => `rounded-md px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-white" : "border border-line bg-white text-ink-soft hover:bg-canvas"}`;

  return (
    <section aria-label="Profit" className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Profit · {cycleName(data.month, data.end)}</h2>
          <p className="mt-1 text-sm text-ink-soft">{data.new ? "Same figures as Company money: what the company made (client payments after agent commission), minus the daily rent saving, the full salary bill and every other expense." : "Earlier cycle: money in minus every expense recorded in these dates."}{running ? ` So far, up to ${day(data.to_date)}.` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Choose cycle">
          <button type="button" className={btn(ym(data.month) === ym(thisMonth))} disabled={busy} onClick={() => load(ym(thisMonth))}>This cycle</button>
          {lastMonth && <button type="button" className={btn(ym(data.month) === ym(lastMonth))} disabled={busy} onClick={() => load(ym(lastMonth))}>Last cycle</button>}
          <label className="sr-only" htmlFor="pm-month">Pick the month a cycle starts in (on the 10th)</label>
          <input id="pm-month" type="month" max={ym(thisMonth)} value={ym(data.month)} onChange={(e) => e.target.value && load(e.target.value)} className="rounded-md border border-line px-2 py-1 text-sm" />
        </div>
      </div>
      {err && <p role="alert" className="mt-3 text-sm text-red-700">{err}</p>}

      <dl className={`mt-4 grid gap-4 sm:grid-cols-3 ${busy ? "opacity-50" : ""}`}>
        <div><dt className="text-sm text-ink-mute">{data.new ? "Company made" : "Money in"}</dt><dd className="text-3xl font-bold tracking-tight">{n(data.revenue_kobo)}</dd>
          <dd className="text-xs text-ink-mute">{data.new && Number(data.commission_kobo) > 0 ? `Clients paid ${n(data.gross_kobo)}, less ${n(data.commission_kobo)} agent commission. ` : ""}{Object.entries(data.by_mode).map(([k, v]) => `${MODE[k] ?? k} ${n(v)}`).join(" · ") || "No payments"}</dd></div>
        <div><dt className="text-sm text-ink-mute">Costs</dt><dd className="text-3xl font-bold tracking-tight">{n(data.costs_kobo)}</dd></div>
        <div><dt className="text-sm text-ink-mute">{profit >= 0 ? "Profit" : "Loss"}</dt>
          <dd className={`text-3xl font-bold tracking-tight ${profit >= 0 ? "text-emerald-700" : "text-red-700"}`}>{profit < 0 ? "−" : ""}{n(Math.abs(profit))}</dd></div>
      </dl>

      <div className="mt-5">
        <h3 className="text-sm font-semibold">Where the money went</h3>
        {data.costs.length === 0 ? <p className="mt-1 text-sm text-ink-mute">No costs recorded in this cycle.</p> : (
          <ul className="mt-2 divide-y divide-line rounded-md border border-line">
            {data.costs.map((c) => {
              const pct = Number(data.costs_kobo) > 0 ? Math.round((Number(c.kobo) / Number(data.costs_kobo)) * 100) : 0;
              return (
                <li key={c.category} className="text-sm">
                  <button type="button" className="flex w-full items-center gap-3 p-3 text-left hover:bg-canvas" aria-expanded={open === c.category} onClick={() => setOpen(open === c.category ? null : c.category)}>
                    <span className="min-w-0 flex-1"><span className="font-medium">{c.category}</span> <span className="text-ink-mute">· {c.count} item{c.count === 1 ? "" : "s"}</span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-canvas"><span className="block h-full bg-brand" style={{ width: `${pct}%` }} /></span></span>
                    <strong>{n(c.kobo)}</strong><span className="w-10 text-right text-xs text-ink-mute">{pct}%</span>
                  </button>
                  {open === c.category && (
                    <ul className="space-y-1 bg-canvas px-4 py-2 text-xs">
                      {c.items.map((i, k) => <li key={k} className="flex justify-between gap-2"><span>{new Date(`${i.on}T00:00:00Z`).toLocaleDateString("en-NG", { timeZone: "UTC", day: "numeric", month: "short" })} · {i.label}{i.auto ? " (automatic)" : ""}</span><span className="font-medium">{n(i.kobo)}</span></li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-2 text-xs text-ink-mute">On salary now: {n(data.salary_now_kobo)} a cycle for {data.salary_now_count} staff. Close cycles and pay salaries in Profit and salaries.</p>
      </div>

      <div className="mt-5 overflow-x-auto">
        <h3 className="text-sm font-semibold">Last 6 cycles</h3>
        <table className="mt-2 w-full text-left text-sm">
          <thead className="text-ink-soft"><tr><th className="p-2 font-medium">Cycle</th><th className="p-2 text-right font-medium">Made</th><th className="p-2 text-right font-medium">Costs</th><th className="p-2 text-right font-medium">Profit</th></tr></thead>
          <tbody>{[...data.months].reverse().filter((m) => Number(m.revenue_kobo) > 0 || Number(m.costs_kobo) > 0).map((m) => {
            const p = Number(m.revenue_kobo) - Number(m.costs_kobo);
            return <tr key={m.month} className="border-t border-line"><td className="p-2"><button type="button" className="underline-offset-2 hover:underline" onClick={() => load(ym(m.month))}>{cycleName(m.month, m.end)}</button></td><td className="p-2 text-right">{n(m.revenue_kobo)}</td><td className="p-2 text-right">{n(m.costs_kobo)}</td><td className={`p-2 text-right font-semibold ${p >= 0 ? "text-emerald-700" : "text-red-700"}`}>{p < 0 ? "−" : ""}{n(Math.abs(p))}</td></tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );
}
