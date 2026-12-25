import Link from "next/link";
import { CustomerSidebar } from "@/components/customer/CustomerSidebar";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/roles";
import { CUSTOMER_STEPS, STATUS_LABEL, type Timeline } from "@/lib/orders";
import { naira } from "@/lib/format";
import { NoCashNotice } from "@/components/orders/NoCashNotice";
import { PayButtons } from "@/components/orders/PayButtons";
import { FulfillmentChoice } from "@/components/orders/FulfillmentChoice";
import { ArrivalCodeForm } from "@/components/orders/ArrivalCodeForm";
import { CancelButton } from "@/components/orders/CancelButton";
import { AutoRefresh } from "@/components/orders/AutoRefresh";
import { RatingForm } from "@/components/orders/RatingForm";
import { SupportCard } from "@/components/orders/SupportCard";
import { VerifyPayment } from "@/components/orders/VerifyPayment";
import { IssueForm } from "@/components/orders/IssueForm";
import { InstantCard, type InstantQuote } from "@/components/orders/InstantCard";
import { TimeLeft } from "@/components/ops/TimeLeft";
import { PromoForm, RemovePromo } from "@/components/orders/PromoForm";
import { RescheduleControl } from "@/components/orders/RescheduleControl";
import { TrackMap } from "@/components/orders/TrackMap";
import { AcceptCount, ReportCount } from "@/components/orders/CountAccept";
import { StainList } from "@/components/orders/StainList";
import { OrderTimeline } from "@/components/orders/Timeline";

export const metadata = { title: "Your order" };
export const dynamic = "force-dynamic";

const LIVE = ["awaiting_dispatch", "agent_assigned", "agent_arrived", "counted", "count_confirmed", "received", "in_house", "ready", "out_for_delivery"];

