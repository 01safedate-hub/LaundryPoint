import { naira } from "@/lib/format";
import { DEFAULT_RULES, DEFAULT_SCALE, iaPct, scaleRows, type IaRules, type IaScale } from "@/lib/inhouse";

/** Plain explanation of marketing agent commission, with the full rate table and worked examples. */
export function CommissionExplainer({ scale = DEFAULT_SCALE, rules = DEFAULT_RULES, dark = false }: { scale?: IaScale; rules?: IaRules; dark?: boolean }) {
  const ex = 10_000_000; // ₦100,000 in kobo
  const soft = dark ? "text-slate-300" : "text-ink-soft";
  const strong = dark ? "text-white" : "text-ink";
  const box = dark ? "border-white/10 bg-white/5" : "border-line bg-canvas";
  const r150 = iaPct(150, scale);
  const halfPct = r150 * rules.half_factor;
  const sub = 1_000_000; // ₦10,000
  return (
    <div className={`space-y-3 rounded-xl border p-4 text-sm ${box}`}>
      <p className={`font-semibold ${strong}`}>How your commission works</p>
      <ol className={`list-decimal space-y-1.5 pl-5 ${soft}`}>
        <li><strong className={strong}>Commission only.</strong> As a marketing agent you have no salary. You earn a share of what your clients pay. If you also have another job here (for example washer), that job&apos;s salary is separate.</li>
        <li><strong className={strong}>Your clients</strong> are the people you bring. They take their clothes to the hub and <strong className={strong}>give the secretary your name</strong>, so they are recorded as yours. You pick up and deliver for them too.</li>
        <li><strong className={strong}>Clothes count when the client has paid</strong>, in the cycle the order is paid off. Big items (duvets, curtains, suits, agbada, two-piece sets) count as 2.</li>
        <li><strong className={strong}>Your rate depends on all the clothes your clients paid for in the cycle</strong> (table below).</li>
        <li><strong className={strong}>New clients pay you the most.</strong> For a client&apos;s first {rules.full_months} months you get your full rate. From month {rules.full_months + 1} to month 12 you get half your rate. After 12 months the client is no longer yours.</li>
        <li><strong className={strong}>Subscriptions:</strong> you get {rules.sub_first_pct}% of each subscription payment in the first {rules.sub_first_months} months of the subscription, then {rules.sub_later_pct}%, until the client&apos;s month 12. Subscriptions do not count toward your clothes.</li>
        <li><strong className={strong}>We use what the client actually paid.</strong> If a client pays less than the bill, your commission is on what they paid. If a payment is corrected later, the difference shows on your next cycle at the same rate, with a note.</li>
        <li><strong className={strong}>Each cycle runs from the 10th to the 9th.</strong> On the 10th your commission is worked out, you get an email, and you can tap Withdraw.</li>
        <li><strong className={strong}>Packaging and stain removal fees</strong> are company charges. You earn nothing on them.</li>
        <li><strong className={strong}>Bring another agent</strong> and get 5% of their commission for 30 days from their first paid order. The 5% comes out of the new agent&apos;s commission. Contact management about them, and tell them to visit us to be fully onboarded.</li>
      </ol>
      <div className="overflow-hidden rounded-lg border border-current/10">
        <table className="w-full text-left text-sm">
          <thead><tr className={dark ? "bg-white/10" : "bg-white"}><th className="px-3 py-1.5 font-semibold">Clothes paid for in the cycle</th><th className="px-3 py-1.5 text-right font-semibold">Full rate</th><th className="px-3 py-1.5 text-right font-semibold">Months {rules.full_months + 1}–12</th></tr></thead>
          <tbody>{scaleRows(scale).map((r) => <tr key={r.label} className="border-t border-current/10"><td className={`px-3 py-1 ${soft}`}>{r.label}</td><td className="px-3 py-1 text-right font-semibold tabular-nums">{r.pct}%</td><td className={`px-3 py-1 text-right tabular-nums ${soft}`}>{r.pct * rules.half_factor}%</td></tr>)}</tbody>
        </table>
      </div>
      <p className={soft}><strong className={strong}>Example:</strong> your clients paid for 150 clothes this cycle, so your rate is {r150}%. A new client paid {naira(ex)}: you get <strong className={strong}>{naira(Math.round((ex * r150) / 100))}</strong>. A client you have had for 5 months paid {naira(ex)}: you get {halfPct}%, <strong className={strong}>{naira(Math.round((ex * halfPct) / 100))}</strong>. A new subscriber pays {naira(sub)}: you get <strong className={strong}>{naira(Math.round((sub * rules.sub_first_pct) / 100))}</strong>.</p>
    </div>
  );
}
