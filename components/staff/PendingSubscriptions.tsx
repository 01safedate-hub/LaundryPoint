"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cancelPendingSubscription, payPendingSubscription, type PendingSub } from "@/app/staff/(app)/subscribe-actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";

function Row({ s, points }: { s: PendingSub; points: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<"pay" | "cancel" | null>(null);
  const [mode, setMode] = useState<"cash" | "transfer" | "pos">("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <li className="space-y-3 p-4 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <span><strong>{s.customer ?? "Customer"}</strong>{s.phone ? ` · ${s.phone}` : ""}<span className="block text-ink-soft">{s.plan} · {s.billing_period.replace("_", " ")} · added {longDate(s.created_at)}{s.active ? " · plan already ON, payment owed" : s.by_desk ? " at the desk · plan off until paid" : " (started online, not finished)"}</span></span>
        <strong className="text-lg">{naira(Number(s.amount_kobo))}</strong>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-emerald-700" : "text-red-700"}>{msg.text}</p>}
      {!open && !msg?.ok && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary !px-3 !py-1.5" onClick={() => { setOpen("pay"); setNote(""); }}>Record payment</button>
          <button type="button" className="!px-3 !py-1.5 text-sm text-red-700 underline" onClick={() => { setOpen("cancel"); setNote(""); }}>Cancel</button>
        </div>
      )}
      {open === "pay" && (
        <form className="space-y-3 rounded-md border border-line bg-canvas p-3" onSubmit={async (e) => {
          e.preventDefault();
          if (!window.confirm(`Confirm you have received ${naira(Number(s.amount_kobo))} from ${s.customer ?? "the customer"}?${s.active ? "" : " The plan starts today."}`)) return;
          setBusy(true); setMsg(null);
          const r = await payPendingSubscription(s.id, mode, point, note);
          setBusy(false); setMsg({ ok: r.ok, text: r.message });
          if (r.ok) { setOpen(null); router.refresh(); }
        }}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How they paid">
            {(["cash", "transfer", "pos"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md border px-3 py-1.5 ${mode === m ? "border-brand bg-white font-semibold text-brand-dark" : "border-line bg-white"}`}>{m === "cash" ? "Cash" : m === "transfer" ? "Bank transfer" : "POS card"}</button>)}
          </div>
          <div><label htmlFor={`mp-${s.id}`} className={labelCls}>Money went into</label><select id={`mp-${s.id}`} value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {mode !== "cash" && <div><label htmlFor={`pn-${s.id}`} className={labelCls}>{mode === "transfer" ? "Sender name or transfer reference" : "POS receipt number"}</label><input id={`pn-${s.id}`} value={note} onChange={(e) => setNote(e.target.value)} minLength={3} maxLength={200} required className={inputCls} /></div>}
          <label className="flex items-start gap-2 font-medium"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="mt-1" /><span>The full {naira(Number(s.amount_kobo))} has reached us{mode === "transfer" ? " (I checked the bank alert)" : ""}.</span></label>
          <div className="flex gap-2"><button className="btn-primary" disabled={busy || !paid}>{busy ? "Saving" : s.active ? "Record payment" : "Record payment and start plan"}</button><button type="button" className="btn-secondary" onClick={() => setOpen(null)}>Back</button></div>
        </form>
      )}
      {open === "cancel" && (
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setMsg(null);
          const r = await cancelPendingSubscription(s.id, note);
          setBusy(false); setMsg({ ok: r.ok, text: r.message });
          if (r.ok) { setOpen(null); router.refresh(); }
        }}>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? (e.g. added by mistake)" aria-label="Reason for cancelling" maxLength={200} className={`${inputCls} min-w-0 flex-1`} />
          <button className="btn-secondary" disabled={busy || note.trim().length < 3}>Cancel plan</button>
          <button type="button" className="text-sm underline" onClick={() => setOpen(null)}>Back</button>
        </form>
      )}
    </li>
  );
}

export function PendingSubscriptions({ rows, points }: { rows: PendingSub[]; points: { id: string; name: string }[] }) {
  return (
    <section className="card overflow-hidden" aria-labelledby="waiting">
      <h2 id="waiting" className="border-b border-line p-4 text-lg font-semibold">Waiting for payment ({rows.length})</h2>
      {rows.length === 0 ? <p className="p-4 text-sm text-ink-soft">No plans waiting for payment.</p> : <ul className="divide-y divide-line">{rows.map((s) => <Row key={s.id} s={s} points={points} />)}</ul>}
    </section>
  );
}
