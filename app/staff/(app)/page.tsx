import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import type { IaMe } from "@/lib/inhouse";

export const metadata = { title: "Staff home" };

type Pay = {
  has_salary: boolean; job_title?: string | null; full_kobo?: number; half_kobo?: number; savings_pct?: number;
  cycle_start?: string; cycle_end?: string; days_left?: number; profit_kobo?: number; projected_profit_kobo?: number | null; clothes_needed?: number | null;
  last?: { cycle_start: string; cycle_end: string; result: "profit" | "loss"; pct: number; due_kobo: number; savings_kobo: number; take_home_kobo: number; paid_at: string | null } | null;
};

export default async function StaffHome() {
  const { supabase, roles, name } = await requireRole(["super_admin", "admin", "secretary", "cashier", "delivery_agent", "commission_agent", "washer", "inspector", "cleaning_lead", "cleaner", "scheduler"]);
  const { data } = await supabase.rpc("my_pay_overview");
  const { data: iaRaw } = roles.includes("delivery_agent") ? await supabase.rpc("ia_me") : { data: null };
  const ia = iaRaw as unknown as IaMe | null;
  // Marketing agents earn commission only; their salary card shows only if they also hold a salaried role.
  const salaried = roles.some((r) => r !== "delivery_agent" && r !== "commission_agent");
  const pay = salaried ? (data as unknown as Pay | null) : null;
  const p = pay?.has_salary ? pay : null;
  const { data: auth } = await supabase.auth.getUser();
  const { data: profile } = auth.user ? await supabase.from("staff_profiles").select("station_zone_id").eq("user_id", auth.user.id).maybeSingle() : { data: null };
  const { data: station } = profile?.station_zone_id ? await supabase.from("zones").select("name").eq("id", profile.station_zone_id).maybeSingle() : { data: null };
  const canExpense = roles.includes("secretary") || roles.includes("super_admin");
  const first = name.split(" ")[0] || "there";


  const iaStep = ia?.next_step ?? null;
  const iaPct = ia ? (iaStep ? Math.min(100, Math.round((ia.units / iaStep.units) * 100)) : 100) : 0;

  return (
    <div className="space-y-8">
      {p && (
        <section aria-label="My salary" className="relative overflow-hidden rounded-2xl bg-slate-950 p-6 text-white shadow-xl sm:p-8">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative space-y-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-300">{p.job_title || "Team"}{station?.name ? ` · ${station.name}` : ""}</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Hello, {first}</h1>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-5">
                <p className="text-xs font-semibold uppercase tracking-widest text-emerald-300">If we close in profit</p>
                <p className="mt-2 text-3xl font-bold tabular-nums">{naira(p.full_kobo ?? 0)}</p>
                <p className="mt-1 text-xs text-slate-300">Your full salary for the cycle.</p>
              </div>
              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-5">
                <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">If we close at a loss</p>
                <p className="mt-2 text-3xl font-bold tabular-nums">{naira(p.half_kobo ?? 0)}</p>
                <p className="mt-1 text-xs text-slate-300">Half salary. {p.savings_pct}% of what you receive goes into your savings.</p>
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
              <p className="font-semibold">{(p.profit_kobo ?? 0) >= 0 ? `This cycle is in profit by ${naira(p.profit_kobo ?? 0)}.` : `This cycle needs ${naira(-(p.profit_kobo ?? 0))} more to break even.`}</p>
              <p className="mt-1 text-slate-300">{p.cycle_start && p.cycle_end ? `${longDate(p.cycle_start)} to ${longDate(p.cycle_end)} · ${p.days_left} day${p.days_left === 1 ? "" : "s"} left. ` : ""}{(p.profit_kobo ?? 0) < 0 && p.clothes_needed ? `About ${p.clothes_needed.toLocaleString("en-NG")} more clothes paid for gets us there.` : ""}</p>
            </div>
            {p.last && <p className="text-sm text-slate-300">Last cycle ({longDate(p.last.cycle_start)} to {longDate(p.last.cycle_end)}) closed {p.last.result === "profit" ? "in profit" : "at a loss"}: {p.last.pct}% salary, {naira(p.last.take_home_kobo)} to you{p.last.paid_at ? ", paid." : ", being paid."}</p>}
            <Link href="/staff/company" className="inline-block rounded-md bg-white px-4 py-2 text-sm font-semibold text-slate-950">Open company money</Link>
          </div>
        </section>
      )}

      {ia && (
        <section aria-label="My commission" className="relative overflow-hidden rounded-2xl bg-slate-950 p-6 text-white shadow-xl sm:p-8">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-orange-500/20 blur-3xl" />
          <div className="relative space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-300">Marketing agent · commission{station?.name ? ` · ${station.name}` : ""}</p>
            {!p && <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Hello, {first}</h1>}
            <p className="text-sm text-slate-300">{ia.period.started ? `${longDate(ia.period.start)} to ${longDate(ia.period.end)} · ${ia.period.days_left} day${ia.period.days_left === 1 ? "" : "s"} left` : `Starts ${longDate(ia.period.start)}`}</p>
            <p className="text-4xl font-bold tabular-nums">{ia.units.toLocaleString("en-NG")} <span className="text-lg font-medium text-slate-400">clothes paid for · {ia.pct}%</span></p>
            <div className="h-3 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Progress to the next rate" aria-valuenow={iaPct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-orange-400" style={{ width: `${iaPct}%` }} /></div>
            <p className="text-sm text-slate-300">{iaStep ? `${iaStep.needed.toLocaleString("en-NG")} more clothes to reach ${iaStep.pct}%.` : "You are on the top rate."}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/5 p-4"><p className="text-xs uppercase tracking-widest text-orange-300">Earned so far</p><p className="mt-1 text-2xl font-bold tabular-nums">{naira(ia.earned_kobo)}</p><p className="text-xs text-slate-400">{ia.pct}% of {naira(ia.paid_kobo)} your clients paid</p></div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-4"><p className="text-xs uppercase tracking-widest text-slate-300">Expected by {longDate(ia.period.end)}</p><p className="mt-1 text-2xl font-bold tabular-nums">{naira(ia.projection.earned_kobo)}</p><p className="text-xs text-slate-400">At your pace so far</p></div>
            </div>
            <Link href="/staff/my-target" className="inline-block rounded-md bg-white px-4 py-2 text-sm font-semibold text-slate-950">Open my commission</Link>
          </div>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {canExpense && <Link href="/staff/expenses" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Record an expense</h2><p className="mt-1 text-sm text-ink-soft">Fuel, supplies, repairs. Proof is required.</p></Link>}
        {roles.includes("commission_agent") && <Link href="/staff/commissions" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">My commissions</h2><p className="mt-1 text-sm text-ink-soft">Track earned commissions and payouts.</p></Link>}
        {roles.includes("delivery_agent") && <Link href="/staff/jobs" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Pickup jobs</h2><p className="mt-1 text-sm text-ink-soft">Your assigned pickups. Count, bill, and leave once paid.</p></Link>}
        {(roles.includes("delivery_agent") || roles.includes("commission_agent")) && <Link href="/staff/prices" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Prices and calculator</h2><p className="mt-1 text-sm text-ink-soft">Search any item and work out what a client will pay. Then send them to the hub to give the secretary your name.</p></Link>}
        {roles.some((r) => ["secretary", "admin", "super_admin"].includes(r)) && <Link href="/staff/dispatch" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Dispatch</h2><p className="mt-1 text-sm text-ink-soft">Send an agent to paid bookings.</p></Link>}
        {roles.some((r) => ["secretary", "admin", "super_admin"].includes(r)) && <Link href="/staff/receiving" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Receiving</h2><p className="mt-1 text-sm text-ink-soft">Check what the agent brought, then mark it received.</p></Link>}
        {salaried && <Link href="/staff/company" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Company money</h2><p className="mt-1 text-sm text-ink-soft">Money in, every cost with its receipt, profit or loss so far, and clothes needed to break even.</p></Link>}
        <Link href="/staff/suggestions" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Suggestion box</h2><p className="mt-1 text-sm text-ink-soft">Send an idea to the super admin, with or without your name.</p></Link>
        {roles.includes("washer") && <Link href="/staff/hub" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Wash queue</h2><p className="mt-1 text-sm text-ink-soft">View received orders, start washing, and mark completed orders ready.</p></Link>}
        {roles.some((r) => r !== "delivery_agent" && r !== "commission_agent" && r !== "washer") && <Link href="/staff/count" className="card p-5 hover:bg-canvas"><h2 className="font-semibold">Count money</h2><p className="mt-1 text-sm text-ink-soft">Enter what is in a drawer, POS or account at the end of the day.</p></Link>}
      </div>
    </div>
  );
}
