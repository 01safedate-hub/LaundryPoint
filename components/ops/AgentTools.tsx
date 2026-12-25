"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { claimOwnClientReturn, deskAddItem, deskSendCount, failedDelivery, failedPickup, reopenBill, resendClientInvite, sendBill, showArrivalCode } from "@/app/staff/(app)/ops-actions";
import { StainFlag } from "@/components/ops/StainFlag";
import { naira } from "@/lib/format";
import { SERVICE_LABEL, lineKey, lineName, parseLineKey } from "@/lib/services";

export function ArrivalCode({ orderId, orderNo, step = "arrival", label = "I have arrived: show my code" }: { orderId: string; orderNo?: number; step?: "arrival" | "delivery"; label?: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-3">
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {code ? (
        <div className="rounded-xl bg-slate-950 p-6 text-center text-white">
          <p className="text-xs uppercase tracking-widest text-slate-400">Show this to the customer</p>
          {orderNo != null && <p className="mt-2 text-sm font-semibold text-slate-200">Order #{orderNo} · {step === "delivery" ? "Delivery code" : "Pickup code"}</p>}
          <p className="mt-2 text-5xl font-bold tracking-[0.4em]" aria-label={`Code ${code.split("").join(" ")}`}>{code}</p>
          <p className="mt-3 text-xs text-slate-400">They must enter this code on the customer page for the same order number. This page moves on by itself when they do.</p>
        </div>
      ) : (
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); setErr(null); const r = await showArrivalCode(orderId, step); setBusy(false); if (r.ok && r.code) setCode(r.code); else setErr(r.message); }}>{busy ? "Generating code…" : label}</button>
      )}
    </div>
  );
}



export function ResendClientInviteButton({ inviteId, resendCount }: { inviteId: string; resendCount: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {resendCount < 2 ? <button type="button" className="rounded border border-line px-3 py-1.5 text-xs font-semibold" disabled={busy} onClick={async () => {
        setBusy(true); setMessage(null);
        const result = await resendClientInvite(inviteId);
        setBusy(false);
        setMessage(result.message);
        if (result.ok) router.refresh();
      }}>{busy ? "Resending…" : "Resend invitation"}</button> : <span className="text-xs text-ink-soft">Resend limit reached</span>}
      {message && <span role="status" className="text-xs text-ink-soft">{message}</span>}
    </div>
  );
}

export function ClaimOwnClientReturn({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
      <button type="button" className="btn-primary" disabled={busy} onClick={async () => {
        setBusy(true); setMessage(null);
        const result = await claimOwnClientReturn(orderId);
        setBusy(false);
        if (result.ok) router.refresh(); else setMessage(result.message);
      }}>{busy ? "Assigning return delivery…" : "I will deliver this customer's clothes"}</button>
      <p className="text-xs text-ink-soft">You can take only your own customer's return job. The delivery fare must already be paid where applicable.</p>
    </div>
  );
}

