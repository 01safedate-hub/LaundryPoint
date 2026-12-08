import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { STATUS_WORDS, type AgentMe, type PublicInfo } from "@/lib/agent";
import { BankForm, ReferralBox, TargetForm, UpgradeTarget, WithdrawButton } from "@/components/agent/AgentTools";
import { Info } from "@/components/agent/Info";

export const metadata = { title: "My partner page" };

function mondayOf(iso: string): string {
  const d = new Date(new Date(iso).toLocaleString("en-US", { timeZone: "Africa/Lagos" }));
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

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

  // Each week (Monday to Sunday) is a "round", numbered from the week the agent was approved.
  const roundNo = (d: string) => me.approved_at ? Math.max(1, Math.floor((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${mondayOf(me.approved_at)}T00:00:00Z`)) / 604_800_000) + 1) : 1;
  const [{ data: last }, { data: lastPay }, { data: tiersRaw }, { data: mediaRaw }] = await Promise.all([
    supabase.from("external_agent_weeks").select("week_start,target_units,units,revenue_kobo,hit,net_kobo").lt("week_start", me.week.start).order("week_start", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("external_agent_payouts").select("week_start,status,paid_at,amount_kobo").eq("kind", "weekly").order("requested_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.rpc("xa_public_info", { _code: null }),
    supabase.rpc("xa_media"),
  ]);
  const tiers = ((tiersRaw as unknown as PublicInfo | null)?.tiers ?? []).map((t) => ({ units: t.units, kobo: me.mode === "dropoff" ? t.dropoff_kobo : t.pickup_kobo }));
  const media = (mediaRaw ?? {}) as { photo_path?: string | null; poster_path?: string | null };
  const lastPaid = last && lastPay && lastPay.week_start === last.week_start ? lastPay : null;
  return (
    <>
      {!media.photo_path && (
        <Link href="/agent/poster" className="block rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 hover:bg-amber-100">
          <strong>Upload your photo →</strong> We use it to make your LaundryPoint poster, so people near you know to call you.
        </Link>
      )}
      {media.poster_path && <Link href="/agent/poster" className="block rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950 hover:bg-emerald-100"><strong>Your poster is ready →</strong> Download it, print it and put it up.</Link>}

      <section className="card space-y-4 p-6" aria-labelledby="wk">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-brand-dark">Round {roundNo(me.week.start)} · now running</p>
            <h1 id="wk" className="mt-1 text-2xl font-bold tracking-tight">{longDate(me.week.start)} – {longDate(me.week.end)}</h1>
          </div>
          <p className="rounded-full bg-canvas px-3 py-1 text-sm font-medium">{me.week.days_left === 0 ? "Last day today" : `${me.week.days_left + 1} days left`}</p>
        </div>
        <p className="text-sm text-ink-soft">A round is one week, Monday to Sunday. When it ends on Sunday night we work out your pay, show it here and send it to your bank. Then a new round starts on Monday.
          <Info label="a round">Each round starts fresh at 0 clothes. Clothes do not carry over to the next round, so try to have your clients pay within the same week.</Info></p>

        <div>
          <p className="text-4xl font-bold tracking-tight">{me.week.units} <span className="text-lg font-medium text-ink-soft">of {me.target_units} clothes</span>
            <Info label="clothes that count">A cloth counts once the client has <strong>paid</strong> for that order. Big items (duvets, curtains, heavy coats, suits, agbada, two-piece sets) count as 2.</Info></p>
          <div className="mt-2 h-4 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress to your target this round">
            <div className={`h-full ${over ? "bg-emerald-600" : "bg-brand"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-mute">{over ? "Target reached" : `${me.target_units - me.week.units} more to reach your target`}</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`rounded-lg border p-4 ${over ? "border-emerald-400 bg-emerald-50" : "border-line"}`}>
            <p className="text-xs text-ink-soft">If you reach {me.target_units}</p>
            <p className="text-2xl font-bold">{naira(me.target_pay_kobo)}</p>
          </div>
          <div className={`rounded-lg border p-4 ${!over ? "border-amber-300" : "border-line"}`}>
            <p className="text-xs text-ink-soft">If the round ended now <Info label="pay if you miss">If you do not reach your target, you earn {me.rules.miss_pct}% of what your clients paid this round. So far they have paid {naira(me.week.revenue_kobo)}.</Info></p>
            <p className="text-2xl font-bold">{over ? naira(me.target_pay_kobo) : naira(me.week.pay_if_missed_kobo)}</p>
          </div>
        </div>
        <p className="text-xs text-ink-mute">{me.mode === "dropoff" ? "You drop clothes off at the hub." : "We pick up from you."} {over ? "Clothes above your target are not paid extra: upgrade your target below to earn more next round." : ""}</p>
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="last">
        <h2 id="last" className="text-lg font-semibold">Last round result</h2>
        {!last ? <p className="text-sm text-ink-soft">Your first result shows here on Monday, after this round ends.</p> : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>Round {roundNo(last.week_start)} ({longDate(last.week_start)}): <strong>{last.units} of {last.target_units}</strong> · {last.hit ? <span className="font-semibold text-emerald-700">Target reached</span> : <span className="text-amber-800">Target missed</span>}</span>
            <span className="text-right"><strong className="text-xl">{naira(Number(last.net_kobo))}</strong>
              <span className="block text-xs text-ink-mute">{Number(last.net_kobo) === 0 ? "Nothing earned this round" : lastPaid?.status === "paid" ? `Paid to your bank${lastPaid.paid_at ? ` on ${longDate(lastPaid.paid_at)}` : ""}` : "Being paid to your bank"}</span></span>
          </div>
        )}
        <Link href="/agent/payouts" className="text-sm font-medium text-brand-dark underline-offset-2 hover:underline">See all rounds and payments</Link>
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="up">
        <h2 id="up" className="text-lg font-semibold">Upgrade your target <Info label="upgrading">A bigger target pays a bigger amount when you reach it. If you miss it you earn only {me.rules.miss_pct}% of what your clients paid, so pick a number you can reach. Changes start next round.</Info></h2>
        <UpgradeTarget tiers={tiers} current={me.target_units} next={me.next_target_units} mode={me.mode} missPct={Number(me.rules.miss_pct)} />
        <details className="text-sm"><summary className="cursor-pointer text-ink-soft">Choose another number</summary><div className="mt-2"><TargetForm current={me.target_units} next={me.next_target_units} min={150} max={1500} step={50} /></div></details>
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="unpaid">
        <h2 id="unpaid" className="text-lg font-semibold">Clients who have not paid yet <Info label="unpaid clients">These clothes are counted but the client still owes money, so they do not count for you yet. Call the client and ask them to pay by transfer, using the order number as the narration.</Info></h2>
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
          <p className="text-sm">Referral wallet: <strong className="text-lg">{naira(me.balance_kobo)}</strong><Info label="the referral wallet">Money you earn from inviting other partners collects here. Withdraw it to your bank once it reaches {naira(me.min_withdrawal_kobo)}. Your weekly pay does not go here: it is sent straight to your bank.</Info></p>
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
