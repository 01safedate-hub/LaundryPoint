"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { addClient, cancelDraft, requestPickup, requestWithdrawal, saveDraft, setNextTarget, submitDraft, updateBank } from "@/app/agent/actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";

type R = { ok: boolean; message: string };
const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.message}</p> : null;
function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  const run = async (fn: () => Promise<R>, refresh = true) => { setBusy(true); setMsg(null); const r = await fn(); setBusy(false); setMsg(r); if (r.ok && refresh) router.refresh(); return r; };
  return { busy, msg, run };
}

export function TargetForm({ current, next, min, max, step }: { current: number; next: number | null; min: number; max: number; step: number }) {
  const { busy, msg, run } = useRun();
  const [v, setV] = useState(next ?? current);
  const opts: number[] = []; for (let u = min; u <= max; u += step) opts.push(u);
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => setNextTarget(v)); }}>
      <div><label htmlFor="nt" className={labelCls}>Any target for next round</label>
        <select id="nt" value={v} onChange={(e) => setV(Number(e.target.value))} className={inputCls}>{opts.map((u) => <option key={u} value={u}>{u.toLocaleString("en-NG")} clothes</option>)}</select></div>
      <button className="btn-secondary" disabled={busy || v === (next ?? current)}>Save</button>
      <div className="w-full"><Msg m={msg} /></div>
    </form>
  );
}

export function BankForm({ bank, number, name }: { bank: string; number: string; name: string }) {
  const { busy, msg, run } = useRun();
  const [b, setB] = useState(bank); const [n, setN] = useState(number); const [a, setA] = useState(name);
  return (
    <form className="grid gap-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void run(() => updateBank(b, n, a)); }}>
      <div><label htmlFor="bb" className={labelCls}>Bank</label><input id="bb" value={b} onChange={(e) => setB(e.target.value)} required maxLength={60} className={inputCls} /></div>
      <div><label htmlFor="bn" className={labelCls}>Account number</label><input id="bn" value={n} onChange={(e) => setN(e.target.value)} required inputMode="numeric" maxLength={10} className={inputCls} /></div>
      <div><label htmlFor="ba" className={labelCls}>Account name</label><input id="ba" value={a} onChange={(e) => setA(e.target.value)} required maxLength={80} className={inputCls} /></div>
      <div className="sm:col-span-3 flex flex-wrap items-center gap-3"><button className="btn-secondary" disabled={busy || (b === bank && n === number && a === name)}>Save bank details</button><Msg m={msg} /></div>
    </form>
  );
}

