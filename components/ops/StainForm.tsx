"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addStainCharge, removeStainCharge } from "@/app/staff/(app)/stain-actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";
import { STAIN_LEVELS, type StainLevel } from "@/lib/extras";

export function RemoveStain({ orderId, id }: { orderId: string; id: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  return (
    <>
      <button type="button" className="text-xs font-medium text-red-700 underline" onClick={async () => {
        if (!window.confirm("Remove this stain charge?")) return;
        const r = await removeStainCharge(orderId, id);
        if (r.ok) router.refresh(); else setMsg(r.message);
      }}>Remove</button>
      {msg && <span role="alert" className="block text-xs text-red-700">{msg}</span>}
    </>
  );
}

export function StainForm({ orderId, lines, points, payNow, prices, chemicals }: { prices: Record<StainLevel, number>; chemicals: { id: string; name: string }[]; orderId: string; lines: { id: string; name: string; qty: number }[]; points: { id: string; name: string }[]; payNow: boolean }) {
  const router = useRouter();
  const [item, setItem] = useState("");
  const [level, setLevel] = useState<StainLevel>("single");
  const std = prices[level];
  const [chemical, setChemical] = useState("");
  const [amount, setAmount] = useState(String(std / 100));
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const kobo = Math.round(Number(amount.replace(/[^0-9.]/g, "")) * 100);
  const less = Number.isFinite(kobo) && kobo < std;
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      if (payNow && kobo > 0 && !window.confirm(`Confirm ${naira(kobo)} (${mode}) has been received?`)) return;
      setBusy(true); setMsg(null);
      const r = await addStainCharge({ orderId, itemId: item, level, chargedKobo: kobo, reason: less ? reason : "", ...(chemical ? { chemical } : {}), ...(payNow && kobo > 0 ? { mode, moneyPoint: point, refNote: ref } : {}) });
      setBusy(false); setMsg({ ok: r.ok, text: r.message });
      if (r.ok) { setItem(""); setReason(""); setRef(""); router.refresh(); }
    }}>
      <div><label htmlFor="st-item" className={labelCls}>Which item is stained?</label>
        <select id="st-item" required value={item} onChange={(e) => setItem(e.target.value)} className={inputCls}>
          <option value="">Choose an item</option>
          {lines.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.qty})</option>)}
        </select></div>
      <fieldset className="space-y-2"><legend className={labelCls}>How bad is the stain?</legend>
        {STAIN_LEVELS.map((l) => (
          <label key={l.id} className={`flex cursor-pointer gap-2 rounded-md border p-2 text-sm ${level === l.id ? "border-brand bg-brand-tint text-brand-dark" : "border-line"}`}>
            <input type="radio" name="level" checked={level === l.id} onChange={() => { setLevel(l.id); setAmount(String(prices[l.id] / 100)); setReason(""); }} />
            <span><strong>{l.label} · {naira(prices[l.id])}</strong><span className="block text-xs">{l.help}</span></span>
          </label>))}
      </fieldset>
      <div><label htmlFor="st-amt" className={labelCls}>Amount the customer pays for it (₦)</label><input id="st-amt" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} /></div>
      {less && <div><label htmlFor="st-why" className={labelCls}>Why less than {naira(std)}?</label><input id="st-why" required minLength={5} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></div>}
      {chemicals.length > 0 && (
        <div><label htmlFor="st-chem" className={labelCls}>Which stain remover was used?</label>
          <select id="st-chem" required value={chemical} onChange={(e) => setChemical(e.target.value)} className={inputCls}>
            <option value="">Choose one</option>
            {chemicals.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
      )}
      {payNow && kobo > 0 && (
        <div className="space-y-2 rounded-md border border-line p-3">
          <p className="text-sm">The bill is already settled, so record this money now.</p>
          <div><label htmlFor="st-mode" className={labelCls}>How they paid</label><select id="st-mode" value={mode} onChange={(e) => setMode(e.target.value)} className={inputCls}><option value="cash">Cash</option><option value="transfer">Bank transfer</option><option value="pos">POS card</option></select></div>
          <div><label htmlFor="st-mp" className={labelCls}>Money went into</label><select id="st-mp" value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {mode !== "cash" && <div><label htmlFor="st-ref" className={labelCls}>Sender name, reference or receipt number</label><input id="st-ref" required minLength={3} value={ref} onChange={(e) => setRef(e.target.value)} className={inputCls} /></div>}
        </div>
      )}
      <button className="btn-secondary" disabled={busy || !item}>{busy ? "Saving" : "Add stain charge"}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </form>
  );
}
