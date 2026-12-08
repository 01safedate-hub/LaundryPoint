"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addWalkinCustomer, deskCancelDelivery, deskCancelWalkin, deskHandover, deskPayDelivery, deskPayLink, deskReopenCount, deskRequestDelivery, deskSetInstant, deskShortPayment, deskTakePayment, deskUpgradeCustomer, findDeskCustomers, startPlanDropoff, startWalkin } from "@/app/staff/(app)/ops-actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";
import { instantRateText } from "@/lib/services";
import { useEnabledPaymentProviders } from "@/components/orders/useEnabledPaymentProviders";
import { BroughtByPicker, useAgents } from "@/components/staff/BroughtBy";
import { setClientAgent } from "@/app/staff/(app)/client-agent-actions";

type Found = { id: string; name: string; phone: string | null; is_walk_in: boolean; orders: number; plan?: string | null };

export function WalkinStart() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Found[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [notes, setNotes] = useState("");
  const [broughtBy, setBroughtBy] = useState("");
  const agents = useAgents();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function search(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const r = await findDeskCustomers(q);
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    setRows(r.rows); setAdding(r.rows.length === 0);
    if (r.rows.length === 0 && /\d{4,}/.test(q)) setPhone(q.replace(/[^\d+]/g, ""));
  }
  async function begin(customerId: string, onPlan = false) {
    setBusy(true); setErr(null);
    const r = onPlan ? await startPlanDropoff(customerId, notes) : await startWalkin(customerId, notes);
    if (r.ok && r.id) { router.push(`/staff/walkin/${r.id}`); return; }
    setBusy(false); setErr(r.message);
  }
  async function addAndBegin(e: React.FormEvent) {
    e.preventDefault();
    if (!broughtBy) return setErr("Choose who brought this client, or that they came by themselves.");
    setBusy(true); setErr(null);
    const c = await addWalkinCustomer(name, phone, email, whatsappOptIn);
    if (!c.ok || !c.id) { setBusy(false); return setErr(c.message); }
    const a = await setClientAgent(c.id, broughtBy);
    if (!a.ok && !a.message.includes("already recorded")) { setBusy(false); return setErr(`The customer was added, but the agent was not saved: ${a.message} Search for them and try again.`); }
    await begin(c.id);
  }
  return (
    <div className="card space-y-4 p-5">
      <h2 className="text-lg font-semibold">New walk-in customer order</h2>
      {err && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</p>}
      <form onSubmit={search} className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1"><label htmlFor="wq" className={labelCls}>Phone number or name</label><input id="wq" value={q} onChange={(e) => setQ(e.target.value)} minLength={3} required className={inputCls} placeholder="08012345678" inputMode="search" /></div>
        <button className="btn-secondary" disabled={busy}>Find</button>
      </form>
      <div><label htmlFor="wn" className={labelCls}>Note for this order (optional)</label><input id="wn" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={inputCls} placeholder="For example: two suits need extra care" /></div>
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div><p className="font-medium">{c.name}{c.plan ? <span className="ml-2 rounded bg-brand-tint px-2 py-0.5 text-xs font-semibold text-brand-dark">{c.plan}</span> : null}</p><p className="text-ink-soft">{c.phone ?? "No phone"} · {c.orders} order{c.orders === 1 ? "" : "s"}{c.is_walk_in ? " · desk customer" : ""}</p></div>
              <div className="flex flex-wrap gap-2">
                {c.plan ? <button type="button" className="btn-primary" disabled={busy} onClick={() => begin(c.id, true)}>Drop-off on plan</button> : null}
                <button type="button" className={c.plan ? "btn-secondary" : "btn-primary"} disabled={busy} onClick={() => begin(c.id)}>{c.plan ? "Pay-per-item order" : "Start order"}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows && !adding && <button type="button" className="text-sm font-medium text-brand-dark underline" onClick={() => setAdding(true)}>Not them? Add a new customer</button>}
      {adding && (
        <form onSubmit={addAndBegin} className="space-y-3 rounded-md border border-line bg-canvas p-4">
          <p className="text-sm text-ink-soft">No match. Add them now. Tell the customer their email is how they track their orders: we send them a link to choose a password.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="an" className={labelCls}>Full name</label><input id="an" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={inputCls} /></div>
            <div><label htmlFor="ap" className={labelCls}>Phone number</label><input id="ap" value={phone} onChange={(e) => setPhone(e.target.value)} required inputMode="tel" className={inputCls} /></div>
            <div className="sm:col-span-2"><label htmlFor="ae" className={labelCls}>Email (so they can track their orders)</label><input id="ae" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} className={inputCls} placeholder="name@example.com" autoComplete="off" /></div>
            <div className="sm:col-span-2"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={whatsappOptIn} onChange={(e) => setWhatsappOptIn(e.target.checked)} className="mt-1" /><span>Customer agrees to receive WhatsApp order updates from LaundryPoint (optional).</span></label></div>
            <div className="sm:col-span-2"><BroughtByPicker id="wbb" value={broughtBy} onChange={setBroughtBy} agents={agents} /></div>
          </div>
          <button className="btn-primary" disabled={busy || !broughtBy}>{busy ? "Starting" : "Add customer and start order"}</button>
        </form>
      )}
    </div>
  );
}