export function ReferralBox({ code }: { code: string }) {
  const link = `https://laundrypoint.app/a/${code}`;
  const [copied, setCopied] = useState(false);
  const text = `Earn money every week with LaundryPoint. Sign up as an agent with my link: ${link}`;
  return (
    <div className="space-y-2">
      <p className="rounded-md border border-line bg-white px-3 py-2 font-mono text-sm">laundrypoint.app/a/{code}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-secondary" onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); }}>{copied ? "Copied" : "Copy link"}</button>
        <a className="btn-secondary" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(text)}`}>Share on WhatsApp</a>
      </div>
    </div>
  );
}

export function WithdrawButton({ balance, min }: { balance: number; min: number }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="space-y-1">
      <button type="button" className="btn-primary" disabled={busy || balance < min}
        onClick={() => { if (window.confirm(`Withdraw ${naira(balance)} to your bank account?`)) void run(() => requestWithdrawal()); }}>Withdraw {naira(balance)}</button>
      {balance < min && <p className="text-xs text-ink-mute">You can withdraw from {naira(min)}.</p>}
      <Msg m={msg} />
    </div>
  );
}

export function AddClientForm() {
  const { busy, msg, run } = useRun();
  const [v, setV] = useState({ name: "", phone: "", email: "", wa: false });
  return (
    <form className="card space-y-3 p-5" onSubmit={async (e) => {
      e.preventDefault();
      const r = await run(() => addClient(v.name, v.phone, v.email, v.wa));
      if (r.ok) setV({ name: "", phone: "", email: "", wa: false });
    }}>
      <h2 className="text-lg font-semibold">Add a new client</h2>
      <p className="text-sm text-ink-soft">Enter all three details. You earn on this client&apos;s orders for one year, even if they later come to us directly. People who are already LaundryPoint customers cannot be added.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor="cn" className={labelCls}>Full name</label><input id="cn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={80} className={inputCls} /></div>
        <div><label htmlFor="cp" className={labelCls}>Phone</label><input id="cp" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} required inputMode="tel" className={inputCls} /></div>
        <div><label htmlFor="ce" className={labelCls}>Email</label><input id="ce" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} required maxLength={120} className={inputCls} /></div>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={v.wa} onChange={(e) => setV({ ...v, wa: e.target.checked })} className="mt-1" /><span>The client agrees to receive order updates on WhatsApp (optional).</span></label>
      <div className="flex flex-wrap items-center gap-3"><button className="btn-primary" disabled={busy}>{busy ? "Adding" : "Add client"}</button><Msg m={msg} /></div>
    </form>
  );
}

export type ItemOpt = { id: string; name: string; category: string; price_kobo: number; units: number };
export type ClientOpt = { id: string; name: string };

export function DraftEditor({ clients, items }: { clients: ClientOpt[]; items: ItemOpt[] }) {
  const router = useRouter();
  const [client, setClient] = useState(clients[0]?.id ?? "");
  const [lines, setLines] = useState<{ item_id: string; qty: number }[]>([]);
  const [pick, setPick] = useState("");
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const filtered = items.filter((i) => !q.trim() || `${i.name} ${i.category}`.toLowerCase().includes(q.trim().toLowerCase()));
  const pieces = lines.reduce((s, l) => s + l.qty, 0);
  const est = lines.reduce((s, l) => s + l.qty * (byId.get(l.item_id)?.price_kobo ?? 0), 0);
  if (clients.length === 0) return <p className="card p-5 text-sm">Add a client first under My clients.</p>;
  function add() { if (!pick || lines.some((l) => l.item_id === pick)) return; setLines([...lines, { item_id: pick, qty: 1 }]); setPick(""); }
  async function save(send: boolean) {
    setBusy(true); setMsg(null);
    const r = await saveDraft(null, client, lines, note);
    if (r.ok && send && r.id) {
      const s = await submitDraft(r.id); setBusy(false); setMsg(s);
      if (s.ok) { setLines([]); setNote(""); router.refresh(); }
      return;
    }
    setBusy(false); setMsg(r);
    if (r.ok) { setLines([]); setNote(""); router.refresh(); }
  }
  return (
    <section className="card space-y-4 p-5" aria-labelledby="newlist">
      <h2 id="newlist" className="text-lg font-semibold">New order list</h2>
      <div><label htmlFor="dc" className={labelCls}>Client</label><select id="dc" value={client} onChange={(e) => setClient(e.target.value)} className={inputCls}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div><label htmlFor="iq" className={labelCls}>Search items</label><input id="iq" value={q} onChange={(e) => setQ(e.target.value)} className={inputCls} placeholder="shirt, duvet, agbada" /></div>
        <div><label htmlFor="ip" className={labelCls}>Item</label><select id="ip" value={pick} onChange={(e) => setPick(e.target.value)} className={inputCls}><option value="">Choose an item</option>{filtered.map((i) => <option key={i.id} value={i.id}>{i.name} · {naira(i.price_kobo)}{i.units > 1 ? ` · counts as ${i.units}` : ""}</option>)}</select></div>
        <button type="button" className="btn-secondary" onClick={add} disabled={!pick}>Add</button>
      </div>
      {lines.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line">
          {lines.map((l, k) => { const it = byId.get(l.item_id); return (
            <li key={l.item_id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
              <span>{it?.name}</span>
              <span className="flex items-center gap-2">
                <input type="number" min={1} max={500} value={l.qty} aria-label={`${it?.name} quantity`} onChange={(e) => { const n = [...lines]; n[k] = { ...l, qty: Math.max(1, Math.min(500, Math.round(Number(e.target.value) || 1))) }; setLines(n); }} className="w-20 rounded-md border border-line px-2 py-1" />
                <span className="w-24 text-right">{naira(l.qty * (it?.price_kobo ?? 0))}</span>
                <button type="button" className="text-xs text-red-700 underline" onClick={() => setLines(lines.filter((x) => x.item_id !== l.item_id))}>Remove</button>
              </span>
            </li>); })}
        </ul>
      )}
      <p className="text-sm font-medium">{pieces} piece{pieces === 1 ? "" : "s"} · estimate {naira(est)}</p>
      <div><label htmlFor="dn" className={labelCls}>Note for the shop (optional)</label><input id="dn" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputCls} /></div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary" disabled={busy || lines.length === 0} onClick={() => void save(true)}>Send to the shop</button>
        <button type="button" className="btn-secondary" disabled={busy || lines.length === 0} onClick={() => void save(false)}>Save for later</button>
        <Msg m={msg} />
      </div>
      <p className="text-xs text-ink-mute">The shop counts the clothes when they arrive. If the count is different, the shop&apos;s count is used and you are told what changed.</p>
    </section>
  );
}

export function DraftActions({ id, status }: { id: string; status: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => void run(() => submitDraft(id))}>Send to the shop</button>}
      {(status === "draft" || status === "submitted") && <button type="button" className="text-sm text-red-700 underline" disabled={busy} onClick={() => { if (window.confirm("Remove this list?")) void run(() => cancelDraft(id)); }}>Remove</button>}
      <Msg m={msg} />
    </div>
  );
}

export function PickupForm({ pieces, min, address }: { pieces: number; min: number; address: string }) {
  const { busy, msg, run } = useRun();
  const [a, setA] = useState(address); const [n, setN] = useState("");
  return (
    <form className="card space-y-3 p-5" onSubmit={(e) => { e.preventDefault(); void run(() => requestPickup(a, n)); }}>
      <h2 className="text-lg font-semibold">Ask for a pickup</h2>
      <p className="text-sm text-ink-soft">You have <strong>{pieces}</strong> listed piece{pieces === 1 ? "" : "s"} waiting. You need at least {min} to ask for a pickup.</p>
      <div><label htmlFor="pa" className={labelCls}>Pickup address</label><input id="pa" value={a} onChange={(e) => setA(e.target.value)} required maxLength={300} className={inputCls} /></div>
      <div><label htmlFor="pnote" className={labelCls}>Note (optional)</label><input id="pnote" value={n} onChange={(e) => setN(e.target.value)} maxLength={300} className={inputCls} placeholder="Best time, landmark" /></div>
      <div className="flex flex-wrap items-center gap-3"><button className="btn-primary" disabled={busy || pieces < min}>Ask for a pickup</button><Msg m={msg} /></div>
    </form>
  );
}

/** One tap to pick a bigger (or smaller) target for the next round. Shows exactly what each target pays. */
export function UpgradeTarget({ tiers, current, next, mode, missPct }: { tiers: { units: number; kobo: number }[]; current: number; next: number | null; mode: string; missPct: number }) {
  const { busy, msg, run } = useRun();
  const chosen = next ?? current;
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-line rounded-lg border border-line">
        {tiers.map((t) => {
          const isNow = t.units === current; const isNext = next !== null && t.units === next;
          return (
            <li key={t.units} className={`flex flex-wrap items-center justify-between gap-2 p-3 text-sm ${t.units === chosen ? "bg-brand-tint" : ""}`}>
              <span><strong>{t.units.toLocaleString("en-NG")} clothes</strong> → earn <strong>{naira(t.kobo)}</strong>
                {isNow && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-xs text-white">This round</span>}
                {isNext && <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white">Next round</span>}</span>
              {t.units !== chosen && (
                <button type="button" className={t.units > current ? "btn-primary !px-3 !py-1.5" : "btn-secondary !px-3 !py-1.5"} disabled={busy}
                  onClick={() => { if (window.confirm(`Change your target to ${t.units} clothes from next round? If you miss it you earn only ${missPct}% of what your clients paid.`)) void run(() => setNextTarget(t.units)); }}>
                  {t.units > current ? "Upgrade" : "Lower"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-ink-mute">{mode === "dropoff" ? "Amounts are for drop-off." : "Amounts are for pickup."} A change starts next round (Monday). Want another number? Use the box below.</p>
      <Msg m={msg} />
    </div>
  );
}
