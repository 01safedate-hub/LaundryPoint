import { requireRole } from "@/lib/roles";
import { AddSubscription, type PlanOption } from "@/components/staff/AddSubscription";
import { PendingSubscriptions } from "@/components/staff/PendingSubscriptions";
import type { PendingSub } from "@/app/staff/(app)/subscribe-actions";

export const metadata = { title: "Add to subscription" };
export const dynamic = "force-dynamic";

export default async function SubscribePage() {
  const { supabase, roles } = await requireRole(["cashier", "secretary", "admin", "super_admin"]);
  const canDesk = roles.some((r) => ["secretary", "admin", "super_admin"].includes(r));
  const [{ data: plans }, { data: points }, { data: pending }] = await Promise.all([
    supabase.from("plans")
      .select("slug,name,blurb,monthly_price_kobo,pieces_per_month,pickups_per_month,requires_student_id,monthly_discount_pct,three_month_discount_pct,six_month_discount_pct,yearly_discount_pct")
      .eq("active", true).gt("monthly_price_kobo", 0).order("sort_order"),
    supabase.from("money_points").select("id,name").eq("active", true).neq("kind", "online").order("name"),
    supabase.rpc("staff_pending_subscriptions"),
  ]);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Add a customer to a subscription</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Take the payment and add the plan, or add the customer as &quot;not paid yet&quot;: the plan then stays off until you record their payment below.
          If the customer already has a plan, a payment books their next term, starting when the current one ends.
        </p>
      </div>
      <AddSubscription
        plans={(plans ?? []).map((p) => ({ ...p, monthly_price_kobo: Number(p.monthly_price_kobo), pieces_per_month: Number(p.pieces_per_month ?? 0), pickups_per_month: Number(p.pickups_per_month ?? 0), requires_student_id: Boolean(p.requires_student_id) })) as PlanOption[]}
        points={(points ?? []).map((p) => ({ id: p.id, name: p.name }))}
        canDesk={canDesk}
      />
      <PendingSubscriptions rows={(Array.isArray(pending) ? pending : []) as unknown as PendingSub[]} points={(points ?? []).map((p) => ({ id: p.id, name: p.name }))} />
    </div>
  );
}
