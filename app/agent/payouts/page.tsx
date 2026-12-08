import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";

export const metadata = { title: "My pay" };
const KIND: Record<string, string> = {
  weekly_pay: "Weekly pay", referral_share_out: "Referral share to your inviter", referral_share_in: "Referral share received",
  referral_bonus: "Referral bonus", payout: "Sent to your bank", payout_cancelled: "Payout cancelled", adjustment: "Adjustment",
};

export default async function AgentPayouts() {
  const supabase = await createClient();
  const [{ data: weeks }, { data: payouts }, { data: ledger }] = await Promise.all([
    supabase.from("external_agent_weeks").select("week_start,target_units,units,revenue_kobo,hit,gross_kobo,referral_share_kobo,net_kobo").order("week_start", { ascending: false }).limit(26),
    supabase.from("external_agent_payouts").select("id,kind,week_start,amount_kobo,status,requested_at,paid_at,reference").order("requested_at", { ascending: false }).limit(50),
    supabase.from("external_agent_ledger").select("id,kind,amount_kobo,week_start,note,created_at").order("id", { ascending: false }).limit(100),
  ]);
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">My pay</h1>
      <section className="card overflow-x-auto" aria-labelledby="weeks">
        <h2 id="weeks" className="border-b border-line p-4 text-lg font-semibold">Rounds (one round = one week, Monday to Sunday)</h2>
        {(weeks ?? []).length === 0 ? <p className="p-5 text-sm text-ink-soft">Your first round is worked out on Monday, after it ends.</p> : (
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-ink-mute"><th className="p-3 font-medium">Round starting</th><th className="p-3 font-medium">Clothes</th><th className="p-3 font-medium">Result</th><th className="p-3 text-right font-medium">Earned</th><th className="p-3 text-right font-medium">Referral 1%</th><th className="p-3 text-right font-medium">Paid to you</th></tr></thead>
            <tbody>{(weeks ?? []).map((w) => (
              <tr key={w.week_start} className="border-t border-line">
                <td className="p-3">{longDate(w.week_start)}</td><td className="p-3">{w.units} of {w.target_units}</td>
                <td className="p-3">{w.hit ? <span className="text-emerald-700">Target hit</span> : <span>Missed (share of {naira(Number(w.revenue_kobo))})</span>}</td>
                <td className="p-3 text-right">{naira(Number(w.gross_kobo))}</td><td className="p-3 text-right">{Number(w.referral_share_kobo) > 0 ? `−${naira(Number(w.referral_share_kobo))}` : "–"}</td>
                <td className="p-3 text-right font-semibold">{naira(Number(w.net_kobo))}</td>
              </tr>))}</tbody>
          </table>
        )}
      </section>
      <section className="card overflow-hidden" aria-labelledby="pays">
        <h2 id="pays" className="border-b border-line p-4 text-lg font-semibold">Payments</h2>
        {(payouts ?? []).length === 0 ? <p className="p-5 text-sm text-ink-soft">No payments yet.</p> : (
          <ul className="divide-y divide-line">{(payouts ?? []).map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
              <span>{p.kind === "weekly" ? `Week of ${p.week_start ? longDate(p.week_start) : ""}` : "Withdrawal"}<span className="block text-xs text-ink-mute">{p.status === "paid" ? `Paid ${p.paid_at ? longDate(p.paid_at) : ""}${p.reference ? ` · ref ${p.reference}` : ""}` : p.status === "due" ? "Waiting to be paid" : "Cancelled"}</span></span>
              <strong>{naira(Number(p.amount_kobo))}</strong>
            </li>))}</ul>
        )}
      </section>
      <section className="card overflow-hidden" aria-labelledby="hist">
        <h2 id="hist" className="border-b border-line p-4 text-lg font-semibold">History</h2>
        {(ledger ?? []).length === 0 ? <p className="p-5 text-sm text-ink-soft">Nothing yet.</p> : (
          <ul className="divide-y divide-line">{(ledger ?? []).map((l) => (
            <li key={l.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span>{KIND[l.kind] ?? l.kind}<span className="block text-xs text-ink-mute">{l.note ?? ""} · {longDate(l.created_at)}</span></span>
              <span className={Number(l.amount_kobo) < 0 ? "text-ink-soft" : "font-semibold text-emerald-700"}>{Number(l.amount_kobo) < 0 ? "−" : "+"}{naira(Math.abs(Number(l.amount_kobo)))}</span>
            </li>))}</ul>
        )}
      </section>
    </>
  );
}
