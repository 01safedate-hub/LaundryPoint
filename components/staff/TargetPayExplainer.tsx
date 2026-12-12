import { naira } from "@/lib/format";

/** Plain explanation of monthly target pay for delivery agents, with a worked example using their own numbers. */
export function TargetPayExplainer({ target, pct, missPct, dark = false }: { target: number; pct: number; missPct: number; dark?: boolean }) {
  const ex = 10_000_000; // ₦100,000 in kobo
  const soft = dark ? "text-slate-300" : "text-ink-soft";
  const box = dark ? "border-white/10 bg-white/5" : "border-line bg-canvas";
  return (
    <div className={`space-y-3 rounded-xl border p-4 text-sm ${box}`}>
      <p className="font-semibold">How your pay works now</p>
      <ol className={`list-decimal space-y-1.5 pl-5 ${soft}`}>
        <li><strong className={dark ? "text-white" : "text-ink"}>No basic salary any more.</strong> You are paid only on the clothes your clients bring.</li>
        <li><strong className={dark ? "text-white" : "text-ink"}>Your clients</strong> are the people you bring. They take their clothes to the hub, and <strong className={dark ? "text-white" : "text-ink"}>they must give Bliss your name</strong> so she records them as yours. Then they stay yours for 12 months, on every order.</li>
        <li><strong className={dark ? "text-white" : "text-ink"}>A cloth counts when the client pays.</strong> Big items (duvets, curtains, suits, agbada, two-piece sets) count as 2.</li>
        <li><strong className={dark ? "text-white" : "text-ink"}>Each pay month runs from the 10th to the 9th.</strong> On the 10th we add up what your clients paid that month.</li>
        <li><strong className={dark ? "text-white" : "text-ink"}>Hit your target ({target} clothes)</strong> and you get <strong className={dark ? "text-white" : "text-ink"}>{pct}%</strong> of what your clients paid. Miss it and you get <strong className={dark ? "text-white" : "text-ink"}>{missPct}%</strong>. Higher targets pay more: 35% at 200, 36.5% at 400, 38% at 600, 40% at 1,000+.</li>
      </ol>
      <p className={soft}><strong className={dark ? "text-white" : "text-ink"}>Example:</strong> your clients pay {naira(ex)} in the month. If you reached {target} clothes you get <strong className={dark ? "text-white" : "text-ink"}>{naira(Math.round((ex * pct) / 100))}</strong>. If you did not, you get {naira(Math.round((ex * missPct) / 100))}. The more clients you bring, and the more they pay, the more you earn: there is no limit.</p>
    </div>
  );
}
