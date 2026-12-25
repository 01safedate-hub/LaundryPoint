import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { STATUS_LABEL } from "@/lib/orders";
import { Itemiser } from "@/components/ops/AgentTools";
import { DeliveryPanel, WalkinActions, WalkinInstant, WalkinPay, WalkinShortPay } from "@/components/ops/WalkinTools";
import { PhoneActions } from "@/components/ops/PhoneActions";
import { AssignForm } from "@/components/ops/DeskTools";
import { StainCharges } from "@/components/ops/StainCharges";
import { PrintButton } from "@/components/orders/PrintButton";
import { AutoRefresh } from "@/components/orders/AutoRefresh";
import { lineKey } from "@/lib/services";
import { prepaidReturnCovers } from "@/lib/online-orders";
import { AddEmail, DeskPayLater, PayLaterPanel } from "@/components/ops/QuickOrder";
import { ClientAgentPanel } from "@/components/staff/BroughtBy";
import { payLaterFor } from "@/lib/pay-later";

export const metadata = { title: "Walk-in order" };
export const dynamic = "force-dynamic";

export default async function WalkinOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, roles } = await requireRole(["secretary", "admin", "super_admin"]);
  const { data: o } = await supabase.from("orders").select("*").eq("id", id).in("source", ["walk_in", "one_time", "subscription"]).maybeSingle();
  if (!o) notFound();
  // Plan orders only appear here when the customer dropped them at the hub.
  if (o.source === "subscription" && (o.pickup_lat != null || !o.subscription_pickup_id)) notFound();
  const onPlan = o.source === "subscription";
  const { data: sp } = onPlan
    ? await supabase.from("subscription_pickups").select("pieces_counted,overage_pieces,overage_kobo,excluded_pieces,excluded_kobo,packaging_kobo,subscriptions(plans(name,category_limits))").eq("id", o.subscription_pickup_id as string).maybeSingle()
    : { data: null };
  const spSub = sp ? (Array.isArray(sp.subscriptions) ? sp.subscriptions[0] : sp.subscriptions) : null;
  const spPlan = spSub ? (Array.isArray(spSub.plans) ? spSub.plans[0] : spSub.plans) : null;
  const extrasKobo = Number(sp?.overage_kobo ?? 0) + Number(sp?.excluded_kobo ?? 0) + Number(sp?.packaging_kobo ?? 0);
  const fulfillmentChoice = (o as typeof o & { fulfillment_choice?: "collect" | "deliver" | null; return_delivery_address?: string | null; return_delivery_lat?: number | null; return_delivery_lng?: number | null; return_delivery_distance_km?: number | null }).fulfillment_choice ?? null;
  const returnRow = o as typeof o & { return_delivery_address?: string | null; return_delivery_distance_km?: number | null; return_delivery_lat?: number | null; return_delivery_lng?: number | null };
  const returnDestination = returnRow.return_delivery_address ?? null;
  const { data: returnFeePayment } = await supabase.from("payments").select("id").eq("order_id", id).eq("purpose", "delivery_fare").eq("kind", "payment").eq("status", "success").limit(1).maybeSingle();
  const isOnline = o.source === "one_time";
  const prepaidKobo = Number((o as typeof o & { return_prepaid_kobo?: number | null }).return_prepaid_kobo ?? 0);
  const quick = o.quick_order === true;
  const owed = o.pay_later_at && o.status !== "cancelled" ? await payLaterFor(supabase, id) : null;
  const unpaid = !!owed;
  const returnCovered = isOnline && !unpaid && (Boolean(returnFeePayment) || prepaidReturnCovers({ ...o, fulfillment_choice: fulfillmentChoice ?? null, return_prepaid_kobo: prepaidKobo }) || (quick && Number(o.delivery_fare_kobo ?? 0) === 0 && Number(o.delivery_fare_waived_kobo ?? 0) > 0));
  const returnDeliveryReady = isOnline && o.status === "ready" && fulfillmentChoice === "deliver" && returnCovered;
  const [{ data: cust }, { data: lines }, { data: cats }, { data: items }, { data: pts }, { data: pay }, { data: related }, { data: icfg }, { data: stainRows }, { data: agentRows }] = await Promise.all([
    supabase.from("profiles").select("full_name,phone,is_walk_in").eq("id", o.customer_id).maybeSingle(),
    supabase.from("order_items").select("id,item_id,name,qty,unit_price_kobo,line_total_kobo,service").eq("order_id", id).is("removed_at", null),
    supabase.from("item_categories").select("id,name").eq("active", true).order("sort_order").order("name"),
    supabase.from("items").select("id,name,price_kobo,category_id,description").eq("active", true).order("sort_order").order("name"),
    supabase.from("money_points").select("id,name,kind").eq("active", true).neq("kind", "online").order("name"),
    supabase.from("payments").select("mode,amount_kobo,reference,paid_at,note").eq("order_id", id).eq("kind", "payment").eq("status", "success").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("orders").select("id,order_no,status,instant,parent_order_id").or(`parent_order_id.eq.${id},id.eq.${o.parent_order_id ?? id},parent_order_id.eq.${o.parent_order_id ?? id}`).neq("id", id),
    supabase.from("settings").select("value").eq("key", "instant").maybeSingle(),
    supabase.from("order_photos").select("note").eq("order_id", id).eq("kind", "stain"),
    (o.status === "out_for_delivery" || returnDeliveryReady) ? supabase.rpc("list_agents") : Promise.resolve({ data: [] }),
  ]);
  const icv = (icfg?.value ?? {}) as { enabled?: boolean; fee_per_item_kobo?: number; fee_per_item_iron_kobo?: number };
  const stainedNames = Array.from(new Set((stainRows ?? []).map((r) => (r.note ?? "").split(": ")[0]).filter(Boolean)));
  const agents = (Array.isArray(agentRows) ? agentRows : []) as unknown as { id: string; name: string; open_jobs: number; on_shift?: boolean }[];
  const iq = o.status === "counted" ? (await supabase.rpc("instant_quote", { _order: id })).data as unknown as { enabled: boolean; per_item_kobo: number; per_item_iron_kobo: number; items: number; dry_items: number; iron_items: number; fee_kobo: number; on: boolean; target_hours: number } | null : null;
  const { data: svcPrices } = await supabase.rpc("item_service_prices");
  const ironById = new Map((svcPrices ?? []).map((p) => [p.item_id, p.iron_only_kobo == null ? null : Number(p.iron_only_kobo)]));
  const initial: Record<string, number> = {};
  for (const l of lines ?? []) if (l.item_id) initial[lineKey(l.item_id, l.service)] = l.qty;
  const total = Math.max(0, o.items_total_kobo - o.discount_kobo + o.extras_kobo - Number(o.shortfall_kobo ?? 0)) + o.instant_fee_kobo;
  const extraRows = [["Packaging", o.items_total_kobo > 0 ? o.packaging_kobo : 0], ["Stain removal", o.stain_kobo]].filter((r) => Number(r[1]) > 0) as [string, number][];
  const moving = ["count_confirmed", "received", "in_house", "awaiting_delivery_fare", "out_for_delivery"].includes(o.status);
  const paidLabel = pay ? (pay.mode === "cash" ? "Cash" : pay.mode === "transfer" ? "Bank transfer" : "POS card") : "";
  return (
    <div className="space-y-5">
      {(moving || (o.source === "one_time" && o.status === "ready")) && <AutoRefresh seconds={20} />}
      <div className="flex items-center justify-between print:hidden"><Link href="/staff/walkin" className="text-sm font-medium text-ink-soft hover:text-ink">&larr; Walk-in orders</Link>{pay && <PrintButton />}</div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Order #{o.order_no} <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-sm font-medium text-ink-soft print:hidden">{STATUS_LABEL[o.status] ?? o.status}</span></h1>
        <p className="mt-1 text-sm text-ink-soft">{cust?.full_name} · <PhoneActions phone={cust?.phone} message={o.status === "ready" ? `Hello ${(cust?.full_name ?? "").split(" ")[0]}, your clothes (order #${o.order_no}) are ready at LaundryPoint. Please come to collect them, or tell us if you want them delivered.` : undefined} /> · {o.source === "one_time" ? "one-time pickup" : "walk-in at the hub"}</p>
        {(related ?? []).length > 0 && <p className="mt-1 text-sm">Linked orders: {(related ?? []).map((r) => <Link key={r.id} href={`/staff/walkin/${r.id}`} className="mr-2 font-medium text-brand-dark underline">#{r.order_no}{r.instant ? " (instant)" : ""}</Link>)}</p>}
        {onPlan && <p className="mt-1 text-sm font-medium text-brand-dark">Plan drop-off: {spPlan?.name ?? "monthly plan"}. Count everything; the plan decides what is covered.</p>}
        {quick && <p className="mt-1 text-sm font-medium text-brand-dark">Quick order taken in the field by an agent. We deliver it back to {returnDestination ?? o.pickup_address}.</p>}
        {Number(o.shortfall_kobo ?? 0) > 0 && <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-sm font-medium text-amber-900">Short payment: client did not pay {naira(Number(o.shortfall_kobo))}. Noted for the manager.</p>}
        {o.notes && <p className="mt-1 text-sm">Note: {o.notes}</p>}
      </div>

      {owed && <PayLaterPanel orderId={id} amountKobo={owed.row.amount_kobo} reason={owed.row.reason} claim={owed.row.claim} takenBy={owed.row.taken_by} since={owed.row.since} points={owed.points} defaultPoint={owed.defaultPoint} canConfirm={roles.some((r) => ["cashier", "secretary", "admin", "super_admin"].includes(r))} />}
      {cust?.is_walk_in && (quick || unpaid) && o.status !== "cancelled" && <AddEmail customerId={o.customer_id} orderId={id} />}
      <div className="print:hidden"><ClientAgentPanel customerId={o.customer_id} canChange={roles.includes("super_admin")} /></div>

      {o.status === "agent_arrived" && (
        <section className="space-y-3 print:hidden">
          <h2 className="text-lg font-semibold">1. Count the clothes with the customer</h2>
          <Itemiser desk orderId={id} cats={cats ?? []} items={(items ?? []).map((i) => ({ ...i, price_kobo: Number(i.price_kobo), iron_kobo: ironById.get(i.id) ?? null }))} initial={initial} instant={!onPlan && icv.enabled && (icv.fee_per_item_kobo ?? 0) > 0 ? { perItemKobo: icv.fee_per_item_kobo as number, perItemIronKobo: icv.fee_per_item_iron_kobo ?? (icv.fee_per_item_kobo as number) } : undefined} stainedNames={stainedNames} canAddItem={!onPlan} subscription={onPlan} categoryLimits={onPlan ? ((spPlan?.category_limits ?? {}) as Record<string, number>) : undefined} />
          <WalkinActions orderId={id} kind="cancel" />
        </section>
      )}

      {o.status === "counted" && onPlan && (
        <section className="card space-y-4 p-5 print:hidden">
          <h2 className="text-lg font-semibold">2. Extras to pay</h2>
          <p className="text-sm text-ink-soft">{sp?.pieces_counted ?? 0} pieces counted. {Number(sp?.overage_pieces ?? 0) > 0 ? `${sp?.overage_pieces} above the plan allowance or a category limit (${naira(Number(sp?.overage_kobo ?? 0))}). ` : ""}{Number(sp?.excluded_pieces ?? 0) > 0 ? `${sp?.excluded_pieces} not covered by the plan (${naira(Number(sp?.excluded_kobo ?? 0))}).` : ""}{Number(sp?.packaging_kobo ?? 0) > 0 ? ` Packaging ${naira(Number(sp?.packaging_kobo))}.` : ""}</p>
          <p className="text-2xl font-bold">Customer pays {naira(extrasKobo)}</p>
          <p className="text-xs text-ink-soft">They can also pay online from their account. Washing starts once the extras are paid.</p>
          <WalkinPay orderId={id} points={(pts ?? []).map((p) => ({ id: p.id, name: p.name }))} due={naira(extrasKobo)} />
          <div className="flex flex-wrap gap-4 border-t border-line pt-4"><WalkinActions orderId={id} kind="reopen" /><WalkinActions orderId={id} kind="cancel" /></div>
        </section>
      )}

      {o.status === "counted" && !onPlan && (
        <section className="card space-y-4 p-5 print:hidden">
          <h2 className="text-lg font-semibold">2. Take payment</h2>
          <ul className="divide-y divide-line text-sm">{(lines ?? []).map((l) => <li key={l.id} className="flex justify-between py-2"><span>{l.qty} × {l.name}</span><span>{naira(l.line_total_kobo ?? 0)}</span></li>)}{extraRows.map(([k, v]) => <li key={k} className="flex justify-between py-2"><span>{k}</span><span>{naira(v)}</span></li>)}</ul>
          {iq?.enabled && <WalkinInstant orderId={id} on={iq.on} perItemKobo={iq.per_item_kobo} perItemIronKobo={iq.per_item_iron_kobo} dryItems={iq.dry_items} ironItems={iq.iron_items} items={iq.items} feeKobo={iq.fee_kobo} targetHours={iq.target_hours} />}
          {o.instant_fee_kobo > 0 && <p className="text-sm text-ink-soft">Includes instant delivery {naira(o.instant_fee_kobo)}.</p>}
          <p className="text-2xl font-bold">Customer pays {naira(total)}</p>
          <WalkinPay orderId={id} points={(pts ?? []).map((p) => ({ id: p.id, name: p.name }))} due={naira(total)} />
          <WalkinShortPay orderId={id} points={(pts ?? []).map((p) => ({ id: p.id, name: p.name }))} dueKobo={total} />
          {o.source === "walk_in" && <DeskPayLater orderId={id} />}
          <div className="flex flex-wrap gap-4 border-t border-line pt-4"><WalkinActions orderId={id} kind="reopen" /><WalkinActions orderId={id} kind="cancel" /></div>
        </section>
      )}

      <StainCharges supabase={supabase} orderId={id} />

      {moving && <p className="card p-5 text-sm text-ink-soft print:hidden">{unpaid ? "Not paid yet (pay later)." : "Paid."} {o.status === "count_confirmed" ? "Waiting on the Receiving page. Check it in there and it joins the wash queue." : "It is in the wash queue. It will show as ready here when washing is done."}</p>}
      {o.source === "one_time" && o.status === "ready" && (
        <section className="card space-y-2 border-brand/30 p-5">
          <h2 className="text-lg font-semibold">Customer fulfillment choice</h2>
          {fulfillmentChoice === "collect" ? (
            <><p className="font-medium text-emerald-700">Collection requested by customer</p><p className="text-sm text-ink-soft">No delivery fee is due. Keep this order at the hub and confirm handover after the customer collects the clothes.</p></>
          ) : fulfillmentChoice === "deliver" ? (
            <><p className="font-medium text-brand-dark">Delivery requested by customer</p><p className="text-sm text-ink-soft">Use the saved delivery address and latest fare below. Do not hand over as a collection unless the customer changes their choice.</p><p className="text-sm">Return address: {returnDestination || "Not provided"}</p><p className="text-sm">Return distance: {(o as typeof o & { return_delivery_distance_km?: number | null }).return_delivery_distance_km ?? "—"} km · {prepaidKobo > 0 ? <>Return paid at booking: {naira(prepaidKobo)}{Number(o.delivery_fare_kobo ?? 0) > 0 ? <> · Extra for further address: {naira(o.delivery_fare_kobo ?? 0)} {returnFeePayment ? "(PAID)" : "(waiting for customer)"}</> : " · Nothing more to pay"}</> : <>Delivery fare: {naira(o.delivery_fare_kobo ?? 0)} · {returnFeePayment ? "PAID" : "PAYMENT PENDING"}</>}</p></>
          ) : (
            <p className="text-sm text-ink-soft">The customer has not saved a collection or delivery choice yet. Contact them before arranging fulfillment.</p>
          )}
        </section>
      )}

      {o.status === "ready" && (
        <section className="card space-y-4 p-5 print:hidden">
          <h2 className="text-lg font-semibold">Clothes are ready</h2>
          <p className="text-sm text-ink-soft">Tell the customer by call or WhatsApp (tap their number above). When they come, give them the clothes and confirm below. If they want delivery, arrange it first.</p>
          {unpaid ? <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">Do not hand over or deliver these clothes until the bill above is paid.</p> : fulfillmentChoice !== "deliver" && <WalkinActions orderId={id} kind="handover" />}
          {!onPlan && <div className="border-t border-line pt-4">{quick && cust?.is_walk_in ? (
            <p className="text-sm text-ink-soft">Add the customer&apos;s email above before delivery. They confirm delivery with a code on their own phone.</p>
          ) : returnDeliveryReady ? (
            <div className="space-y-3">
              <p className="font-medium text-emerald-700">{returnFeePayment ? "Delivery fee paid." : "Return paid at booking."} Assign a delivery agent.</p>
              <p className="text-sm text-ink-soft">Deliver to: {returnDestination || "Customer delivery address not found"}</p>
              <AssignForm orderId={id} agents={agents} current={o.delivery_agent_id} kind="delivery" />
            </div>
          ) : fulfillmentChoice === "deliver" ? (
            <p className="text-sm text-ink-soft">{unpaid ? "Delivery is selected. A rider can be assigned once the bill above is paid." : "Delivery is selected. Waiting for the customer to pay the delivery fee before an agent can be assigned."}</p>
          ) : isOnline ? (
            <p className="text-sm text-ink-soft">Online order: the customer chooses delivery or collection on their order page or on WhatsApp. {prepaidKobo > 0 ? "Their return trip is already paid, so do not ask them for a delivery fee." : ""}</p>
          ) : (
            <DeliveryPanel orderId={id} customerId={o.customer_id} status="ready" address={o.pickup_address} fareKobo={o.delivery_fare_kobo ?? 0} hasAccount={!cust?.is_walk_in} pickupLat={o.pickup_lat} pickupLng={o.pickup_lng} points={(pts ?? []).map((p) => ({ id: p.id, name: p.name }))} />
          )}</div>}
        </section>
      )}
      {o.status === "awaiting_delivery_fare" && isOnline && (
        <section className="card space-y-2 p-5 print:hidden">
          <h2 className="text-lg font-semibold">Waiting for the extra delivery payment</h2>
          <p className="text-sm text-ink-soft">Customer destination: {returnDestination || "Not provided"}</p>
          <p className="text-sm">{prepaidKobo > 0 ? `Return paid at booking: ${naira(prepaidKobo)}. ` : ""}Still to pay online: <strong>{naira(o.delivery_fare_kobo ?? 0)}</strong></p>
          <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-950">This is an online order. The customer pays from their order page or WhatsApp; desk payments are only for walk-in orders. Do not collect cash.</p>
        </section>
      )}
      {o.status === "awaiting_delivery_fare" && !isOnline && (
        <section className="card space-y-3 p-5 print:hidden"><h2 className="text-lg font-semibold">Waiting for the delivery fee</h2><p className="text-sm text-ink-soft">Customer destination: {returnDestination || "Not provided"} · {naira(o.delivery_fare_kobo ?? 0)}</p><DeliveryPanel orderId={id} customerId={o.customer_id} status="awaiting_delivery_fare" address={returnDestination ?? o.pickup_address} fareKobo={o.delivery_fare_kobo ?? 0} hasAccount={!cust?.is_walk_in} pickupLat={returnRow.return_delivery_lat ?? o.pickup_lat} pickupLng={returnRow.return_delivery_lng ?? o.pickup_lng} points={(pts ?? []).map((p) => ({ id: p.id, name: p.name }))} /></section>
      )}
      {o.status === "out_for_delivery" && (
        <section className="card space-y-3 p-5 print:hidden">
          <h2 className="text-lg font-semibold">{isOnline && !returnFeePayment ? "Return paid at booking" : "Delivery fee paid"}: assign a rider</h2>
          <p className="text-sm text-ink-soft">Deliver to: {returnDestination ?? o.pickup_address}</p>
          <AssignForm orderId={id} agents={agents} current={o.delivery_agent_id} kind="delivery" />
        </section>
      )}
      {o.status === "delivered" && <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 print:hidden">The customer has their clothes.</p>}
      {o.status === "cancelled" && <p className="rounded-md border border-line bg-canvas p-3 text-sm text-ink-soft print:hidden">This order was cancelled.</p>}

      {pay && (
        <section className="card p-5">
          <h2 className="text-lg font-semibold">Receipt</h2>
          <p className="text-sm text-ink-soft">Order #{o.order_no} · {pay.paid_at ? new Date(pay.paid_at).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : ""}</p>
          <table className="mt-3 w-full text-sm">
            <tbody className="divide-y divide-line">{(lines ?? []).map((l) => <tr key={l.id}><td className="py-2">{l.qty} × {l.name}</td><td className="py-2 text-right">{naira(l.line_total_kobo ?? 0)}</td></tr>)}{extraRows.map(([k, v]) => <tr key={k}><td className="py-2">{k}</td><td className="py-2 text-right">{naira(v)}</td></tr>)}</tbody>
            <tfoot><tr className="font-semibold"><td className="pt-3">Paid ({paidLabel})</td><td className="pt-3 text-right">{naira(pay.amount_kobo)}</td></tr></tfoot>
          </table>
          <p className="mt-2 text-xs text-ink-mute">Reference {pay.reference}</p>
        </section>
      )}
    </div>
  );
}
