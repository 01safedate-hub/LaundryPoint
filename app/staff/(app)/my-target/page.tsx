import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import type { IaMe } from "@/lib/inhouse";
import { NewAgentSteps } from "@/components/staff/NewAgentSteps";
import { WithdrawButton } from "@/components/staff/WithdrawButton";
import { CommissionExplainer } from "@/components/staff/CommissionExplainer";

export const metadata = { title: "My commission" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { due: "Ready to withdraw", paid: "Paid", none: "Nothing earned", cancelled: "Cancelled" };
const PHASE: Record<string, { label: string; cls: string }> = {
  full: { label: "Full rate", cls: "bg-emerald-100 text-emerald-900" },
  half: { label: "Half rate", cls: "bg-amber-100 text-amber-900" },
  ended: { label: "Ended", cls: "bg-canvas text-ink-mute" },
  old: { label: "Old rate", cls: "bg-canvas text-ink-soft" },
};
function Phase({ p }: { p: string }) {
  const x = PHASE[p] ?? PHASE.ended;
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${x.cls}`}>{x.label}</span>;
}

export default async function MyCommissionPage() {
  const { supabase } = await requireRole(["delivery_agent"]);
  const [{ data, error }, { data: contact }] = await Promise.all([supabase.rpc("ia_me"), supabase.from("settings").select("value").eq("key", "contact").maybeSingle()]);
  const phone = (contact?.value as { phone?: string } | null)?.phone ?? null;
  if (error) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load your commission. Please refresh.</p>;
  const me = data as unknown as IaMe | null;
  if (!me) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">My commission</h1>
        <p className="card p-5 text-sm text-ink-soft">Your commission account is not active. Ask the super admin to check your marketing agent role.</p>
      </div>
    );
  }
  const p = me.period;
  const step = me.next_step;
  const toNext = step ? Math.min(100, Math.round((me.units / step.units) * 100)) : 100;
  const due = me.history.filter((h) => h.status === "due");
  const available = due.filter((h) => !h.requested_at).reduce((s, h) => s + Number(h.pay_kobo), 0);
  const requested = due.filter((h) => h.requested_at).reduce((s, h) => s + Number(h.pay_kobo), 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My commission</h1>
        <p className="mt-1 text-sm text-ink-soft">This cycle: {longDate(p.start)} to {longDate(p.end)}{p.started ? ` · ${p.days_left} day${p.days_left === 1 ? "" : "s"} left` : " · starts soon"}. Clothes count once your client has paid.</p>
      </div>

      <section className="card space-y-2 p-5" aria-label="Withdraw">
        <h2 className="text-lg font-semibold">Money to withdraw</h2>
        <p className="text-2xl font-bold tabular-nums">{naira(available)}</p>
        {requested > 0 && <p className="text-sm font-medium text-emerald-700">{naira(requested)} requested and waiting to be paid.</p>}
        {available > 0 ? <WithdrawButton amount={naira(available)} /> : <p className="text-sm text-ink-soft">A cycle&apos;s commission becomes available on the 10th, after the cycle ends.</p>}
      </section>

      <NewAgentSteps phone={phone} />

      {(me.recruits.length > 0 || me.referred_by) && (
        <section className="card space-y-2 p-5 text-sm" aria-label="Agent referrals">
          <h2 className="text-lg font-semibold">Agent referrals</h2>
          {me.referred_by && <p className="text-ink-soft">{me.referred_by} brought you, and gets 5% of your commission for 30 days from your first paid order{me.referral_out_kobo > 0 ? ` (${naira(me.referral_out_kobo)} this cycle, already taken off the figure below)` : ""}.</p>}
          {me.recruits.map((x, i) => (
            <p key={i}><strong>{x.name}</strong> · {x.starts && x.ends ? `${longDate(x.starts)} to ${longDate(x.ends)}` : "starts at their first paid order"} · you earn <strong>{naira(x.earned_kobo)}</strong></p>
          ))}
        </section>
      )}

      <section className="card space-y-4 p-5" aria-label="This cycle">
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Clothes paid for" value={me.units.toLocaleString("en-NG")} sub={`${me.orders} order${me.orders === 1 ? "" : "s"}`} />
          <Stat label="Your clients paid" value={naira(me.paid_kobo + me.subs_paid_kobo)} sub={me.subs_paid_kobo > 0 ? `incl. ${naira(me.subs_paid_kobo)} subscriptions` : me.adjust_kobo !== 0 ? `${me.adjust_kobo > 0 ? "+" : "−"}${naira(Math.abs(me.adjust_kobo))} corrections` : "this cycle"} />
          <Stat label="Your rate now" value={`${me.pct}%`} sub={step ? `${step.pct}% at ${step.units.toLocaleString("en-NG")} clothes · half for older clients` : "Top rate · half for older clients"} />
          <Stat label="Earned so far" value={naira(me.earned_kobo)} sub="if the cycle ended today" strong />
        </div>
        <div>
          <div className="flex justify-between text-sm"><span className="font-medium">{step ? `${step.needed.toLocaleString("en-NG")} more clothes to reach ${step.pct}%` : `You are on the top rate (${me.scale.max_pct}%)`}</span><span className="text-ink-mute">{toNext}%</span></div>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-label="Progress to the next rate" aria-valuenow={toNext} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-brand" style={{ width: `${toNext}%` }} /></div>
        </div>
        <div className="rounded-lg border border-line bg-canvas p-4 text-sm">
          <p className="font-semibold">Expected by {longDate(p.end)}: {naira(me.projection.earned_kobo)}</p>
          <p className="mt-1 text-ink-soft">At your pace so far ({me.units.toLocaleString("en-NG")} clothes in {p.days_gone} of {p.days} days) you would reach about {me.projection.units.toLocaleString("en-NG")} clothes, at {me.projection.pct}%. New clients pay you the full rate for {me.rules.full_months} months, so bring more to beat it.</p>
        </div>
        <p className="text-xs text-ink-mute">Commission is worked out on the 10th. Then tap Withdraw and it is paid to the bank account in My details.</p>
      </section>

      <section className="card overflow-hidden" aria-labelledby="clients">
        <h2 id="clients" className="border-b border-line p-4 text-lg font-semibold">My clients ({me.clients.length})</h2>
        {me.clients.length === 0 ? <p className="p-5 text-sm text-ink-soft">No clients linked to you yet. When a client brings clothes to the hub, they give the secretary your name.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line text-ink-soft"><th className="p-3">Client</th><th className="p-3">Rate</th><th className="p-3">Orders</th><th className="p-3">Paid this cycle</th><th className="p-3">You earn</th><th className="p-3">Still owing</th></tr></thead>
            <tbody>{me.clients.map((c, i) => (
              <tr key={i} className="border-b border-line last:border-0">
                <td className="p-3"><span className="font-medium">{c.name ?? "Client"}</span>{c.subscribed && <span className="ml-1 text-xs text-brand-dark">· subscriber</span>}<span className="block text-xs text-ink-mute">Yours since {longDate(c.since.slice(0, 10))}</span></td>
                <td className="p-3"><Phase p={c.phase} /><span className="block text-xs text-ink-mute">{c.phase === "full" ? `Full until ${longDate(c.full_until)}` : c.phase === "half" ? `Half until ${longDate(c.ends_on)}` : `Ended ${longDate(c.ends_on)}`}</span></td>
                <td className="p-3 tabular-nums">{c.orders}</td>
                <td className="p-3 tabular-nums">{naira(c.paid_kobo)}</td>
                <td className="p-3 font-semibold tabular-nums">{naira(c.earned_kobo)}</td>
                <td className={`p-3 tabular-nums ${c.owed_kobo > 0 ? "font-semibold text-red-700" : "text-ink-mute"}`}>{c.owed_kobo > 0 ? naira(c.owed_kobo) : "Nothing"}</td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card overflow-hidden" aria-labelledby="unpaid">
        <h2 id="unpaid" className="border-b border-line p-4 text-lg font-semibold">Orders not paid yet ({me.unpaid.length})</h2>
        {me.unpaid.length === 0 ? <p className="p-5 text-sm text-ink-soft">None. Every order from your clients is paid.</p> : (
          <ul className="divide-y divide-line">{me.unpaid.map((u) => (
            <li key={u.order_no} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
              <span><strong>{u.client ?? "Client"}</strong> · order #{u.order_no} · <span className="capitalize">{u.status.replaceAll("_", " ")}</span></span>
              <strong>{naira(u.due_kobo)} owed</strong>
            </li>))}</ul>
        )}
        <p className="border-t border-line p-4 text-xs text-ink-mute">These clothes do not count until the client pays. Call them.</p>
      </section>

      <section className="card overflow-hidden" aria-labelledby="counted">
        <h2 id="counted" className="border-b border-line p-4 text-lg font-semibold">Paid orders this cycle ({me.lines.length})</h2>
        {me.lines.length === 0 ? <p className="p-5 text-sm text-ink-soft">No paid orders yet this cycle.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line text-ink-soft"><th className="p-3">Order</th><th className="p-3">Client</th><th className="p-3">Paid on</th><th className="p-3">Clothes</th><th className="p-3">Amount paid</th><th className="p-3">Rate</th><th className="p-3">You earn</th></tr></thead>
            <tbody>{me.lines.map((l) => (
              <tr key={l.order_no} className="border-b border-line last:border-0"><td className="p-3">#{l.order_no}</td><td className="p-3">{l.client ?? "Client"}</td><td className="p-3">{longDate(l.paid_on)}</td><td className="p-3 tabular-nums">{l.units}</td><td className="p-3 tabular-nums">{naira(l.paid_kobo)}</td><td className="p-3 tabular-nums">{Number(l.rate_pct)}% <Phase p={l.phase} /></td><td className="p-3 font-semibold tabular-nums">{naira(l.earned_kobo)}</td></tr>))}</tbody>
          </table></div>
        )}
        <p className="border-t border-line p-4 text-xs text-ink-mute">The rate on each order goes up as your clothes total grows this cycle. Orders paid before {longDate(me.rules.rules_from)} keep the old {me.rules.legacy_pct}% rate.</p>
      </section>

      {me.subs.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="subs">
          <h2 id="subs" className="border-b border-line p-4 text-lg font-semibold">Subscription payments this cycle ({me.subs.length})</h2>
          <ul className="divide-y divide-line">{me.subs.map((s, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
              <span><strong>{s.client ?? "Client"}</strong> · {longDate(s.paid_on)} · paid {naira(s.amount_kobo)} · {Number(s.rate_pct)}%</span>
              <strong>{naira(s.earned_kobo)}</strong>
            </li>))}</ul>
          <p className="border-t border-line p-4 text-xs text-ink-mute">{me.rules.sub_first_pct}% in the first {me.rules.sub_first_months} months of a subscription, then {me.rules.sub_later_pct}%, until the client&apos;s month 12.</p>
        </section>
      )}

      {me.adjustments.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="corrections">
          <h2 id="corrections" className="border-b border-line p-4 text-lg font-semibold">Corrections to earlier payments</h2>
          <ul className="divide-y divide-line">{me.adjustments.map((a) => (
            <li key={a.order_no} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
              <span>Order #{a.order_no} · {a.client ?? "Client"} · counted in the cycle from {longDate(a.counted_in)}</span>
              <strong className={a.diff_kobo < 0 ? "text-red-700" : "text-emerald-700"}>{a.diff_kobo > 0 ? "+" : "−"}{naira(Math.abs(a.diff_kobo))} paid · {a.earned_kobo >= 0 ? "+" : "−"}{naira(Math.abs(a.earned_kobo))} at {Number(a.rate_pct)}%</strong>
            </li>))}</ul>
          <p className="border-t border-line p-4 text-xs text-ink-mute">A refund, extra payment or cancelled order changed what the client paid. The difference is added to (or taken from) this cycle at the rate that order was paid at.</p>
        </section>
      )}

      <CommissionExplainer scale={me.scale} rules={me.rules} />

      <section className="card overflow-x-auto p-4">
        <h2 className="font-semibold">Past cycles</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Cycle</th><th className="p-2">Clothes</th><th className="p-2">Clients paid</th><th className="p-2">Rate</th><th className="p-2">Commission</th><th className="p-2">Status</th></tr></thead>
          <tbody>
            {me.history.map((h) => (
              <tr key={h.period_start} className="border-b border-line">
                <td className="p-2">{longDate(h.period_start)} – {longDate(h.period_end)}</td>
                <td className="p-2 tabular-nums">{h.units}</td>
                <td className="p-2 tabular-nums">{naira(h.paid_kobo)}{h.adjust_kobo ? <span className="block text-xs text-ink-mute">{h.adjust_kobo > 0 ? "+" : "−"}{naira(Math.abs(h.adjust_kobo))} corrections</span> : null}</td>
                <td className="p-2">{Number(h.pct)}%</td>
                <td className="p-2 font-medium tabular-nums">{naira(h.pay_kobo)}</td>
                <td className="p-2">{h.status === "due" && h.requested_at ? "Requested" : STATUS[h.status] ?? h.status}{h.status === "paid" && h.reference ? ` · ${h.reference}` : ""}</td>
              </tr>
            ))}
            {me.history.length === 0 && <tr><td colSpan={6} className="p-4 text-ink-soft">Your first cycle closes on {longDate(p.end)}; commission is worked out the next day.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Stat({ label, value, sub, strong = false }: { label: string; value: string; sub: string; strong?: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${strong ? "border-brand/40 bg-brand-tint" : "border-line"}`}>
      <p className="text-xs text-ink-soft">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums">{value}</p>
      <p className="text-xs text-ink-mute">{sub}</p>
    </div>
  );
}
