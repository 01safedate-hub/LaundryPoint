import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { STATUS_WORDS, type AgentMe } from "@/lib/agent";
import { BankForm, ReferralBox, TargetForm, WithdrawButton } from "@/components/agent/AgentTools";

export const metadata = { title: "My agent page" };

export default async function AgentHome({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams;
  const supabase = await createClient();
  const [{ data }, { data: hub }] = await Promise.all([supabase.rpc("xa_me"), supabase.from("settings").select("value").eq("key", "hub").maybeSingle()]);
  const me = data as unknown as AgentMe | null;
  if (!me) {
    return (
      <section className="card space-y-3 p-6">
        <h1 className="text-2xl font-bold tracking-tight">You are not an agent yet</h1>
        <p className="text-ink-soft">Sign up to earn every week by bringing us laundry clients.</p>
        <Link href="/agent-signup" className="btn-primary">Become an agent</Link>
      </section>
    );
  }
  const hubInfo = (hub?.value ?? {}) as { address?: string; maps_url?: string };
  const pct = Math.min(100, Math.round((me.week.units / me.target_units) * 100));
  const over = me.week.units >= me.target_units;

  if (me.status !== "approved") {
    return (
      <section className="card space-y-3 p-6" role="status">
        <h1 className="text-2xl font-bold tracking-tight">
          {me.status === "pending" ? "Your application is being reviewed" : me.status === "rejected" ? "Your application was not approved" : me.status === "suspended" ? "Your agent account is on hold" : "Your agent account has ended"}
        </h1>
        {welcome && me.status === "pending" && <p className="font-medium text-emerald-800">Thank you for applying!</p>}
        {me.status === "pending" && me.mode === "dropoff" && !me.hub_visited && (
          <p>You chose to drop clothes off yourself, so please <strong>visit our hub once</strong> so we can meet you{hubInfo.address ? `: ${hubInfo.address}` : ""}.{" "}
            {hubInfo.maps_url && <a href={hubInfo.maps_url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-dark underline">Open the map</a>}</p>
        )}
        {me.status === "pending" && me.mode === "pickup" && <p>We will call you to confirm where you are. You will get an email as soon as you are approved.</p>}
        {me.review_note && me.status !== "pending" && <p className="text-ink-soft">Reason: {me.review_note}</p>}
        <p className="text-sm text-ink-soft">Weekly target you chose: {me.target_units} clothes ({naira(me.target_pay_kobo)} at target).</p>
      </section>
    );
  }

  return (
    <>
      <section className="card space-y-4 p-6" aria-labelledby="wk">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h1 id="wk" className="text-2xl font-bold tracking-tight">This week</h1>
          <p className="text-sm text-ink-soft">{longDate(me.week.start)} to {longDate(me.week.end)} · {me.week.days_left} day{me.week.days_left === 1 ? "" : "s"} left</p>
        </div>
        <p className="text-4xl font-bold tracking-tight">{me.week.units} <span className="text-lg font-medium text-ink-soft">of {me.target_units} clothes</span></p>
        <div className="h-4 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to your weekly target">
          <div className={`h-full ${over ? "bg-emerald-600" : "bg-brand"}`} style={{ width: `${pct}%` }} />
        </div>
        {over ? (
          <p className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900"><strong>Wow, you are doing great!</strong> You have hit your target, so you earn {naira(me.target_pay_kobo)} this week. Clothes above your target are not paid: consider raising your target for next week to earn more.</p>
        ) : (
          <p className="text-sm">Hit {me.target_units} and earn <strong>{naira(me.target_pay_kobo)}</strong>. If the week ended now you would earn <strong>{naira(me.week.pay_if_missed_kobo)}</strong> ({me.rules.miss_pct}% of the {naira(me.week.revenue_kobo)} your clients paid).</p>
        )}
        <p className="text-xs text-ink-mute">Clothes count when the client has paid. Big items count as 2. {me.mode === "dropoff" ? "You drop off at the hub." : "We pick up from you."}</p>
        <TargetForm current={me.target_units} next={me.next_target_units} min={150} max={1500} step={50} />
        {me.next_target_units && <p className="text-sm text-ink-soft">From next Monday your target is {me.next_target_units} ({me.next_target_pay_kobo ? naira(me.next_target_pay_kobo) : ""} at target). If you miss it you earn only {me.rules.miss_pct}% of what your clients paid, so choose carefully.</p>}
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="unpaid">
        <h2 id="unpaid" className="text-lg font-semibold">Clients who have not paid yet</h2>
        {me.unpaid.length === 0 ? <p className="text-sm text-ink-soft">Nothing is waiting for payment.</p> : (
          <>
            <ul className="divide-y divide-line rounded-md border border-line">
              {me.unpaid.map((o) => (
                <li key={o.order_id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <span><strong>#{o.order_no}</strong> · {o.client ?? "Client"} · {STATUS_WORDS[o.status] ?? o.status} · {o.units} clothes</span>
                  <span className="font-semibold text-amber-800">Client has not paid yet: {naira(o.due_kobo)}</span>
                </li>
              ))}
            </ul>
            {me.pay_to?.account_number && <p className="text-sm">Pay by transfer to <strong>{me.pay_to.bank_name}, {me.pay_to.account_number}, {me.pay_to.account_name}</strong>. Use the order number as the narration. We release clothes once they are paid.</p>}
          </>
        )}
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="ref">
        <h2 id="ref" className="text-lg font-semibold">Invite other agents</h2>
        <p className="text-sm text-ink-soft">Share your link. When someone you invite hits their target twice you get {naira(me.rules.referral_bonus_kobo)}, and for their first {me.rules.referral_share_months} months you get {me.rules.referral_share_pct}% of their pay each week they hit target.</p>
        <ReferralBox code={me.code} />
        {me.referrals.length > 0 && (
          <ul className="divide-y divide-line rounded-md border border-line text-sm">
            {me.referrals.map((r, k) => <li key={k} className="flex flex-wrap justify-between gap-2 p-3"><span>{r.name ?? "Agent"} · {r.status}</span><span className="text-ink-soft">{r.hits} target{r.hits === 1 ? "" : "s"} hit{r.bonus_paid ? " · bonus earned" : ""}</span></li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
          <p className="text-sm">Referral wallet: <strong className="text-lg">{naira(me.balance_kobo)}</strong></p>
          <WithdrawButton balance={me.balance_kobo} min={me.min_withdrawal_kobo} />
        </div>
        {me.referred_by && me.referral_share_until && <p className="text-xs text-ink-mute">{me.referred_by} invited you. Until {longDate(me.referral_share_until)}, {me.rules.referral_share_pct}% of your pay in weeks you hit target goes to them. It shows in your pay history.</p>}
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="bank">
        <h2 id="bank" className="text-lg font-semibold">Where we pay you</h2>
        <BankForm bank={me.bank_name} number={me.bank_account_number} name={me.bank_account_name} />
      </section>
    </>
  );
}