export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ returning?: string }> }) {
  const { id } = await params;
  const { returning } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, user } = await requireUser(`/orders/${id}`);
  const { data: st } = await supabase.from("settings").select("key,value").in("key", ["contact", "whatsapp"]);
  const sv = Object.fromEntries((st ?? []).map((r) => [r.key, r.value as Record<string, string> | null]));
  const { data: o } = await supabase.from("orders").select("*").eq("id", id).eq("customer_id", user.id).maybeSingle();
  if (!o) notFound();
  if (o.source === "custom" && o.custom_id) redirect(`/my-customs/${o.custom_id}`);
  const { data: deliveryPayment } = await supabase.from("payments").select("id").eq("order_id", id).eq("purpose", "delivery_fare").eq("kind", "payment").eq("status", "success").limit(1).maybeSingle();
  const { data: arrivalCodeIssued } = o.status === "agent_assigned" ? await (supabase as any).rpc("my_order_arrival_code_issued", { _order: id }) : { data: false };
  const agentAtDoor = o.status === "agent_arrived" || (o.status === "agent_assigned" && arrivalCodeIssued === true);
  const agentId = ["out_for_delivery", "failed_delivery"].includes(o.status) ? o.delivery_agent_id : o.pickup_agent_id;
  // Pay later: the bill can be paid in the app at any stage until the clothes are released.
  const payLaterOpen = Boolean(o.pay_later_at) && !o.paid_confirmed_at && !["delivered", "closed", "cancelled", "counted"].includes(o.status);
  const [{ data: lines }, { data: tl }, { data: agent }, { data: bal }, { data: rating }, { data: issues }, { data: dem }, { data: iq }] = await Promise.all([
    supabase.from("order_items").select("id,name,category_name,qty,unit_price_kobo,line_total_kobo").eq("order_id", id).is("removed_at", null).order("created_at"),
    supabase.rpc("order_timeline", { _order: id }),
    agentId ? supabase.from("profiles").select("full_name,phone").eq("id", agentId).maybeSingle() : Promise.resolve({ data: null }),
    o.status === "count_confirmed" || payLaterOpen ? supabase.rpc("items_balance", { _order: id }) : Promise.resolve({ data: 0 }),
    supabase.from("order_ratings").select("stars").eq("order_id", id).maybeSingle(),
    supabase.from("order_issues").select("id,kind,status,resolution,compensation_kobo").eq("order_id", id).order("created_at"),
    o.status === "failed_delivery" ? supabase.rpc("demurrage_status", { _order: id }) : Promise.resolve({ data: null }),
    o.status === "counted" && o.source === "online" ? supabase.rpc("instant_quote", { _order: id }) : Promise.resolve({ data: null }),
  ]);
  const quote = iq as unknown as InstantQuote | null;
  const dm = dem as unknown as { has_case?: boolean; status?: string; grace_ends_at?: string; due_kobo?: number; fee_kobo?: number; basis?: string } | null;
  const topUp = Math.max(0, Number(bal ?? 0));
  const fareOwed = payLaterOpen && o.quick_order && Number(o.delivery_fare_kobo ?? 0) > 0 && !deliveryPayment ? Number(o.delivery_fare_kobo) : 0;
  const { data: subscriptionPickup } = o.source === "subscription" && o.subscription_pickup_id
    ? await (supabase as any).from("subscription_pickups").select("pieces_counted,overage_pieces,overage_kobo,excluded_kobo,packaging_kobo").eq("id", o.subscription_pickup_id).maybeSingle()
    : { data: null };
  const timeline = tl as unknown as Timeline | null;
  const due = Math.max(0, o.items_total_kobo - o.discount_kobo + o.extras_kobo) + o.instant_fee_kobo;
  const confirming = returning === "1" && ["awaiting_fare_payment", "awaiting_dispatch"].includes(o.status);
  const showNotice = ["awaiting_fare_payment", "awaiting_dispatch", "agent_assigned", "agent_arrived", "counted", "ready", "awaiting_delivery_fare", "out_for_delivery"].includes(o.status);

  const displayName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split("@")[0] || "Customer";

  return (
    <main id="main" className="min-h-screen w-full bg-canvas">
      <CustomerSidebar name={displayName} />
      <div className="container-page mx-auto max-w-3xl space-y-6 py-6 sm:py-8">
      {(LIVE.includes(o.status) || confirming) && <AutoRefresh seconds={5} />}
      <Link href="/orders" className="text-sm font-medium text-ink-soft hover:text-ink">&larr; My orders</Link>
      <div><h1 className="text-3xl font-bold tracking-tight">Order #{o.order_no}</h1><p className="mt-1 text-ink-soft">{agentAtDoor ? "Agent at your door — confirm the pickup code" : o.status === "awaiting_delivery_fare" ? (o.source === "one_time" && Number(o.return_prepaid_kobo ?? 0) > 0 ? "Clothes ready · extra for new address pending" : "Clothes ready · delivery payment pending") : STATUS_LABEL[o.status] ?? o.status}</p></div>
      {showNotice && <NoCashNotice subscription={o.source === "subscription"} />}

      <ol className="grid grid-cols-4 gap-2 text-center text-xs sm:grid-cols-8" aria-label="Progress">
        {CUSTOMER_STEPS.map((s) => {
          const lifecycleStatus = o.status === "awaiting_delivery_fare" ? "ready" : o.status;
          const on = s.label === "Agent at your door" && agentAtDoor ? true : s.reached.includes(lifecycleStatus);
          return <li key={s.label} className={`rounded-md border px-1 py-2 ${on ? "border-brand bg-brand-tint font-semibold text-brand-dark" : "border-line text-ink-mute"}`}>{s.label}</li>;
        })}
      </ol>

      {o.instant && o.instant_target_at && ["count_confirmed", "received", "in_house", "ready", "out_for_delivery", "failed_delivery"].includes(o.status) && (
        <section className="rounded-lg border border-brand bg-brand-tint p-4 text-sm" aria-label="Instant delivery">
          <p className="font-semibold">Instant delivery: we aim to be with you by {new Date(o.instant_target_at).toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit" })} <TimeLeft targetAt={o.instant_target_at} promiseAt={o.instant_promise_at} label={false} /></p>
          {o.instant_promise_at && new Date(o.instant_promise_at) > new Date(o.instant_target_at) && <p className="mt-1 text-ink-soft">Because this is a large load, it can take up to {Math.round((new Date(o.instant_promise_at).getTime() - new Date(o.instant_started_at ?? o.instant_target_at).getTime()) / 3600000)} hours. We will do our best to be faster.</p>}
        </section>
      )}

      {Number(o.pickup_fare_waived_kobo ?? 0) + Number(o.delivery_fare_waived_kobo ?? 0) > 0 && (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">Free transport on this order: you saved {naira(Number(o.pickup_fare_waived_kobo ?? 0) + Number(o.delivery_fare_waived_kobo ?? 0))}.</p>
      )}

      {o.status === "awaiting_fare_payment" && o.source === "one_time" && (
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">Pay transport to confirm your pickup</h2>
          <p className="text-sm text-ink-soft">Your one-time transport total is {naira(Number(o.pickup_fare_kobo ?? 0) + Number(o.delivery_fare_kobo ?? 0))}. Your booking remains unconfirmed until payment is verified. Laundry charges are counted and billed separately after collection.</p>
          <PayButtons orderId={id} purpose="pickup_fare" label={`Pay ${naira(Number(o.pickup_fare_kobo ?? 0) + Number(o.delivery_fare_kobo ?? 0))} transport`} />
          {returning === "1" && <VerifyPayment orderId={id} auto />}
          <CancelButton orderId={id} />
          <p className="text-xs text-ink-mute">Use a payment provider only once per attempt. Duplicate provider callbacks do not create duplicate payment credits.</p>
        </section>
      )}
      {o.status === "awaiting_fare_payment" && o.source !== "one_time" && (
        <section className="card space-y-3 p-5">
          <h2 className="text-lg font-semibold">This older pickup request needs attention</h2>
          <p className="text-sm text-ink-soft">This request predates the current booking flow. Use an active monthly plan for future pickups.</p>
          <div className="flex flex-wrap gap-3"><Link href="/subscriptions" className="btn-primary">View monthly plans</Link><CancelButton orderId={id} /></div>
        </section>
      )}
      {o.status === "awaiting_dispatch" && (o.source === "subscription" ? <section className="card space-y-3 p-5 text-sm text-ink-soft"><p>Your monthly plan covers pickup and delivery for included garments. Your request is waiting for an agent to be assigned.</p><CancelButton orderId={id} /></section> : <section className="card space-y-3 p-5 text-sm text-ink-soft"><p>Your transport is paid, for pickup and delivery. We are assigning an agent and will tell you the moment one is on the way.</p><RescheduleControl orderId={id} current={o.scheduled_for} /><CancelButton orderId={id} refund /></section>)}

      {o.status === "agent_assigned" && (
        <section className="card space-y-4 p-5">
          <h2 className="text-lg font-semibold">{agentAtDoor ? `Your agent${agent?.full_name ? `, ${agent.full_name},` : ""} has arrived` : `Your agent${agent?.full_name ? `, ${agent.full_name},` : ""} is on the way`}</h2>
          {agent?.phone && <p className="text-sm">Call: <a className="font-medium text-brand-dark underline" href={`tel:${agent.phone}`}>{agent.phone}</a></p>}
          <p className="text-sm text-ink-soft">{agentAtDoor ? "Your agent has generated the pickup code. Ask them to show it on their phone and enter it below to confirm their arrival." : "When the agent arrives, they will show you a 4 digit code on their phone. Enter it here so we know it is really them."}</p>
          <TrackMap orderId={id} agentName={agent?.full_name} />
          <ArrivalCodeForm orderId={id} />
        </section>
      )}

      {payLaterOpen && (topUp > 0 || fareOwed > 0) && (
        <section className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-5 text-amber-950" aria-label="Bill to pay">
          <h2 className="text-lg font-bold">Your bill is not paid yet: {naira(topUp + fareOwed)}</h2>
          <p className="text-sm">We are taking care of your clothes. We release or deliver them once this is paid. Pay securely here.</p>
          {topUp > 0 && <PayButtons orderId={id} purpose="items" label={`Pay ${naira(topUp)}${fareOwed > 0 ? " for washing" : ""}`} />}
          {fareOwed > 0 && <PayButtons orderId={id} purpose="delivery_fare" label={`Pay ${naira(fareOwed)} delivery`} />}
          {returning === "1" && <VerifyPayment orderId={id} auto />}
        </section>
      )}

      {o.status === "agent_arrived" && <section className="card p-5 text-sm text-ink-soft">{o.source === "subscription" ? "Your agent is counting garments by category. The monthly plan covers included pieces; only pieces above your remaining allowance will be billed online. Do not hand over cash." : "Your agent is counting your clothes by category. Your bill will appear here in a moment. Please do not hand over any cash."}</section>}

      {["counted", "count_confirmed", "received", "in_house", "ready", "out_for_delivery", "delivered", "closed", "failed_delivery"].includes(o.status) && (lines ?? []).length > 0 && (
        <section className="card p-5" aria-label={o.source === "subscription" ? "Garments recorded" : "Your bill"}>
          <h2 className="text-lg font-semibold">{o.source === "subscription" ? "Garments recorded" : o.status === "counted" ? "Your bill" : "Your clothes"}</h2>
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wide text-ink-mute"><th className="py-1">Item</th><th className="py-1 text-right">Qty</th>{o.source !== "subscription" && <><th className="py-1 text-right">Each</th><th className="py-1 text-right">Total</th></>}</tr></thead>
            <tbody className="divide-y divide-line">
              {(lines ?? []).map((l) => <tr key={l.id}><td className="py-2">{l.name}<span className="block text-xs text-ink-mute">{l.category_name}</span></td><td className="py-2 text-right">{l.qty}</td>{o.source !== "subscription" && <><td className="py-2 text-right">{naira(l.unit_price_kobo)}</td><td className="py-2 text-right">{naira(l.line_total_kobo ?? 0)}</td></>}</tr>)}
            </tbody>
            <tfoot className={o.source === "subscription" ? "hidden" : ""}>
              {o.discount_kobo > 0 && <tr className="text-emerald-700"><td className="pt-3" colSpan={3}>Discount code</td><td className="pt-3 text-right">-{naira(o.discount_kobo)}</td></tr>}
              {o.items_total_kobo > 0 && o.packaging_kobo > 0 && <tr><td className="pt-3" colSpan={3}>Packaging</td><td className="pt-3 text-right">{naira(o.packaging_kobo)}</td></tr>}
              {o.stain_kobo > 0 && <tr><td className="pt-3" colSpan={3}>Stain removal</td><td className="pt-3 text-right">{naira(o.stain_kobo)}</td></tr>}
              {o.instant_fee_kobo > 0 && <tr><td className="pt-3" colSpan={3}>Instant delivery ({o.instant_items ?? (lines ?? []).reduce((n, l) => n + l.qty, 0)} items)</td><td className="pt-3 text-right">{naira(o.instant_fee_kobo)}</td></tr>}
              <tr className="font-semibold"><td className="pt-3" colSpan={3}>Total</td><td className="pt-3 text-right">{naira(due)}</td></tr></tfoot>
          </table>
          {o.status === "counted" && (
            <div className="mt-5 space-y-3 border-t border-line pt-5">
              {o.source === "subscription" ? (
                (Number(subscriptionPickup?.overage_pieces ?? 0) > 0 || Number(subscriptionPickup?.excluded_kobo ?? 0) > 0 || Number(subscriptionPickup?.packaging_kobo ?? 0) > 0)
                  ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Your pickup has a bill of {naira(Number(subscriptionPickup?.overage_kobo ?? 0) + Number(subscriptionPickup?.excluded_kobo ?? 0) + Number(subscriptionPickup?.packaging_kobo ?? 0))} (packaging, and any extra or excluded pieces). Pay it online under <Link className="font-semibold underline" href="/account/extra-clothes">Pickup bills</Link>. Your clothes proceed once it is paid. Never pay the agent in cash.</p>
                  : <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">The recorded garments are covered by your monthly plan. No laundry or transport payment is due for this pickup.</p>
              ) : o.source === "online" && !o.count_accepted_at ? <AcceptCount orderId={id} /> : (
                <>
                  {o.count_auto ? <p className="text-sm text-ink-soft">Your agent counted these for you.</p> : <p className="text-sm text-ink-soft">Check this against your clothes. If it is wrong, tell your agent before you pay.</p>}
                  {quote && <InstantCard orderId={id} q={quote} />}
                  {!o.promo_code_id ? <PromoForm orderId={id} /> : o.discount_kobo > 0 && <p className="text-sm text-ink-soft">Discount code applied. <RemovePromo orderId={id} /></p>}
                  <PayButtons orderId={id} purpose="items" label={`Pay ${naira(due)}`} />
                  <VerifyPayment orderId={id} />
                </>
              )}
            </div>
          )}
          {o.count_auto && o.count_accepted_at && !o.count_disputed_at && ["counted", "count_confirmed", "received"].includes(o.status) && Date.now() - new Date(o.count_accepted_at).getTime() < 86_400_000 && <div className="mt-4"><ReportCount orderId={id} /></div>}
          {o.count_disputed_at && <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">You told us the count looks wrong. Our team has been told and will contact you.</p>}
          {o.status === "count_confirmed" && topUp === 0 && !o.pay_later_at && <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{o.source === "subscription" ? (Number(subscriptionPickup?.overage_pieces ?? 0) > 0 ? "Your subscription pickup charges (extra eligible pieces and excluded-category full-price items) have been paid online. Your order is confirmed for processing. No transport payment is due." : "These garments are covered by your monthly allowance. Your clothes are moving to our hub for checking and processing. No transport payment is due.") : "Paid. Your agent is taking your clothes to our hub, where they are checked again."}</p>}
          {o.source !== "subscription" && o.status === "count_confirmed" && topUp > 0 && !payLaterOpen && (
            <div className="mt-5 space-y-3 border-t border-line pt-5">
              <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">When we checked your clothes, one item was in a higher-priced category than first counted. The prices above are now corrected. Please pay the difference of <strong>{naira(topUp)}</strong>.</p>
              <PayButtons orderId={id} purpose="items" label={`Pay ${naira(topUp)}`} />
            </div>
          )}
        </section>
      )}

      {o.status === "received" && <section className="card p-5 text-sm text-ink-soft">We have checked your clothes at our hub. Washing starts shortly.</section>}
      {o.status === "in_house" && <section className="card p-5 text-sm text-ink-soft">Your clothes are being washed. We will tell you the moment they are ready.</section>}
      {o.status === "ready" && o.source !== "subscription" && (
        <FulfillmentChoice
          orderId={id}
          address={(o as typeof o & { return_delivery_address?: string | null }).return_delivery_address ?? o.pickup_address}
          lat={(o as typeof o & { return_delivery_lat?: number | null }).return_delivery_lat ?? o.pickup_lat}
          lng={(o as typeof o & { return_delivery_lng?: number | null }).return_delivery_lng ?? o.pickup_lng}
          fareKobo={o.delivery_fare_kobo}
          status={o.status}
          choice={(o as typeof o & { fulfillment_choice?: string | null }).fulfillment_choice ?? null}
          deliveryPaid={Boolean(deliveryPayment)}
          prepaidKobo={o.source === "one_time" ? Number(o.return_prepaid_kobo ?? 0) : 0}
        />
      )}
      {o.status === "ready" && o.source === "subscription" && <section className="card space-y-3 p-5"><h2 className="text-lg font-semibold">Your clothes are ready</h2><p className="text-sm text-ink-soft">Delivery is included in your monthly plan for covered garments. We are arranging your return delivery.</p></section>}
      {o.status === "awaiting_delivery_fare" && o.source !== "subscription" && (
        <FulfillmentChoice
          orderId={id}
          address={(o as typeof o & { return_delivery_address?: string | null }).return_delivery_address ?? o.pickup_address}
          lat={(o as typeof o & { return_delivery_lat?: number | null }).return_delivery_lat ?? o.pickup_lat}
          lng={(o as typeof o & { return_delivery_lng?: number | null }).return_delivery_lng ?? o.pickup_lng}
          fareKobo={o.delivery_fare_kobo}
          status={o.status}
          choice={(o as typeof o & { fulfillment_choice?: string | null }).fulfillment_choice ?? null}
          deliveryPaid={Boolean(deliveryPayment)}
          prepaidKobo={o.source === "one_time" ? Number(o.return_prepaid_kobo ?? 0) : 0}
        />
      )}
      {o.status === "out_for_delivery" && (
        <section className="card space-y-4 p-5">
          {o.delivery_agent_id ? (
            <>
              <h2 className="text-lg font-semibold">Your delivery agent{agent?.full_name ? `, ${agent.full_name},` : ""} is on the way</h2>
              {agent?.phone && <p className="text-sm">Call: <a className="font-medium text-brand-dark underline" href={`tel:${agent.phone}`}>{agent.phone}</a></p>}
              <p className="text-sm text-ink-soft">When your agent arrives, they will show you a 4 digit code. Enter it here to confirm you have your clothes.</p>
              <TrackMap orderId={id} agentName={agent?.full_name} />
              <ArrivalCodeForm orderId={id} step="delivery" button="Confirm delivery" />
            </>
          ) : <p className="text-sm text-ink-soft">{o.source === "subscription" ? "Delivery is included in your monthly plan. We are assigning your delivery agent and will tell you when they set off." : "Delivery fare received. We are assigning your delivery agent and will tell you when they set off."}</p>}
        </section>
      )}
      {o.status === "delivered" && (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900">
          <h2 className="text-lg font-semibold">Delivered. Thank you</h2>
          <p className="mt-1 text-sm">We hope you love your fresh clothes.</p>
          {rating ? <p className="mt-3 text-sm" aria-label={`You rated ${rating.stars} out of 5`}><span className="text-amber-500">{"★".repeat(rating.stars)}</span><span className="text-slate-300">{"★".repeat(5 - rating.stars)}</span> Thank you for rating us.</p> : <RatingForm orderId={id} />}
          {(issues ?? []).length > 0 && (
            <ul className="mt-4 space-y-2 text-sm">{(issues ?? []).map((i) => <li key={i.id} className="rounded-md border border-emerald-200 bg-white p-3 text-ink"><strong>{i.kind.replace("_", " ")}</strong> · {i.status === "open" ? "We are looking into it" : i.status === "resolved" ? "Resolved" : "Closed"}{i.resolution ? `: ${i.resolution}` : ""}{i.compensation_kobo > 0 ? ` (refund ${naira(i.compensation_kobo)})` : ""}</li>)}</ul>
          )}
          {(issues ?? []).filter((i) => i.status === "open").length < 3 && <div className="mt-4"><IssueForm orderId={id} /></div>}
          <Link href="/request" className="btn-primary mt-4 inline-block">Book again</Link>
        </section>
      )}
      <StainList supabase={supabase} orderId={id} canAck />
      {o.status === "cancelled" && <section className="card p-5 text-sm text-ink-soft">This booking was cancelled. If you had paid, your refund is being sent to your account. We will email you when it is done.</section>}
      {o.status === "failed_delivery" && (
        <section className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-5 text-red-900">
          <h2 className="text-lg font-semibold">We could not deliver your clothes</h2>
          <p className="text-sm">We will call you to arrange another delivery.</p>
          {dm?.has_case && dm.status === "grace" && <p className="text-sm">Your clothes are safe with us. Storage is free until <strong>{new Date(dm.grace_ends_at ?? "").toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" })}</strong>. After that a storage fee of {naira(dm.fee_kobo ?? 0)}{dm.basis === "per_day" ? " per day" : ""} applies.</p>}
          {dm?.has_case && dm.status === "accruing" && (Number(dm.due_kobo) > 0 ? (
            <div className="space-y-3 rounded-md border border-red-200 bg-white p-4 text-ink">
              <p className="text-sm">Your clothes have been with us past the free period. Storage fee due: <strong>{naira(Number(dm.due_kobo))}</strong>. Pay it here and we will arrange your delivery.</p>
              <PayButtons orderId={id} purpose="demurrage" label={`Pay ${naira(Number(dm.due_kobo))}`} />
            </div>
          ) : <p className="text-sm">Storage fee paid up to today. Thank you.</p>)}
          {dm?.has_case && dm.status === "paid" && <p className="text-sm">Storage fee paid. Thank you.</p>}
          {dm?.has_case && dm.status === "waived" && <p className="text-sm">We have waived the storage fee.</p>}
        </section>
      )}

      {(lines ?? []).length > 0 && ["counted","count_confirmed","received","in_house","ready","out_for_delivery","delivered","closed"].includes(o.status) && <p className="text-sm"><Link className="font-medium text-brand-dark underline" href={`/orders/${id}/receipt`}>View receipt</Link></p>}
      {o.pickup_address && <p className="text-sm text-ink-soft">Pickup: {o.pickup_address}</p>}
      {timeline && timeline.steps.length > 0 && <OrderTimeline t={timeline} />}
      <SupportCard whatsapp={sv.whatsapp?.number} phone={sv.contact?.phone} orderNo={o.order_no} />
      </div>
    </main>
  );
}
