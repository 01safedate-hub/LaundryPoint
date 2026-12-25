import Link from "next/link";
import { PhoneActions } from "@/components/ops/PhoneActions";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { ArrivalCode, ClaimOwnClientReturn, FailedDeliveryForm, FailedPickupForm, Itemiser, ReopenButton } from "@/components/ops/AgentTools";
import { StainFlag } from "@/components/ops/StainFlag";
import { StainList } from "@/components/orders/StainList";
import { LocationSharer } from "@/components/ops/LocationSharer";
import { AutoRefresh } from "@/components/orders/AutoRefresh";
import { AgentPickupMap } from "@/components/ops/AgentPickupMap";
import { TimeLeft } from "@/components/ops/TimeLeft";
import { lineKey } from "@/lib/services";
import { AddEmail, QuickCancel, QuickPayPanel, type Bank } from "@/components/ops/QuickOrder";

export const metadata = { title: "Pickup job" };
export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireRole(["delivery_agent", "commission_agent"]);
  const { data: o } = await supabase.from("orders").select("*").eq("id", id).or(`pickup_agent_id.eq.${user.id},delivery_agent_id.eq.${user.id}`).maybeSingle();
  if (!o) notFound();
  const [{ data: cust }, { data: lines }, { data: cats }, { data: items }] = await Promise.all([
    supabase.from("profiles").select("full_name,phone,is_walk_in").eq("id", o.customer_id).maybeSingle(),
    supabase.from("order_items").select("id,item_id,name,qty,unit_price_kobo,line_total_kobo,service").eq("order_id", id).is("removed_at", null),
    supabase.from("item_categories").select("id,name,slug").eq("active", true).order("sort_order").order("name"),
    supabase.from("items").select("id,name,price_kobo,category_id").eq("active", true).order("sort_order").order("name"),
  ]);
  const { data: svcPrices } = await supabase.rpc("item_service_prices");
  const ironById = new Map((svcPrices ?? []).map((p) => [p.item_id, p.iron_only_kobo == null ? null : Number(p.iron_only_kobo)]));
  const initial: Record<string, number> = {};
  for (const l of lines ?? []) if (l.item_id) initial[lineKey(l.item_id, l.service)] = l.qty;
  const { data: custody } = await (supabase as any).from("agent_bag_custody").select("picked_up_at,hub_dropoff_due_at,hub_in_at,hub_out_at,delivered_at,late_alert_at,overnight_alert_at").eq("order_id", id).maybeSingle();
  const { data: subscriptionPickupRows } = o.source === "subscription" && o.subscription_pickup_id
    ? await (supabase as any).rpc("agent_subscription_pickup_summary", { p_order_id: id })
    : { data: null };
  const subscriptionPickup = Array.isArray(subscriptionPickupRows) ? subscriptionPickupRows[0] ?? null : subscriptionPickupRows;
  // The RPC validates the agent's assignment and returns only the plan rules
  // and usage required for this pickup. Agents do not need direct subscription access.
  const { data: planInfo } = o.source === "subscription"
    ? await (supabase as any).rpc("agent_subscription_plan_for_order", { p_order_id: id })
    : { data: null };
  const categoryLimits = (planInfo?.category_limits ?? {}) as Record<string, number>;
  const total = Math.max(0, o.items_total_kobo - o.discount_kobo + o.extras_kobo) + o.instant_fee_kobo;
  const quick = o.quick_order === true;
  const { data: bankRow } = quick && o.status === "counted" ? await supabase.rpc("pay_later_bank") : { data: null };
  const bank = (bankRow ?? null) as Bank | null;
  const noEmail = quick && cust?.is_walk_in === true && o.status !== "cancelled";
  const delivering = o.delivery_agent_id === user.id && ["out_for_delivery", "delivered", "failed_delivery"].includes(o.status);
  const canClaimReturn = o.pickup_agent_id === user.id && !o.delivery_agent_id && ["ready", "out_for_delivery"].includes(o.status) && (o.source === "subscription" || (o as any).fulfillment_choice === "deliver");
  if (delivering) {
    return (
      <div className="space-y-6">
        {o.status === "out_for_delivery" && <AutoRefresh seconds={5} />}
        <Link href="/staff/jobs" className="text-sm font-medium text-ink-soft hover:text-ink">&larr; Jobs</Link>
        <div><h1 className="text-2xl font-bold tracking-tight">Delivery · Order #{o.order_no}</h1>
          <p className="mt-1 text-sm text-ink-soft">{cust?.full_name} · <PhoneActions phone={cust?.phone} /></p>
          <p className="mt-1 text-sm text-ink-soft">{o.pickup_address} </p></div>
        <AgentPickupMap agentId={user.id} orderId={id} />
        <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{o.source === "subscription" ? "Delivery is included in the customer’s monthly plan. Do not collect a delivery fare or any cash." : quick ? "This quick order is fully paid. Do not collect any cash." : "The delivery fare is already paid online. Do not collect any cash."}</p>
        <section className="card p-5"><h2 className="text-lg font-semibold">In the bag</h2>
          <ul className="mt-2 divide-y divide-line text-sm">{(lines ?? []).map((l) => <li key={l.id} className="py-2">{l.qty} × {l.name}</li>)}</ul></section>
        {o.status === "out_for_delivery" && <section className="card space-y-4 p-5"><h2 className="text-lg font-semibold">When you reach the door</h2><LocationSharer orderId={id} /><ArrivalCode orderId={id} orderNo={o.order_no} step="delivery" label="I am at the door: show my code" /><FailedDeliveryForm orderId={id} /></section>}
        {o.status === "delivered" && <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950"><h2 className="text-xl font-bold">Delivered ✓</h2><p className="text-sm">The customer confirmed with the code. Well done.</p></section>}
        {o.status === "failed_delivery" && <section className="rounded-xl border border-red-300 bg-red-50 p-5 text-red-950"><h2 className="text-xl font-bold">Logged as not delivered</h2><p className="text-sm">Bring the bag back to the hub. The office will arrange another try.</p></section>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {["agent_assigned", "agent_arrived", "counted"].includes(o.status) && <AutoRefresh seconds={5} />}
      <Link href="/staff/jobs" className="text-sm font-medium text-ink-soft hover:text-ink">&larr; Jobs</Link>
      <div><h1 className="text-2xl font-bold tracking-tight">Order #{o.order_no}</h1>
        <p className="mt-1 text-sm text-ink-soft">{cust?.full_name} · <PhoneActions phone={cust?.phone} /></p>
        <p className="mt-1 text-sm text-ink-soft">{o.pickup_address} </p>
        {quick && <p className="mt-1 text-sm font-medium text-brand-dark">Quick order: you took these clothes in the field. We deliver them back to this address.</p>}
        {o.notes && <p className="mt-1 text-sm">Note: {o.notes}</p>}</div>
      {!quick && <AgentPickupMap agentId={user.id} orderId={id} />}
      {noEmail && <AddEmail customerId={o.customer_id} orderId={id} why="Ask for their email. They need it to track the order and to confirm delivery with a code. Delivery waits until it is added." />}
      <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{quick ? "Never take cash. The customer transfers to the LaundryPoint account shown after counting, and you check the success screen on their phone." : o.source === "subscription" ? "Record every garment by category. Follow the category caps and total-piece allowance shown below; excess pieces are billed online to the customer. Never collect cash." : "Do not take cash from the customer. They pay on their own phone, and you leave once you see it marked paid here."}</p>
      {canClaimReturn && <section className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold">Return delivery for your customer</h2>
        <p className="text-sm text-ink-soft">The clothes are ready. You may take this return job because this customer was onboarded by you.</p>
        <ClaimOwnClientReturn orderId={id} />
      </section>}

      {o.status === "agent_assigned" && <section className="card space-y-3 p-5"><h2 className="text-lg font-semibold">1. Confirm you are at the door</h2><LocationSharer orderId={id} /><ArrivalCode orderId={id} orderNo={o.order_no} /><FailedPickupForm orderId={id} /></section>}
      {o.status === "agent_arrived" && <section className="space-y-3"><h2 className="text-lg font-semibold">2. Count the clothes by category</h2><Itemiser orderId={id} cats={cats ?? []} items={(items ?? []).map((i) => ({ ...i, price_kobo: Number(i.price_kobo), iron_kobo: ironById.get(i.id) ?? null }))} initial={initial} subscription={o.source === "subscription"} categoryLimits={categoryLimits} categoryUsage={(planInfo?.category_pieces_used ?? {}) as Record<string, number>} piecesPerMonth={Number(planInfo?.pieces_per_month ?? 0)} periodPiecesUsed={Number(planInfo?.period_pieces_used ?? 0)} perPickupAllowance={Number(planInfo?.per_pickup_allowance ?? planInfo?.pieces_per_month ?? 0)} />{quick ? <QuickCancel orderId={id} /> : (lines ?? []).length === 0 && <FailedPickupForm orderId={id} />}</section>}
      {o.status === "counted" && quick && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">3. Get paid on the spot</h2>
          <ul className="card divide-y divide-line p-5 text-sm">{(lines ?? []).map((l) => <li key={l.id} className="flex justify-between py-2"><span>{l.qty} × {l.name}</span><span>{naira(l.line_total_kobo ?? 0)}</span></li>)}</ul>
          <QuickPayPanel orderId={id} orderNo={o.order_no} itemsKobo={total} fareKobo={o.delivery_fare_kobo ?? 0} fareWaivedKobo={o.delivery_fare_waived_kobo ?? 0} bank={bank} firstName={(cust?.full_name ?? "").split(" ")[0] || "there"} />
          <div className="flex flex-wrap gap-4"><ReopenButton orderId={id} /><QuickCancel orderId={id} /></div>
        </section>
      )}
      {o.status === "counted" && !quick && (
        <section className="card space-y-4 p-5">
          <h2 className="text-lg font-semibold">{o.source === "subscription" ? "3. Garment count submitted" : "3. Waiting for the customer to pay"}</h2>
          <ul className="divide-y divide-line text-sm">{(lines ?? []).map((l) => <li key={l.id} className="flex justify-between py-2"><span>{l.qty} × {l.name}</span><span>{naira(l.line_total_kobo ?? 0)}</span></li>)}</ul>
          {o.source === "subscription" ? <p className="text-sm text-ink-soft">Pieces counted: {subscriptionPickup?.pieces_counted ?? (lines ?? []).reduce((n, l) => n + l.qty, 0)} · Extra eligible pieces: {subscriptionPickup?.overage_pieces ?? 0} · Extra-piece charge: {naira(Number(subscriptionPickup?.overage_kobo ?? 0))} · Excluded-category full-price charge: {naira(Number(subscriptionPickup?.excluded_kobo ?? 0))} · Packaging: {naira(Number(subscriptionPickup?.packaging_kobo ?? 0))}</p> : <p className="text-lg font-bold">Bill: {naira(total)}{o.extras_kobo > 0 && <span className="block text-xs font-normal text-ink-soft">Includes {naira(o.extras_kobo)} packaging and extras.</span>}</p>}
          <p className="text-sm text-ink-soft">{o.source === "subscription" ? "The system applies the customer’s monthly allowance. Any excess is paid online by the customer; do not collect cash." : o.source === "online" && !o.count_accepted_at ? "The customer must check and accept this count on their phone first, then pay." : o.count_auto ? "This count is accepted automatically because you brought this client in. They can still pay now." : "The bill is on their phone."} This page updates automatically.</p>
          <ReopenButton orderId={id} />
        </section>
      )}
      {o.status === "count_confirmed" && (
        <section className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950">
          <h2 className="text-xl font-bold">{o.source === "subscription" ? "Garment count confirmed ✓" : quick ? (o.paid_confirmed_at ? "Paid ✓ Take the clothes to the hub" : o.payment_claim ? "Transfer recorded: the office is checking" : "Pay later: take the clothes to the hub") : `Paid ✓ ${naira(total)}`}</h2>
          <p className="text-sm">{quick
            ? o.paid_confirmed_at ? "The office confirmed the money arrived." : o.payment_claim ? "You will get a notification when the office confirms the money. If it does not arrive, call the customer." : "The customer has not paid yet. Remind them to transfer. The clothes stay at the hub until they pay."
            : o.source === "subscription"
            ? Number(subscriptionPickup?.overage_pieces ?? 0) > 0
              ? "The customer has paid the excess-piece bill online. No transport payment is due. Take the clothes to the hub and hand them to the secretary."
              : "These garments are within the monthly plan allowance. No payment is due for this pickup. Take the clothes to the hub and hand them to the secretary."
            : "The customer has paid on their phone. You can leave. Take the clothes to the hub and hand them to the secretary."}{quick ? " Take the bag to the hub and hand it to the secretary." : ""}</p>
          {custody?.picked_up_at && !custody?.hub_in_at && <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <p className="font-semibold">Hub drop-off deadline: within three hours of collection.</p>
            <TimeLeft targetAt={custody.hub_dropoff_due_at || new Date(new Date(custody.picked_up_at).getTime() + 3 * 60 * 60 * 1000).toISOString()} label={false} />
            {custody.late_alert_at && <p className="mt-1 font-semibold">The hub has been alerted that this bag is overdue.</p>}
          </div>}
        </section>
      )}
      {["agent_arrived", "counted", "count_confirmed"].includes(o.status) && (
        <section className="space-y-3"><StainList supabase={supabase} orderId={id} /><StainFlag orderId={id} lines={(lines ?? []).map((l) => ({ id: l.id, name: l.name }))} /></section>
      )}
    </div>
  );
}
