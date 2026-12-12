import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import type { IaMe } from "@/lib/inhouse";
import { TargetPicker } from "@/components/staff/TargetPicker";
import { TargetPayExplainer } from "@/components/staff/TargetPayExplainer";

export const metadata = { title: "My monthly target" };
export const dynamic = "force-dynamic";

export default async function MyTargetPage() {
  const { supabase } = await requireRole(["delivery_agent"]);
  const { data, error } = await supabase.rpc("ia_me");
  if (error) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load your target. Please refresh.</p>;
  const me = data as unknown as IaMe | null;
  if (!me) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">My monthly target</h1>
        <p className="card p-5 text-sm text-ink-soft">You are not on monthly target pay yet. The manager will switch you over; you will get an email when it is ready.</p>
      </div>
    );
  }
  const p = me.period;
  const target = me.target_units ?? me.min_target;
  const pct = Math.min(100, Math.round((p.units / target) * 100));
  const hit = p.units >= target;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My monthly target</h1>
        <p className="mt-1 text-sm text-ink-soft">You are paid on what your clients pay each month, from the 10th to the 9th. Clothes count once the client has paid. Big items (duvets, curtains, suits, agbada, two-piece sets) count as 2.</p>
      </div>

      {!me.target_set && (
        <section className="card space-y-3 border-amber-300 bg-amber-50 p-5">
          <p className="font-semibold text-amber-950">Set your target first. Until you do, your target is {me.min_target} clothes.</p>
          <TargetPicker current={me.min_target} min={me.min_target} max={me.max_target} step={me.step} firstTime />
        </section>
      )}

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm text-ink-soft">{longDate(p.start)} to {longDate(p.end)}{p.started ? ` · ${p.days_left} day${p.days_left === 1 ? "" : "s"} left` : " · starts soon"}</p>
            <p className="text-3xl font-bold">{p.units} <span className="text-lg font-medium text-ink-soft">of {target} clothes</span></p>
          </div>
          <p className={`rounded-full px-3 py-1 text-sm font-semibold ${hit ? "bg-emerald-100 text-emerald-800" : "bg-canvas text-ink-soft"}`}>{hit ? "Target reached" : `${Math.max(0, target - p.units)} to go`}</p>
        </div>
        <div className="h-3 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className={`h-full ${hit ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${pct}%` }} /></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-line p-3"><p className="text-xs text-ink-soft">Your clients paid</p><p className="text-xl font-bold">{naira(p.revenue_kobo)}</p><p className="text-xs text-ink-mute">{p.orders} order{p.orders === 1 ? "" : "s"}</p></div>
          <div className={`rounded-lg border p-3 ${hit ? "border-emerald-300" : "border-line"}`}><p className="text-xs text-ink-soft">If you hit the target ({me.pct}%)</p><p className="text-xl font-bold">{naira(p.pay_if_hit_kobo)}</p></div>
          <div className={`rounded-lg border p-3 ${!hit ? "border-amber-300" : "border-line"}`}><p className="text-xs text-ink-soft">If you miss it ({me.miss_pct}%)</p><p className="text-xl font-bold">{naira(p.pay_if_missed_kobo)}</p></div>
        </div>
        <p className="text-xs text-ink-mute">Pay is worked out on the 10th and sent to the bank account in My details.</p>
      </section>

      <TargetPayExplainer target={target} pct={Number(me.pct)} missPct={Number(me.miss_pct)} />

      <section className="card overflow-hidden">
        <h2 className="border-b border-line p-4 text-lg font-semibold">Clients who have not paid yet ({me.unpaid.length})</h2>
        {me.unpaid.length === 0 ? <p className="p-5 text-sm text-ink-soft">None. Every order from your clients is paid.</p> : (
          <ul className="divide-y divide-line">{me.unpaid.map((u) => (
            <li key={u.order_no} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
              <span><strong>{u.client ?? "Client"}</strong> · order #{u.order_no} · <span className="capitalize">{u.status.replaceAll("_", " ")}</span></span>
              <strong>{naira(u.due_kobo)} owed</strong>
            </li>))}</ul>
        )}
        <p className="border-t border-line p-4 text-xs text-ink-mute">These clothes do not count until the client pays. Call them. You have {me.clients} client{me.clients === 1 ? "" : "s"} linked to you.</p>
      </section>

      {me.target_set && (
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Change target</h2>
          <p className="text-sm text-ink-soft">Current target: <strong>{me.target_units}</strong>{me.next_target_units ? ` · next month: ${me.next_target_units}` : ""}{me.target_since ? ` · since ${longDate(me.target_since)}` : ""}</p>
          {me.can_change
            ? <TargetPicker current={me.next_target_units ?? me.target_units ?? me.min_target} min={me.min_target} max={me.max_target} step={me.step} firstTime={false} />
            : <p className="text-sm text-ink-soft">You can change your target 2 months after setting it, or after 1 month if you bring double your target.</p>}
        </section>
      )}

      <section className="card overflow-x-auto p-4">
        <h2 className="font-semibold">Past months</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Month</th><th className="p-2">Clothes</th><th className="p-2">Clients paid</th><th className="p-2">Rate</th><th className="p-2">Your pay</th><th className="p-2">Status</th></tr></thead>
          <tbody>
            {me.history.map((h) => (
              <tr key={h.period_start} className="border-b border-line">
                <td className="p-2">{longDate(h.period_start)} – {longDate(h.period_end)}</td>
                <td className="p-2">{h.units} / {h.target_units} {h.hit ? "✓" : ""}</td>
                <td className="p-2">{naira(h.revenue_kobo)}</td>
                <td className="p-2">{Number(h.pct)}%</td>
                <td className="p-2 font-medium">{naira(h.pay_kobo)}</td>
                <td className="p-2">{h.status === "due" ? "Being paid" : h.status === "paid" ? `Paid${h.reference ? ` · ${h.reference}` : ""}` : h.status === "none" ? "Nothing earned" : "Cancelled"}</td>
              </tr>
            ))}
            {me.history.length === 0 && <tr><td colSpan={6} className="p-4 text-ink-soft">Your first month closes on the 10th.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