export function WalkinPay({ orderId, points, due }: { orderId: string; points: { id: string; name: string }[]; due: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"cash" | "transfer" | "pos">("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (points.length === 0) return <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No cash, bank or POS money point is set up yet. The super admin must add one first.</p>;
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!window.confirm(`Confirm you have received ${due} (${mode}) from the customer?`)) return;
      setBusy(true); setErr(null);
      const r = await deskTakePayment(orderId, mode, point, note);
      setBusy(false);
      if (r.ok) router.refresh(); else setErr(r.message);
    }}>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How they paid">
        {(["cash", "transfer", "pos"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md border px-4 py-2 text-sm ${mode === m ? "border-brand bg-brand-tint font-semibold text-brand-dark" : "border-line"}`}>{m === "cash" ? "Cash" : m === "transfer" ? "Bank transfer" : "POS card"}</button>)}
      </div>
      <div><label htmlFor="mp" className={labelCls}>Money goes into</label><select id="mp" value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      {mode !== "cash" && <div><label htmlFor="pn" className={labelCls}>{mode === "transfer" ? "Sender name or transfer reference" : "POS receipt number"}</label><input id="pn" value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={200} className={inputCls} /></div>}
      <button className="btn-primary" disabled={busy || !point}>{busy ? "Recording" : `Record ${due} received`}</button>
    </form>
  );
}

export function WalkinActions({ orderId, kind }: { orderId: string; kind: "reopen" | "handover" | "cancel" }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function run(fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) {
    setBusy(true); setErr(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    if (after) after(); else router.refresh();
  }
  return (
    <div className="space-y-2">
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {kind === "reopen" && <button type="button" className="btn-secondary" disabled={busy} onClick={() => run(() => deskReopenCount(orderId))}>Change the count</button>}
      {kind === "handover" && <button type="button" className="btn-primary" disabled={busy} onClick={() => { if (window.confirm("Hand the clean clothes to the customer now?")) void run(() => deskHandover(orderId)); }}>{busy ? "Saving" : "Customer has collected their clothes"}</button>}
      {kind === "cancel" && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-red-700">Cancel this order</summary>
          <div className="mt-2 space-y-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Why? (required)" aria-label="Reason" className={inputCls} />
            <button type="button" className="btn-secondary" disabled={busy || note.trim().length < 3} onClick={() => { if (window.confirm("Cancel this walk-in order? Nothing has been paid.")) void run(() => deskCancelWalkin(orderId, note), () => router.push("/staff/walkin")); }}>Cancel order</button>
          </div>
        </details>
      )}
    </div>
  );
}

export function WalkinInstant({ orderId, on, perItemKobo, perItemIronKobo, dryItems, ironItems, items, feeKobo, targetHours }: { orderId: string; on: boolean; perItemKobo: number; perItemIronKobo: number; dryItems: number; ironItems: number; items: number; feeKobo: number; targetHours: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (perItemKobo <= 0) return null;
  return (
    <div className={`rounded-lg border p-4 ${on ? "border-brand bg-brand-tint" : "border-line"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm"><strong>Instant:</strong> back within {targetHours} hours for {instantRateText(naira, perItemKobo, perItemIronKobo, dryItems, ironItems)} ({naira(feeKobo)} for {items} items). It goes first in the wash queue.</p>
        <button type="button" className={on ? "btn-secondary" : "btn-primary"} disabled={busy} onClick={async () => { setBusy(true); setErr(null); const r = await deskSetInstant(orderId, !on); setBusy(false); if (r.ok) router.refresh(); else setErr(r.message); }}>{busy ? "Saving" : on ? "Remove instant" : "Add instant"}</button>
      </div>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}

export function DeliveryPanel({ orderId, customerId, status, address, fareKobo, hasAccount, pickupLat, pickupLng, points }: {
  orderId: string; customerId: string; status: "ready" | "awaiting_delivery_fare"; address: string | null; fareKobo: number; hasAccount: boolean; pickupLat?: number | null; pickupLng?: number | null; points: { id: string; name: string }[];
}) {
  const router = useRouter();
  const { providers, loading: providersLoading } = useEnabledPaymentProviders();
  const [addr, setAddr] = useState(address ?? "");
  const hasSavedLocation = pickupLat != null && pickupLng != null && Number.isFinite(Number(pickupLat)) && Number.isFinite(Number(pickupLng));
  const [where, setWhere] = useState(hasSavedLocation ? `${pickupLat}, ${pickupLng}` : "");
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<"cash" | "transfer" | "pos">("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fail = (text: string) => setMsg({ ok: false, text });
  async function run(key: string, fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) {
    setBusy(key); setMsg(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return fail(r.message);
    if (after) after(); else router.refresh();
  }

  if (!hasAccount) {
    return (
      <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4">
        <p className="text-sm font-semibold text-amber-950">Delivery needs the customer&apos;s email</p>
        <p className="text-sm text-amber-950">A delivery is confirmed with a code the customer types on their own phone, so they need an account. Add their email now. We send them a link to choose a password.</p>
        <div className="flex flex-wrap gap-2"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Customer email" placeholder="name@example.com" className={`${inputCls} max-w-xs`} /><button type="button" className="btn-primary" disabled={!!busy || email.length < 5} onClick={() => run("up", () => deskUpgradeCustomer(customerId, email, orderId))}>{busy === "up" ? "Saving" : "Save email"}</button></div>
        {msg && <p role="alert" className="text-sm text-red-700">{msg.text}</p>}
      </div>
    );
  }

  if (status === "ready") {
    return (
      <form className="space-y-3 rounded-lg border border-line p-4" onSubmit={(e) => { e.preventDefault(); void run("req", async () => { const r = await deskRequestDelivery(orderId, addr, where); return r; }); }}>
        <p className="text-sm font-semibold">Customer wants delivery instead of collecting</p>
        <div><label htmlFor="da" className={labelCls}>Delivery address</label><input id="da" value={addr} onChange={(e) => setAddr(e.target.value)} required minLength={5} maxLength={300} className={inputCls} /></div>
        <div><label htmlFor="dl" className={labelCls}>{hasSavedLocation ? "Saved customer GPS location" : "Customer GPS location or Google Maps link"}</label><input id="dl" value={where} onChange={(e) => setWhere(e.target.value)} required className={inputCls} placeholder="Paste Google Maps link or latitude, longitude" />{hasSavedLocation && <p className="mt-1 text-xs text-ink-soft">We prefilled the coordinates saved when the pickup was requested. Change this only if the customer wants delivery somewhere else.</p>}</div>
        <button className="btn-primary" disabled={!!busy}>{busy === "req" ? "Working out the fee" : "Work out the delivery fee"}</button>
        {msg && <p role="alert" className="text-sm text-red-700">{msg.text}</p>}
      </form>
    );
  }

  const due = naira(fareKobo);
  return (
    <div className="space-y-4 rounded-lg border border-brand bg-brand-tint p-4">
      <div><p className="text-sm font-semibold">Delivery fee: {due}</p><p className="text-sm text-ink-soft">To: {address}. A rider can be assigned only after this is paid.</p></div>
      <div className="space-y-2">
        <p className="text-sm font-medium">Customer pays online</p>
        {providersLoading ? <p className="text-sm text-ink-soft">Checking available payment methods…</p> : providers.length === 0 ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Online payment links are currently unavailable.</p> : <div className="flex flex-wrap gap-2">
          {providers.includes("paystack") && <button type="button" className="btn-primary" disabled={!!busy} onClick={() => run("ps", async () => { const r = await deskPayLink(orderId, "paystack"); if (r.url) setLink(r.url); return r; }, () => undefined)}>{busy === "ps" ? "Making link" : "Get Paystack link"}</button>}
          {providers.includes("flutterwave") && <button type="button" className="btn-secondary" disabled={!!busy} onClick={() => run("fw", async () => { const r = await deskPayLink(orderId, "flutterwave"); if (r.url) setLink(r.url); return r; }, () => undefined)}>{busy === "fw" ? "Making link" : "Flutterwave link"}</button>}
        </div>}
        <p className="text-xs text-ink-soft">The customer can also pay from their own order page. This screen updates by itself when the payment arrives.</p>
        {link && (
          <div className="space-y-2 rounded-md border border-line bg-white p-3 text-sm">
            <input readOnly value={link} aria-label="Payment link" className={inputCls} onFocus={(e) => e.currentTarget.select()} />
            <div className="flex flex-wrap gap-3"><button type="button" className="btn-secondary" onClick={() => void navigator.clipboard?.writeText(link)}>Copy link</button><a className="btn-secondary" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Please pay ${due} for delivery of your LaundryPoint clothes: ${link}`)}`}>Send by WhatsApp</a></div>
          </div>
        )}
      </div>
      <form className="space-y-3 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); if (!window.confirm(`Confirm you received ${due} (${mode}) for delivery?`)) return; void run("pay", () => deskPayDelivery(orderId, mode, point, note)); }}>
        <p className="text-sm font-medium">Or customer pays at the desk</p>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How they paid">
          {(["cash", "transfer", "pos"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md border px-4 py-2 text-sm ${mode === m ? "border-brand bg-white font-semibold text-brand-dark" : "border-line bg-white"}`}>{m === "cash" ? "Cash" : m === "transfer" ? "Bank transfer" : "POS card"}</button>)}
        </div>
        <div><label htmlFor="dpm" className={labelCls}>Money goes into</label><select id="dpm" value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        {mode !== "cash" && <div><label htmlFor="dpn" className={labelCls}>{mode === "transfer" ? "Sender name or transfer reference" : "POS receipt number"}</label><input id="dpn" value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={200} className={inputCls} /></div>}
        <button className="btn-primary" disabled={!!busy || !point}>{busy === "pay" ? "Recording" : `Record ${due} received`}</button>
      </form>
      <button type="button" className="text-sm font-medium text-red-700 underline" disabled={!!busy} onClick={() => run("can", () => deskCancelDelivery(orderId))}>Customer changed their mind: cancel delivery</button>
      {msg && <p role="alert" className="text-sm text-red-700">{msg.text}</p>}
    </div>
  );
}


const SHORT_REASON_LABELS: [string, string][] = [
  ["refused_price", "Client refused the price"], ["damaged_or_stained", "Complained about damage or stain"], ["missing_item", "Said an item is missing"],
  ["late", "Clothes were late"], ["agreed_discount", "Manager agreed a discount"], ["other", "Other"],
];

/** When a client will not pay in full: record what they really paid, why, and the difference is noted for the manager. */
export function WalkinShortPay({ orderId, points, dueKobo }: { orderId: string; points: { id: string; name: string }[]; dueKobo: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [paid, setPaid] = useState("");
  const [mode, setMode] = useState<"cash" | "transfer" | "pos">("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const paidKobo = Math.round((Number(paid) || 0) * 100);
  const diff = dueKobo - paidKobo;
  const valid = paid.trim() !== "" && paidKobo >= 0 && paidKobo < dueKobo && reason && note.trim().length >= 5 && (paidKobo === 0 || (point && (mode === "cash" || ref.trim().length >= 3)));
  if (!open) return <button type="button" className="text-sm font-medium text-amber-800 underline" onClick={() => setOpen(true)}>Client will not pay in full?</button>;
  return (
    <form className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-4" onSubmit={async (e) => {
      e.preventDefault();
      if (!window.confirm(`Client pays ${naira(paidKobo)} instead of ${naira(dueKobo)}. ${naira(diff)} will be written down as not paid. Continue?`)) return;
      setBusy(true); setErr(null);
      const r = await deskShortPayment(orderId, paidKobo / 100, mode, point, reason, note, ref);
      setBusy(false);
      if (r.ok) router.refresh(); else setErr(r.message);
    }}>
      <p className="font-semibold text-amber-950">Short payment</p>
      <p className="text-sm text-amber-900">Use this only when the client refuses to pay the full {naira(dueKobo)}. The order goes ahead, the difference is saved, and the manager gets an email.</p>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <div><label htmlFor="sp-amt" className={labelCls}>How much did the client actually pay? (₦)</label>
        <input id="sp-amt" type="number" inputMode="numeric" min={0} step={1} value={paid} onChange={(e) => setPaid(e.target.value)} className={inputCls} required /></div>
      {paid.trim() !== "" && paidKobo < dueKobo && <p className="text-sm">Not paid: <strong className="text-red-700">{naira(diff)}</strong></p>}
      {paidKobo > 0 && (
        <>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How they paid">
            {(["cash", "transfer", "pos"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md border px-4 py-2 text-sm ${mode === m ? "border-brand bg-white font-semibold text-brand-dark" : "border-line bg-white"}`}>{m === "cash" ? "Cash" : m === "transfer" ? "Bank transfer" : "POS card"}</button>)}
          </div>
          <div><label htmlFor="sp-mp" className={labelCls}>Money goes into</label><select id="sp-mp" value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {mode !== "cash" && <div><label htmlFor="sp-ref" className={labelCls}>{mode === "transfer" ? "Sender name or transfer reference" : "POS receipt number"}</label><input id="sp-ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} className={inputCls} /></div>}
        </>
      )}
      <div><label htmlFor="sp-reason" className={labelCls}>Reason</label>
        <select id="sp-reason" value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} required>
          <option value="">Choose…</option>{SHORT_REASON_LABELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></div>
      <div><label htmlFor="sp-note" className={labelCls}>What happened? (the client&apos;s words)</label>
        <textarea id="sp-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500} className={inputCls} required /></div>
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={busy || !valid}>{busy ? "Saving" : "Save short payment"}</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => setOpen(false)}>Back</button>
      </div>
    </form>
  );
}