type Item = { id: string; name: string; price_kobo: number; iron_kobo?: number | null; category_id: string; description?: string | null };
type Cat = { id: string; name: string; slug?: string };
function categorySlug(category: Cat): string {
  if (category.slug) return category.slug;
  return category.name.trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
type InstantCfg = { perItemKobo: number; perItemIronKobo?: number };

function ConfirmCountModal({ lines, total, count, instantFee, desk, subscription, busy, onCancel, onOk }: {
  lines: { key: string; name: string; qty: number; instant: number; stain: boolean }[]; total: number; count: number; instantFee: number; desk: boolean; subscription: boolean; busy: boolean; onCancel: () => void; onOk: () => void;
}) {
  const stains = lines.filter((l) => l.stain).length;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [busy, onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-3 sm:items-center" onClick={() => { if (!busy) onCancel(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="cc-title" className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="border-b border-line p-5">
          <h2 id="cc-title" className="text-lg font-semibold">{subscription ? "Confirm garment count" : desk ? "Confirm the count with the customer" : "Send this bill to the customer?"}</h2>
          <p className="mt-1 text-sm text-ink-soft">{subscription ? "Record every garment by category. Excluded categories and pieces above a category cap are charged separately; only eligible pieces use the monthly allowance. Any excess is paid online by the customer. Never collect cash." : desk ? "Read each line out loud while the customer watches. They also get an email with this list." : "The customer will see every line and must accept it before paying."}</p>
        </div>
        <ul className="divide-y divide-line overflow-y-auto px-5 text-sm">
          {lines.map((l) => (
            <li key={l.key} className={`flex items-center justify-between gap-3 py-2.5 ${l.stain ? "-mx-5 bg-amber-50 px-5" : ""}`}>
              <span className="min-w-0">
                <span className="font-medium">{l.name}</span>
                {l.instant > 0 && <span className="ml-2 rounded bg-brand-tint px-1.5 py-0.5 text-xs font-semibold text-brand-dark">{l.instant === l.qty ? "instant" : `${l.instant} instant`}</span>}
                {l.stain && <span className="ml-2 rounded bg-amber-200 px-1.5 py-0.5 text-xs font-semibold text-amber-950">hard stain</span>}
              </span>
              <span className="shrink-0 font-semibold tabular-nums">× {l.qty}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1 border-t border-line p-5 text-sm">
          <p className="flex justify-between"><span>Total items</span><strong>{count}</strong></p>
          {stains > 0 && <p className="flex justify-between text-amber-900"><span>Items with hard stains</span><strong>{stains}</strong></p>}
          {!subscription && instantFee > 0 && <p className="flex justify-between"><span>Instant delivery</span><strong>{naira(instantFee)}</strong></p>}
          {!subscription && <p className="flex justify-between text-base"><span>Clothes</span><strong>{naira(total)}</strong></p>}
          {!subscription && <p className="text-xs text-ink-mute">₦200 packaging is added to the bill.</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-3">
            <button type="button" className="btn-secondary" disabled={busy} onClick={onCancel}>Go back and change</button>
            <button type="button" className="btn-primary" autoFocus disabled={busy} onClick={onOk}>{busy ? "Saving" : subscription ? "Save garment count" : desk ? "Yes, this is correct" : "Send bill"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddItemForm({ cats }: { cats: Cat[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState(cats[0]?.id ?? "");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (!open) return <button type="button" className="text-sm font-medium text-brand-dark underline" onClick={() => setOpen(true)}>Item not in the list? Add a new item</button>;
  return (
    <form className="space-y-3 rounded-lg border border-line bg-canvas p-4" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      const r = await deskAddItem(cat, name, Number(price), desc);
      setBusy(false);
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) { setName(""); setPrice(""); setDesc(""); router.refresh(); }
    }}>
      <p className="text-sm font-semibold">Add a new item to the price list</p>
      <p className="text-xs text-ink-soft">It becomes available to everyone straight away and is recorded in the audit log with your name.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Group<select value={cat} onChange={(e) => setCat(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-white px-2 py-2">{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="block text-sm">Item name<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} className="mt-1 w-full rounded-md border border-line bg-white px-2 py-2" /></label>
        <label className="block text-sm">Price each (naira)<input value={price} onChange={(e) => setPrice(e.target.value)} required inputMode="numeric" pattern="[0-9]+(\.[0-9]{1,2})?" className="mt-1 w-full rounded-md border border-line bg-white px-2 py-2" /></label>
        <label className="block text-sm">Short description (optional)<input value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={300} className="mt-1 w-full rounded-md border border-line bg-white px-2 py-2" /></label>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-800" : "text-red-700"}`}>{msg.text}</p>}
      <div className="flex gap-3"><button className="btn-primary" disabled={busy || !cat}>{busy ? "Adding" : "Add item"}</button><button type="button" className="text-sm underline" onClick={() => setOpen(false)}>Close</button></div>
    </form>
  );
}

export function Itemiser({ orderId, cats, items, initial, desk = false, instant, stainedNames = [], canAddItem = false, subscription = false, categoryLimits = {}, categoryUsage = {}, piecesPerMonth = 0, periodPiecesUsed = 0, perPickupAllowance = 0 }: {
  orderId: string; cats: Cat[]; items: Item[]; initial: Record<string, number>; desk?: boolean; instant?: InstantCfg; stainedNames?: string[]; canAddItem?: boolean; subscription?: boolean; categoryLimits?: Record<string, number>; categoryUsage?: Record<string, number>; piecesPerMonth?: number; periodPiecesUsed?: number; perPickupAllowance?: number;
}) {
  const router = useRouter();
  const [qty, setQty] = useState<Record<string, number>>(initial);
  const [inst, setInst] = useState<Record<string, number>>({});
  const [stained, setStained] = useState<string[]>(stainedNames);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const total = useMemo(() => items.reduce((s, i) => s + (qty[i.id] ?? 0) * Number(i.price_kobo) + (qty[lineKey(i.id, "iron_only")] ?? 0) * Number(i.iron_kobo ?? 0), 0), [items, qty]);
  const count = Object.values(qty).reduce((s, n) => s + n, 0);
  const categoryCounts = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const item of items) {
      const category = cats.find((c) => c.id === item.category_id);
      if (!category) continue;
      const slug = categorySlug(category);
      totals[slug] = (totals[slug] ?? 0) + (qty[item.id] ?? 0) + (qty[lineKey(item.id, "iron_only")] ?? 0);
    }
    return totals;
  }, [items, cats, qty]);

  const instCount = Object.keys(qty).reduce((s, k) => s + Math.min(inst[k] ?? 0, qty[k] ?? 0), 0);
  const instRate = (key: string) => (parseLineKey(key).service === "iron_only" ? (instant?.perItemIronKobo ?? instant?.perItemKobo ?? 0) : (instant?.perItemKobo ?? 0));
  const instantFee = Object.keys(qty).reduce((s, k) => s + instRate(k) * Math.min(inst[k] ?? 0, qty[k] ?? 0), 0);
  const set = (id: string, n: number) => { const v = Math.max(0, Math.min(200, n)); setQty((p) => ({ ...p, [id]: v })); setInst((p) => (p[id] > v ? { ...p, [id]: v } : p)); };
  const setI = (id: string, n: number) => setInst((p) => ({ ...p, [id]: Math.max(0, Math.min(qty[id] ?? 0, n)) }));
  const chosen = items.flatMap((i) => (["dry_clean", "iron_only"] as const).map((service) => {
    const key = lineKey(i.id, service);
    const name = lineName(i.name, service);
    return { key, id: i.id, service, name, qty: qty[key] ?? 0, instant: Math.min(inst[key] ?? 0, qty[key] ?? 0), stain: stained.some((n) => n === name) };
  })).filter((c) => c.qty > 0);

  async function send() {
    setBusy(true); setErr(null);
    const keys = new Set([...Object.keys(initial), ...Object.keys(qty)]);
    const lines = Array.from(keys).filter((k) => (qty[k] ?? 0) !== (initial[k] ?? 0) || (qty[k] ?? 0) > 0).map((k) => ({ ...parseLineKey(k), qty: qty[k] ?? 0 }));
    const split = desk ? chosen.filter((c) => c.instant > 0).map((c) => ({ item: c.id, service: c.service, qty: c.instant })) : [];
    const r = desk ? await deskSendCount(orderId, lines, split) : await sendBill(orderId, lines);
    setBusy(false);
    if (r.ok) { setConfirming(false); router.refresh(); } else { setConfirming(false); setErr(r.message); }
  }

  const term = q.trim().toLowerCase();
  return (
    <div className="space-y-4">
      {subscription && <div className="rounded-lg border border-line bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold">Pickup allowance</h3>
          <span className="text-sm font-semibold tabular-nums">{Math.min(perPickupAllowance || piecesPerMonth, Math.max(0, piecesPerMonth - periodPiecesUsed))} pieces included for this pickup</span></div>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs"><span><strong>Monthly balance:</strong> {Math.max(0, piecesPerMonth - periodPiecesUsed)} of {piecesPerMonth} pieces remaining</span>
          <span><strong>Per-pickup limit:</strong> {perPickupAllowance || piecesPerMonth} pieces</span></div>
        <p className="mt-1 text-xs text-ink-soft">Previous eligible usage: {periodPiecesUsed} pieces. This pickup's included amount is the lower of the per-pickup limit and monthly balance. Excluded categories are charged at full catalogue price; eligible excess uses the plan extra-piece rate.</p>
      </div>}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" aria-label="Search items" className="w-full rounded-md border border-line px-3 py-2.5 text-sm" />
      {cats.map((c) => {
        const list = items.filter((i) => i.category_id === c.id && (!term || i.name.toLowerCase().includes(term)));
        if (!list.length) return null;
        return (
          <section key={c.id} className="card p-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-mute">{c.name}</h3>
            {subscription && (() => { const slug = categorySlug(c); const used = Number(categoryUsage[slug] ?? 0) + (categoryCounts[slug] ?? 0); const hasLimit = Object.prototype.hasOwnProperty.call(categoryLimits, slug); const limit = Number(categoryLimits[slug] ?? 0); const excluded = hasLimit && limit === 0; const capped = hasLimit && limit > 0; return <div className={`mt-2 rounded-md border p-2.5 text-xs ${excluded ? "border-red-300 bg-red-50 text-red-900" : capped ? (used > limit ? "border-amber-400 bg-amber-50 text-amber-950" : "border-amber-200 bg-amber-50/70 text-amber-900") : "border-line bg-canvas text-ink-soft"}`}><span className="font-semibold">{used} piece{used === 1 ? "" : "s"} counted</span>{excluded ? <p className="mt-1 font-bold">🔴 NOT INCLUDED IN PLAN — every piece in this category is chargeable.</p> : capped ? <p className="mt-1 font-semibold">🟠 CATEGORY LIMIT: {limit} included pieces per billing period · {Math.max(0, limit - used)} remaining{used > limit ? ` · ${used - limit} piece${used - limit === 1 ? "" : "s"} over the category cap (chargeable)` : ""}</p> : <p className="mt-1">Included under the overall plan allowance; no separate category cap.</p>}</div>; })()}
            <ul className="mt-2 divide-y divide-line">
              {list.map((i) => (
                <li key={i.id} className="py-2">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{i.name}</p>{subscription && <p className="text-xs text-ink-mute">{Object.prototype.hasOwnProperty.call(categoryLimits, categorySlug(c)) && Number(categoryLimits[categorySlug(c)] ?? 0) === 0 ? "🔴 EXCLUDED — charged at full catalogue price" : Object.prototype.hasOwnProperty.call(categoryLimits, categorySlug(c)) ? "🟠 Category cap applies; excess is chargeable" : "Included under total plan allowance"}</p>}</div>
                  {(subscription || i.iron_kobo == null ? (["dry_clean"] as const) : (["dry_clean", "iron_only"] as const)).map((service) => {
                    const key = lineKey(i.id, service);
                    const n = qty[key] ?? 0;
                    const price = service === "iron_only" ? Number(i.iron_kobo) : Number(i.price_kobo);
                    const label = lineName(i.name, service);
                    return (
                      <div key={key} className="mt-1">
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-xs text-ink-mute">{subscription ? "Pieces" : `${SERVICE_LABEL[service]} · ${naira(price)} each`}</p>
                          <div className="flex items-center gap-2">
                            <button type="button" aria-label={`Fewer ${label}`} className="h-9 w-9 rounded-md border border-line text-lg" onClick={() => set(key, n - 1)}>−</button>
                            <span className="w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">{n}</span>
                            <button type="button" aria-label={`More ${label}`} className="h-9 w-9 rounded-md border border-line text-lg" onClick={() => set(key, n + 1)}>+</button>
                          </div>
                        </div>
                        {!subscription && instant && n > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-brand-tint px-3 py-2 text-xs">
                            <span className="font-medium text-brand-dark">Instant ({naira(instRate(key))} each):</span>
                            <button type="button" aria-label={`Fewer instant ${label}`} className="h-7 w-7 rounded border border-line bg-white" onClick={() => setI(key, (inst[key] ?? 0) - 1)}>−</button>
                            <span className="w-6 text-center font-semibold tabular-nums">{Math.min(inst[key] ?? 0, n)}</span>
                            <button type="button" aria-label={`More instant ${label}`} className="h-7 w-7 rounded border border-line bg-white" onClick={() => setI(key, (inst[key] ?? 0) + 1)}>+</button>
                            <span className="text-ink-soft">of {n}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {i.description && <details className="mt-1 text-xs text-ink-soft"><summary className="cursor-pointer font-medium text-brand-dark">View description</summary><p className="mt-1">{i.description}</p></details>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {canAddItem && cats.length > 0 && <AddItemForm cats={cats} />}
      {desk && chosen.length > 0 && (
        <StainFlag orderId={orderId} lines={chosen.map((c) => ({ id: c.key, name: c.name }))} nameOnly onFlagged={(n) => setStained((p) => (p.includes(n) ? p : [...p, n]))} />
      )}
      <div className="sticky bottom-3 rounded-xl bg-slate-950 p-4 text-white shadow-xl">
        {err && <p role="alert" className="mb-2 text-sm text-red-300">{err}</p>}
        <div className="flex items-center justify-between gap-3">
          <div><p className="text-xs text-slate-400">{count} piece{count === 1 ? "" : "s"} recorded{!subscription && instCount > 0 ? ` · ${instCount} instant` : ""}</p>{!subscription && <p className="text-xl font-bold">{naira(total + instantFee)}</p>}</div>
          <button className="btn-primary" disabled={busy || count === 0} onClick={() => { setErr(null); setConfirming(true); }}>{subscription ? "Review garment count" : desk ? "Confirm the count" : "Send bill to customer"}</button>
        </div>
      </div>
      {confirming && <ConfirmCountModal lines={chosen} total={total} count={count} instantFee={instantFee} desk={desk} subscription={subscription} busy={busy} onCancel={() => setConfirming(false)} onOk={send} />}
    </div>
  );
}

export function ReopenButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <button className="btn-secondary" onClick={async () => { const r = await reopenBill(orderId); if (r.ok) router.refresh(); else setErr(r.message); }}>Withdraw bill to correct it</button>
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}

const FAIL: [string, string][] = [["no_answer", "Customer did not answer"], ["client_unavailable", "Customer is not around"], ["address_issue", "Cannot find the address"], ["refused", "Customer refused the delivery"]];

export function FailedDeliveryForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("no_answer");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button className="btn-secondary" onClick={() => setOpen(true)}>I could not deliver</button>;
  return (
    <div className="space-y-3 rounded-md border border-line p-4">
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <p className="text-sm text-ink-soft">Call the customer first. Only log this after you have tried.</p>
      <select aria-label="What happened" value={why} onChange={(e) => setWhy(e.target.value)} className="w-full rounded-md border border-line px-3 py-2 text-sm">{FAIL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Short note, for example: called twice" className="w-full rounded-md border border-line px-3 py-2 text-sm" />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); const r = await failedDelivery(orderId, why, note); setBusy(false); if (r.ok) router.refresh(); else setErr(r.message); }}>Log it</button>
        <button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

const PFAIL: [string, string][] = [["unreachable", "Customer is not picking up calls"], ["not_home", "Customer is not at the address"], ["address_issue", "Cannot find the address"], ["refused", "Customer no longer wants the pickup"]];

export function FailedPickupForm({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState("unreachable");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button className="btn-secondary" onClick={() => setOpen(true)}>I could not do this pickup</button>;
  return (
    <div className="space-y-3 rounded-md border border-line p-4">
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
      <p className="text-sm text-ink-soft">Call the customer and wait a few minutes first. Only log this after you have tried. The customer keeps their paid transport and the office sends another agent.</p>
      <select aria-label="What happened" value={why} onChange={(e) => setWhy(e.target.value)} className="w-full rounded-md border border-line px-3 py-2 text-sm">{PFAIL.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <input aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Short note, for example: called three times" className="w-full rounded-md border border-line px-3 py-2 text-sm" />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={busy} onClick={async () => { setBusy(true); const r = await failedPickup(orderId, why, note); setBusy(false); if (r.ok) router.push("/staff/jobs"); else setErr(r.message); }}>Log it</button>
        <button className="btn-secondary" onClick={() => setOpen(false)}>Back</button>
      </div>
    </div>
  );
}
