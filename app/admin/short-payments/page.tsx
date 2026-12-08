import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { ShortPaymentReview } from "@/components/admin/ShortPaymentReview";

export const metadata = { title: "Short payments" };
export const dynamic = "force-dynamic";

const REASON: Record<string, string> = {
  refused_price: "Refused the price", damaged_or_stained: "Damage or stain complaint", missing_item: "Said an item is missing",
  late: "Clothes were late", agreed_discount: "Manager agreed a discount", other: "Other",
};
type Row = {
  id: number; order_id: string; order_no: number; client: string | null; phone: string | null; due_kobo: number; paid_kobo: number; shortfall_kobo: number;
  reason: string; note: string; flagged_by: string | null; flagged_at: string; reviewed_at: string | null; reviewed_by: string | null; review_note: string | null;
};

export default async function ShortPaymentsPage() {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const { data } = await supabase.rpc("admin_short_payments");
  const rows = (Array.isArray(data) ? data : []) as unknown as Row[];
  const open = rows.filter((r) => !r.reviewed_at);
  const total = rows.reduce((s, r) => s + Number(r.shortfall_kobo), 0);
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = rows.filter((r) => r.flagged_at.slice(0, 7) === month).reduce((s, r) => s + Number(r.shortfall_kobo), 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Short payments</h1>
        <p className="mt-1 text-sm text-ink-soft">Orders where the client refused to pay in full. The desk recorded what they actually paid and why; the difference is listed here.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Waiting for review</p><p className="text-2xl font-bold">{open.length}</p></div>
        <div className="card p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Lost this month</p><p className="text-2xl font-bold">{naira(thisMonth)}</p></div>
        <div className="card p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Lost in total</p><p className="text-2xl font-bold">{naira(total)}</p></div>
      </div>
      <section className="card overflow-hidden">
        {rows.length === 0 ? <p className="p-5 text-sm text-ink-soft">No short payments yet.</p> : (
          <ul className="divide-y divide-line">{rows.map((r) => (
            <li key={r.id} className={`space-y-2 p-4 text-sm ${r.reviewed_at ? "" : "bg-amber-50/60"}`}>
              <div className="flex flex-wrap justify-between gap-2">
                <span><Link href={`/staff/walkin/${r.order_id}`} className="font-semibold text-brand-dark underline">Order #{r.order_no}</Link> · {r.client ?? "Client"}{r.phone ? ` · ${r.phone}` : ""}
                  <span className="block text-ink-soft">Owed {naira(Number(r.due_kobo))}, paid {naira(Number(r.paid_kobo))} · {REASON[r.reason] ?? r.reason}</span></span>
                <strong className="text-lg text-red-700">−{naira(Number(r.shortfall_kobo))}</strong>
              </div>
              <p>“{r.note}”</p>
              <p className="text-xs text-ink-mute">Recorded by {r.flagged_by ?? "staff"} on {longDate(r.flagged_at)}{r.reviewed_at ? ` · reviewed by ${r.reviewed_by ?? "admin"} on ${longDate(r.reviewed_at)}${r.review_note ? `: ${r.review_note}` : ""}` : ""}</p>
              {!r.reviewed_at && <ShortPaymentReview id={r.id} />}
            </li>))}</ul>
        )}
      </section>
    </div>
  );
}
