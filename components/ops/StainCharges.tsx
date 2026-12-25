import { naira } from "@/lib/format";
import { STAIN_LEVELS, stainPrices } from "@/lib/extras";
import { RemoveStain, StainForm } from "@/components/ops/StainForm";
import type { requireRole } from "@/lib/roles";

type Supabase = Awaited<ReturnType<typeof requireRole>>["supabase"];

/** Stain removal charges on an order, per clothing item. For the secretary and other money staff. */
export async function StainCharges({ supabase, orderId }: { supabase: Supabase; orderId: string }) {
  const [{ data: o }, { data: lines }, { data: charges }, { data: points }, { data: chemicals }, { data: extras }] = await Promise.all([
    supabase.from("orders").select("status,source,pay_later_at,paid_confirmed_at").eq("id", orderId).maybeSingle(),
    supabase.from("order_items").select("id,name,qty").eq("order_id", orderId).is("removed_at", null).order("created_at"),
    supabase.from("order_stain_charges").select("id,item_name,level,charged_kobo,standard_kobo,reason,payment_id").eq("order_id", orderId).is("removed_at", null).order("created_at"),
    supabase.from("money_points").select("id,name").eq("active", true).neq("kind", "online").order("name"),
    supabase.rpc("stain_chemicals"),
    supabase.from("settings").select("value").eq("key", "extras").maybeSingle(),
  ]);
  if (!o) return null;
  const prices = stainPrices(extras?.value);
  const open = !["cancelled", "delivered", "closed"].includes(o.status) && (lines ?? []).length > 0;
  if (!open && (charges ?? []).length === 0) return null;
  // Same rule as the database: an unsettled bill takes the charge; otherwise the money is recorded now.
  const payNow = o.source === "subscription" || !(["agent_arrived", "counted"].includes(o.status) || (!!o.pay_later_at && !o.paid_confirmed_at));
  return (
    <details className="card p-5 print:hidden" open={(charges ?? []).length > 0}>
      <summary className="cursor-pointer text-lg font-semibold">Stain removal{(charges ?? []).length > 0 ? ` (${(charges ?? []).length})` : ""}</summary>
      <div className="mt-3 space-y-4">
        {(charges ?? []).length > 0 && (
          <ul className="divide-y divide-line text-sm">{(charges ?? []).map((c) => (
            <li key={c.id} className="flex justify-between gap-3 py-2">
              <span>{c.item_name} · {STAIN_LEVELS.find((l) => l.id === c.level)?.label ?? c.level}{c.payment_id ? " · paid" : ""}{c.charged_kobo < c.standard_kobo && c.reason ? <span className="block text-xs text-ink-mute">Charged less: {c.reason}</span> : null}</span>
              <span className="text-right"><strong>{naira(c.charged_kobo)}</strong>{open && !c.payment_id && <span className="block"><RemoveStain orderId={orderId} id={c.id} /></span>}</span>
            </li>))}</ul>
        )}
        {open && <StainForm orderId={orderId} lines={lines ?? []} points={points ?? []} payNow={payNow} prices={prices} chemicals={chemicals ?? []} />}
      </div>
    </details>
  );
}
