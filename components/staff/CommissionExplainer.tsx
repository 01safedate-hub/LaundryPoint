import { naira } from "@/lib/format";
import { DEFAULT_SCALE, iaPct, scaleRows, type IaScale } from "@/lib/inhouse";

/** Plain explanation of marketing agent commission, with the full rate table and a worked example. */
export function CommissionExplainer({ scale = DEFAULT_SCALE, dark = false }: { scale?: IaScale; dark?: boolean }) {
  const ex = 10_000_000; // ₦100,000 in kobo
  const soft = dark ? "text-slate-300" : "text-ink-soft";
  const strong = dark ? "text-white" : "text-ink";
  const box = dark ? "border-white/10 bg-white/5" : "border-line bg-canvas";
  const low = iaPct(scale.from_units - 1, scale); const mid = iaPct(scale.from_units, scale); const top = scale.max_pct;
  return (
    <div className={`space-y-3 rounded-xl border p-4 text-sm ${box}`}>
      <p className={`font-semibold ${strong}`}>How your commission works</p>
      <ol className={`list-decimal space-y-1.5 pl-5 ${soft}`}>
        <li><strong className={strong}>Commission only.</strong> As a marketing agent you have no salary. You earn a share of what your clients pay. If you also have another job here (for example washer), that job&apos;s salary is separate.</li>
        <li><strong className={strong}>Your clients</strong> are the people you bring. They take their clothes to the hub and <strong className={strong}>give the secretary your name</strong>, so they are recorded as yours. They stay yours for 12 months, on every order. You pick up and deliver for them too.</li>
        <li><strong className={strong}>Clothes count when the client has paid</strong>, in the cycle the order is paid off. Big items (duvets, curtains, suits, agbada, two-piece sets) count as 2.</li>
        <li><strong className={strong}>We use what the client actually paid.</strong> If a client pays less than the bill, your commission is on what they paid. If a payment is corrected later, the difference shows on your next cycle with a note.</li>
        <li><strong className={strong}>Each cycle runs from the 10th to the 9th.</strong> On the 10th your commission is worked out and you get an email.</li>
        <li><strong className={strong}>The more clothes, the higher your rate</strong>, on everything your clients paid in the cycle. No target to choose.</li>
      </ol>
      <div className="overflow-hidden rounded-lg border border-current/10">
        <table className="w-full text-left text-sm">
          <thead><tr className={dark ? "bg-white/10" : "bg-white"}><th className="px-3 py-1.5 font-semibold">Clothes paid for in the cycle</th><th className="px-3 py-1.5 text-right font-semibold">Your rate</th></tr></thead>
          <tbody>{scaleRows(scale).map((r) => <tr key={r.label} className="border-t border-current/10"><td className={`px-3 py-1 ${soft}`}>{r.label}</td><td className="px-3 py-1 text-right font-semibold tabular-nums">{r.pct}%</td></tr>)}</tbody>
        </table>
      </div>
      <p className={soft}><strong className={strong}>Example:</strong> your clients pay {naira(ex)} in a cycle. With fewer than {scale.from_units} clothes you get {low}%: <strong className={strong}>{naira(Math.round((ex * low) / 100))}</strong>. With {scale.from_units} clothes you get {mid}%: <strong className={strong}>{naira(Math.round((ex * mid) / 100))}</strong>. At the top rate ({top}%) you get <strong className={strong}>{naira(Math.round((ex * top) / 100))}</strong>.</p>
    </div>
  );
}
