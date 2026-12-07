import Link from "next/link";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";

type Kind = "released" | "pay_later" | "at_desk";
export type DebtSummary = {
  total_kobo: number; orders: number; claimed_kobo: number;
  by_kind: Record<Kind, { kobo: number; orders: number }>;
  top: { id: string; order_no: number; customer: string | null; phone: string | null; status: string; kind: Kind; amount_kobo: number; since: string; claimed: boolean }[];
};

const KINDS: { key: Kind; label: string; hint: string; tone: string }[] = [
  { key: "released", label: "Clothes already returned", hint: "Pay-later orders the customer has collected. Highest risk.", tone: "text-red-700" },
  { key: "pay_later", label: "Pay later, clothes still with us", hint: "We can hold the clothes until they pay.", tone: "text-amber-800" },
  { key: "at_desk", label: "Counted, not paid", hint: "Counted at the desk with no payment and no pay-later recorded.", tone: "text-ink" },
];
const KIND_SHORT: Record<Kind, string> = { released: "Returned", pay_later: "Pay later", at_desk: "Not paid" };

/** Money customers still owe us, split by how risky it is. Figures come from the same rule the Unpaid screen uses. */
export function DebtOwed({ data }: { data: DebtSummary | null }) {
  if (!data) return <p role="alert" className="text-sm text-red-700">Could not load the money owed. Please refresh.</p>;
  return (
    <section aria-label="Money owed by customers" className="card p-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Money customers still owe</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {data.orders} unpaid order{data.orders === 1 ? "" : "s"}.
            {data.claimed_kobo > 0 && <> {naira(data.claimed_kobo)} of it is waiting for a transfer to be confirmed.</>}
          </p>
        </div>
        <p className="text-3xl font-bold tracking-tight">{naira(data.total_kobo)}</p>
      </div>

      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        {KINDS.map((k) => (
          <div key={k.key} className="rounded-md border border-line p-3">
            <dt className="text-sm font-medium">{k.label}</dt>
            <dd className={`mt-1 text-xl font-bold ${data.by_kind[k.key].kobo > 0 ? k.tone : "text-ink-mute"}`}>{naira(data.by_kind[k.key].kobo)}</dd>
            <dd className="text-xs text-ink-mute">{data.by_kind[k.key].orders} order{data.by_kind[k.key].orders === 1 ? "" : "s"} · {k.hint}</dd>
          </div>
        ))}
      </dl>

      {data.top.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <h3 className="mb-2 text-sm font-semibold">Largest balances</h3>
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-left text-xs text-ink-mute">
              <th className="py-1 pr-3 font-medium">Order</th><th className="py-1 pr-3 font-medium">Customer</th>
              <th className="py-1 pr-3 font-medium">Type</th><th className="py-1 pr-3 font-medium">Since</th><th className="py-1 text-right font-medium">Owed</th>
            </tr></thead>
            <tbody>
              {data.top.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="py-1.5 pr-3"><Link href={`/staff/orders/${r.id}`} className="font-medium text-brand-dark hover:underline">#{r.order_no}</Link></td>
                  <td className="py-1.5 pr-3">{r.customer ?? "Unknown"}{r.phone && <span className="block text-xs text-ink-mute">{r.phone}</span>}</td>
                  <td className="py-1.5 pr-3">{KIND_SHORT[r.kind]}{r.claimed && <span className="block text-xs text-ink-mute">Transfer claimed</span>}</td>
                  <td className="py-1.5 pr-3">{longDate(r.since)}</td>
                  <td className="py-1.5 text-right font-semibold">{naira(r.amount_kobo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-sm"><Link href="/staff/unpaid" className="font-medium text-brand-dark hover:underline">Open the unpaid list to collect payments</Link></p>
    </section>
  );
}
