import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import type { CycleFigures } from "@/lib/company";
import { CloseCycleButton, MarkSalariesPaid } from "@/components/admin/CycleControls";

export const metadata = { title: "Profit and salaries" };
export const dynamic = "force-dynamic";

type Line = { user_id: string; name: string; job_title: string | null; full_kobo: number; pct: number; due_kobo: number; savings_pct: number; savings_kobo: number; take_home_kobo: number; bank: string | null };
type Cycle = { cycle_start: string; cycle_end: string; revenue_kobo: number; rent_kobo: number; salary_full_kobo: number; commission_kobo: number; expenses_kobo: number;
  profit_kobo: number; result: "profit" | "loss"; salary_pct: number; salary_due_kobo: number; headcount: number; closed_at: string; salaries_paid_at: string | null; reference: string | null; lines: Line[] | null };
type Data = {
  current: CycleFigures;
  to_close: (CycleFigures & { pending_expenses: number }) | null;
  roster: { user_id: string; name: string; job_title: string | null; full_kobo: number; savings_pct: number; bank: string | null }[];
  cycles: Cycle[];
};

const range = (a: string, b: string) => `${longDate(a)} to ${longDate(b)}`;

export default async function CyclesPage() {
  const { supabase } = await requireRole(["super_admin"]);
  const { data, error } = await supabase.rpc("admin_cycles");
  const d = data as unknown as Data | null;
  if (error || !d) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load profit and salaries. Please refresh.</p>;
  const c = d.current;
  const unpaid = d.cycles.filter((x) => !x.salaries_paid_at);
  const rosterTotal = d.roster.reduce((s, r) => s + Number(r.full_kobo), 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Profit and salaries</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">Each cycle runs from the 10th to the 9th. When a cycle ends: approve or reject its pending expenses, close it, pay everyone, then mark salaries paid.
          Profit (or break-even) means 100% salary; a loss means {100 - c.loss_pct}%. Staff see the same figures in <Link href="/staff/company" className="underline">Company money</Link>.</p>
      </div>

      {d.to_close && (
        <section className="card space-y-3 border-brand/40 p-5" aria-label="Cycle to close">
          <h2 className="text-lg font-semibold">Ready to close: {range(d.to_close.cycle_start, d.to_close.cycle_end)}</h2>
          <p className="text-sm text-ink-soft">Money in {naira(d.to_close.revenue_kobo)} · costs {naira(d.to_close.costs_kobo)} (rent {naira(d.to_close.rent_kobo)}, salaries {naira(d.to_close.salary_full_kobo)}, commission {naira(d.to_close.commission_kobo)}, expenses {naira(d.to_close.expenses_kobo)})</p>
          <p className={`text-xl font-bold ${d.to_close.profit_kobo >= 0 ? "text-emerald-700" : "text-red-700"}`}>{d.to_close.profit_kobo >= 0 ? `${naira(d.to_close.profit_kobo)} profit → 100% salary` : `${naira(-d.to_close.profit_kobo)} loss → ${100 - d.to_close.loss_pct}% salary`}</p>
          {d.to_close.pending_expenses > 0 && <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{d.to_close.pending_expenses} expense{d.to_close.pending_expenses === 1 ? " is" : "s are"} still waiting for approval in this cycle. <Link href="/admin/expenses" className="font-semibold underline">Approve or reject</Link> before closing.</p>}
          <CloseCycleButton cycle={d.to_close.cycle_start} label={range(d.to_close.cycle_start, d.to_close.cycle_end)} disabled={d.to_close.pending_expenses > 0}
            result={d.to_close.profit_kobo >= 0 ? "Result: profit, full salary." : `Result: loss, ${100 - d.to_close.loss_pct}% salary.`} />
        </section>
      )}

      {unpaid.map((x) => (
        <section key={x.cycle_start} className="card overflow-hidden" aria-label="Salaries to pay">
          <div className="border-b border-line p-4">
            <h2 className="text-lg font-semibold">Pay salaries: {range(x.cycle_start, x.cycle_end)}</h2>
            <p className="text-sm text-ink-soft">Closed {x.result === "profit" ? "in profit" : "at a loss"} · {x.salary_pct}% salary · total {naira(x.salary_due_kobo)}. Send each person their take-home amount; their savings stay with the business until they leave.</p>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line text-ink-soft"><th className="p-3">Name</th><th className="p-3">Salary</th><th className="p-3">Due ({x.salary_pct}%)</th><th className="p-3">Savings</th><th className="p-3">Take-home</th><th className="p-3">Bank</th></tr></thead>
            <tbody>{(x.lines ?? []).map((l) => (
              <tr key={l.user_id} className="border-b border-line"><td className="p-3 font-medium">{l.name}<span className="block text-xs text-ink-mute">{l.job_title ?? ""}</span></td>
                <td className="p-3 tabular-nums">{naira(l.full_kobo)}</td><td className="p-3 tabular-nums">{naira(l.due_kobo)}</td>
                <td className="p-3 tabular-nums">{naira(l.savings_kobo)} <span className="text-xs text-ink-mute">({l.savings_pct}%)</span></td>
                <td className="p-3 font-semibold tabular-nums">{naira(l.take_home_kobo)}</td><td className="p-3 text-xs">{l.bank ?? "Missing"}</td></tr>))}</tbody>
          </table></div>
          <div className="p-4"><MarkSalariesPaid cycle={x.cycle_start} total={naira(x.salary_due_kobo)} /></div>
        </section>
      ))}

      <section className="card p-5" aria-label="This cycle">
        <h2 className="text-lg font-semibold">This cycle: {range(c.cycle_start, c.cycle_end)}</h2>
        <p className="mt-1 text-sm text-ink-soft">Day {c.days_gone} of {c.days}. Money in {naira(c.revenue_kobo)} · costs {naira(c.costs_kobo)} ·
          <strong className={c.profit_kobo >= 0 ? " text-emerald-700" : " text-red-700"}> {c.profit_kobo >= 0 ? `${naira(c.profit_kobo)} profit` : `${naira(-c.profit_kobo)} to break even`}</strong>
          {c.clothes_needed ? ` · about ${c.clothes_needed.toLocaleString("en-NG")} more clothes needed` : ""}.</p>
      </section>

      <section className="card overflow-hidden" aria-label="Salary list">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
          <h2 className="text-lg font-semibold">On salary now ({d.roster.length})</h2>
          <span className="text-sm text-ink-soft">{naira(rosterTotal)} a cycle · {naira(Math.round((rosterTotal * (100 - c.loss_pct)) / 100))} at a loss</span>
        </div>
        <ul className="divide-y divide-line">{d.roster.map((r) => (
          <li key={r.user_id} className="flex flex-wrap justify-between gap-2 p-4 text-sm"><span><Link href={`/admin/staff/${r.user_id}`} className="font-medium underline">{r.name}</Link> · {r.job_title ?? "-"} · saves {r.savings_pct}%</span><strong className="tabular-nums">{naira(r.full_kobo)}</strong></li>))}</ul>
        <p className="border-t border-line p-4 text-xs text-ink-mute">Change a salary in Staff. Marketing agents are not listed: they earn commission (see Marketing agent pay). Dismissed staff come off this list automatically.</p>
      </section>

      <section className="card overflow-x-auto p-4" aria-label="Closed cycles">
        <h2 className="font-semibold">Closed cycles</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Cycle</th><th className="p-2">Money in</th><th className="p-2">Result</th><th className="p-2">Salary</th><th className="p-2">Paid</th></tr></thead>
          <tbody>
            {d.cycles.map((x) => (
              <tr key={x.cycle_start} className="border-b border-line"><td className="p-2">{range(x.cycle_start, x.cycle_end)}</td><td className="p-2 tabular-nums">{naira(x.revenue_kobo)}</td>
                <td className={`p-2 tabular-nums ${x.result === "profit" ? "text-emerald-700" : "text-red-700"}`}>{x.profit_kobo >= 0 ? naira(x.profit_kobo) : `−${naira(-x.profit_kobo)}`}</td>
                <td className="p-2">{x.salary_pct}% · {naira(x.salary_due_kobo)}</td><td className="p-2">{x.salaries_paid_at ? `${longDate(x.salaries_paid_at.slice(0, 10))}${x.reference ? ` · ${x.reference}` : ""}` : "Not yet"}</td></tr>
            ))}
            {d.cycles.length === 0 && <tr><td colSpan={5} className="p-4 text-ink-soft">No cycle closed yet. The first one, {range(c.cycle_start, c.cycle_end)}, can be closed from {longDate(c.cycle_end)} + 1 day.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
