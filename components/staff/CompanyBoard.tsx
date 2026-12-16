import Link from "next/link";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import type { CompanyBoard as Board } from "@/lib/company";
import type { Proof } from "@/lib/proofs";
import { ProofLinks } from "@/components/admin/ProofLinks";

const signed = (k: number) => (k < 0 ? `−${naira(-k)}` : naira(k));

/** The open-books board: what came in, every cost, profit or loss so far, and clothes needed to break even. */
export function CompanyBoard({ board: b, proofs, base = "/staff/company", compact = false }: { board: Board; proofs: Map<string, Proof[]>; base?: string; compact?: boolean }) {
  const inProfit = b.profit_kobo >= 0;
  const covered = b.company_costs_kobo > 0 ? Math.max(0, Math.min(100, Math.round((b.company_revenue_kobo / b.company_costs_kobo) * 100))) : 100;
  const isCurrent = b.cycle_start === b.current_cycle;
  const fullPay = b.closed ? b.result === "profit" : inProfit;
  return (
    <div className="space-y-6">
      <section aria-label="Profit or loss" className={`rounded-2xl border p-5 sm:p-6 ${inProfit ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
        <p className="text-xs font-semibold uppercase tracking-widest text-ink-soft">
          {longDate(b.cycle_start)} to {longDate(b.cycle_end)} · {b.closed ? "closed" : b.over ? "ended, waiting to be closed" : `day ${b.days_gone} of ${b.days}, ${b.days_left} left`}
        </p>
        <p className={`mt-2 text-3xl font-bold tabular-nums sm:text-4xl ${inProfit ? "text-emerald-800" : "text-amber-900"}`}>
          {inProfit ? `${naira(b.profit_kobo)} profit` : `${naira(-b.profit_kobo)} to break even`}
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          {b.closed
            ? (b.result === "profit" ? `Closed in profit. Everyone was paid 100% of their salary.` : `Closed at a loss. Everyone was paid ${b.salary_pct}% of their salary.`)
            : inProfit
              ? "We are in profit for this cycle. If it stays this way, everyone gets their full salary."
              : `Every cycle starts in the red by the full salary bill, and the rent saving is added every day. If we close at a loss, everyone gets ${100 - b.loss_pct}% of their salary.`}
        </p>
        <div className="mt-4">
          <div className="flex justify-between text-xs text-ink-soft"><span>What we made covers {covered}% of costs</span><span>{naira(b.company_revenue_kobo)} of {naira(b.company_costs_kobo)}</span></div>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-white/70" role="progressbar" aria-label="Costs covered" aria-valuenow={covered} aria-valuemin={0} aria-valuemax={100}>
            <div className={`h-full rounded-full ${inProfit ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${covered}%` }} />
          </div>
        </div>
        {!b.closed && !inProfit && b.clothes_needed != null && (
          <p className="mt-4 rounded-lg bg-white/80 p-3 text-sm text-ink"><strong className="text-lg tabular-nums">{b.clothes_needed.toLocaleString("en-NG")} more clothes</strong> paid for would bring us to break even
            {b.net_item_kobo ? <span className="text-ink-soft"> (about {naira(b.net_item_kobo)} earned per item after agent commission, from real orders)</span> : null}. This number goes up when an expense is added.</p>
        )}
        {!b.closed && isCurrent && b.projected_profit_kobo != null && b.days_gone > 0 && (
          <p className="mt-2 text-sm text-ink-soft">At the pace so far we would close {b.projected_profit_kobo >= 0 ? `about ${naira(b.projected_profit_kobo)} in profit` : `about ${naira(-b.projected_profit_kobo)} short`}.</p>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Money in and costs">
        <Tile label="What the company made" value={naira(b.company_revenue_kobo)} sub={`Clients paid ${naira(b.revenue_kobo)}${b.commission_kobo ? `, less ${naira(b.commission_kobo)} agent commission (marketing and external agents)` : ""}. ${b.clothes.toLocaleString("en-NG")} clothes paid for.`} tone="good" />
        <Tile label="Rent saving" value={naira(b.rent_kobo)} sub={`${naira(b.rent_per_day_kobo)} recorded as an expense every day toward the shop rent${b.closed ? "" : `, ${b.rent_days?.length ?? 0} day${(b.rent_days?.length ?? 0) === 1 ? "" : "s"} so far`}.${b.admin && b.rent_full_kobo ? ` (${naira(b.rent_full_kobo)} for the full cycle; staff do not see this total.)` : ""}`} />
        <Tile label={`Salaries (${b.headcount} staff)`} value={naira(b.salary_full_kobo)} sub={`Counted in full from day one. At a loss: ${naira(b.salary_half_kobo)}.`} />
        <Tile label="Other expenses" value={naira(b.expenses_kobo)} sub={`${b.expenses.length} approved, each with its receipt`} />
        <Tile label="Result so far" value={signed(b.profit_kobo)} sub={fullPay ? "Full salary" : `${100 - b.loss_pct}% salary`} tone={inProfit ? "good" : "warn"} />
      </section>

      {b.me && (
        <section className="card p-5" aria-label="My salary this cycle">
          <h2 className="font-semibold">My salary this cycle</h2>
          {b.me.due_kobo != null ? (
            <p className="mt-1 text-sm text-ink-soft">{b.me.pct}% of {naira(b.me.full_kobo)} = <strong className="text-ink">{naira(b.me.due_kobo)}</strong>. Savings ({b.me.savings_pct}%): {naira(b.me.savings_kobo ?? 0)}. You receive <strong className="text-ink">{naira(b.me.take_home_kobo ?? 0)}</strong>{b.me.paid_at ? `, paid ${longDate(b.me.paid_at.slice(0, 10))}.` : ". You will be told when it is paid."}{b.me.savings_total_kobo != null ? ` Your savings total ${naira(b.me.savings_total_kobo)}, paid to you in full when you leave.` : ""}</p>
          ) : (
            <p className="mt-1 text-sm text-ink-soft">Full: <strong className="text-ink">{naira(b.me.full_kobo)}</strong> · at a loss: <strong className="text-ink">{naira(Math.round((b.me.full_kobo * (100 - b.loss_pct)) / 100))}</strong>. {b.me.savings_pct}% goes into your savings, which you receive in full when you leave.</p>
          )}
        </section>
      )}

      <section className="card overflow-hidden" aria-labelledby="exp-list">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
          <h2 id="exp-list" className="text-lg font-semibold">Expenses this cycle</h2>
          <span className="text-sm text-ink-soft">{naira(b.expenses_kobo + b.rent_kobo)}</span>
        </div>
        {(b.rent_days?.length ?? 0) > 0 && (
          <details className="border-b border-line p-4 text-sm">
            <summary className="flex cursor-pointer flex-wrap justify-between gap-2"><span className="font-medium">Rent saving · {b.rent_days!.length} day{b.rent_days!.length === 1 ? "" : "s"} · {naira(b.rent_per_day_kobo)} a day</span><span className="font-semibold tabular-nums">{naira(b.rent_kobo)}</span></summary>
            <ul className="mt-2 space-y-1 text-ink-soft">{b.rent_days!.map((d) => <li key={d.spent_on} className="flex justify-between"><span>{longDate(d.spent_on)}: set aside toward the shop rent</span><span className="tabular-nums">{naira(d.amount_kobo)}</span></li>)}</ul>
          </details>
        )}
        {b.expenses.length === 0 ? <p className="p-5 text-sm text-ink-soft">No expenses yet this cycle.</p> : (
          <ul className="divide-y divide-line">{(compact ? b.expenses.slice(0, 5) : b.expenses).map((e) => (
            <li key={e.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-medium">{e.label}</p><p className="text-ink-soft">{e.category ?? "Other"} · {longDate(e.spent_on)}{e.note ? ` · ${e.note}` : ""}</p></div>
                <p className="font-semibold tabular-nums">{naira(e.amount_kobo)}</p>
              </div>
              {e.auto ? <p className="text-xs text-ink-mute">Recorded automatically</p> : <ProofLinks proofs={proofs.get(e.id)} />}
            </li>))}</ul>
        )}
        {compact && b.expenses.length > 5 && <p className="border-t border-line p-4 text-sm"><Link href={base} className="font-semibold text-brand-dark underline">See all {b.expenses.length} expenses</Link></p>}
      </section>

      {!compact && (
        <section className="card overflow-x-auto p-4" aria-labelledby="past">
          <h2 id="past" className="font-semibold">Past cycles</h2>
          <table className="mt-3 w-full text-left text-sm">
            <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Cycle</th><th className="p-2">Company made</th><th className="p-2">Costs</th><th className="p-2">Result</th><th className="p-2">Salary</th></tr></thead>
            <tbody>
              {b.history.map((h) => (
                <tr key={h.cycle_start} className="border-b border-line">
                  <td className="p-2"><Link href={`${base}?cycle=${h.cycle_start}`} className="underline">{longDate(h.cycle_start)} – {longDate(h.cycle_end)}</Link></td>
                  <td className="p-2 tabular-nums">{naira(h.revenue_kobo)}</td><td className="p-2 tabular-nums">{naira(h.costs_kobo)}</td>
                  <td className={`p-2 font-medium tabular-nums ${h.result === "profit" ? "text-emerald-700" : "text-red-700"}`}>{signed(h.profit_kobo)}</td>
                  <td className="p-2">{h.salary_pct}%{h.salaries_paid_at ? " · paid" : ""}</td>
                </tr>
              ))}
              {b.history.length === 0 && <tr><td colSpan={5} className="p-4 text-ink-soft">The first cycle closes after {longDate(b.cycle_end)}.</td></tr>}
            </tbody>
          </table>
          {!isCurrent && <p className="mt-3 text-sm"><Link href={base} className="font-semibold text-brand-dark underline">Back to this cycle</Link></p>}
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "good" | "warn" }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone === "good" ? "text-emerald-700" : tone === "warn" ? "text-amber-800" : ""}`}>{value}</p>
      <p className="mt-1 text-xs text-ink-mute">{sub}</p>
    </div>
  );
}
