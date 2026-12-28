"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addPurchase, cancelPurchase, finishPurchase, saveItem, saveStainPrices } from "@/app/staff/(app)/inventory/actions";
import { DuplicateWarning, type ExpenseMatch } from "@/components/ops/DuplicateWarning";
import { inputCls, labelCls } from "@/components/admin/ui";
import { PHOTO_PROBLEM, compressImage, extFor } from "@/lib/compress-image";
import { createClient } from "@/lib/supabase/client";

type Msg = { ok: boolean; message: string } | null;
const Note = ({ msg }: { msg: Msg }) => (msg ? <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.message}</p> : null);
const kobo = (v: string) => Math.round(Number(v.replace(/[^0-9.]/g, "")) * 100);

function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const run = async (fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fn();
      setMsg(r);
      if (r.ok) router.refresh();
      return r.ok;
    } catch (e) {
      setMsg({ ok: false, message: e instanceof Error ? e.message : "Something went wrong. Please try again." });
      return false;
    } finally { setBusy(false); }
  };
  return { busy, msg, run };
}

export function ItemForm({ groups, item }: { groups: string[]; item?: { id: string; group: string; name: string; description: string | null; charged: boolean } }) {
  const { busy, msg, run } = useRun();
  const [group, setGroup] = useState(item?.group ?? "");
  const [name, setName] = useState(item?.name ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [charged, setCharged] = useState(item?.charged ?? false);
  const [files, setFiles] = useState<File[]>([]);
  const [key, setKey] = useState(0);
  const uid = item?.id ?? "new";
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      const ok = await run(async () => {
        const supabase = createClient();
        const photos: string[] = [];
        for (const f of files.slice(0, 3)) {
          let body: Blob;
          try { body = await compressImage(f); } catch { throw new Error(PHOTO_PROBLEM); }
          const path = `${crypto.randomUUID()}.${extFor(body)}`;
          const { error } = await supabase.storage.from("inventory-photos").upload(path, body, { contentType: body.type, upsert: false });
          if (error) throw new Error("The photo did not upload. Check your connection and try again.");
          photos.push(path);
        }
        return saveItem({ id: item?.id ?? null, group, name, description, charged, photos });
      });
      if (ok) { setFiles([]); setKey((k) => k + 1); if (!item) { setName(""); setDescription(""); setCharged(false); } }
    }}>
      <div><label htmlFor={`g-${uid}`} className={labelCls}>Group</label>
        <input id={`g-${uid}`} list="inv-groups" required minLength={2} maxLength={60} value={group} onChange={(e) => { setGroup(e.target.value); if (!item) setCharged(e.target.value === "Stain remover"); }} placeholder="e.g. Stain remover" className={inputCls} />
        <datalist id="inv-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist></div>
      <div><label htmlFor={`n-${uid}`} className={labelCls}>Name</label><input id={`n-${uid}`} required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Oil stain remover" className={inputCls} /></div>
      <div><label htmlFor={`d-${uid}`} className={labelCls}>Description</label><textarea id={`d-${uid}`} maxLength={500} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inputCls} /></div>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={charged} onChange={(e) => setCharged(e.target.checked)} /><span>Customers are charged when we use it (stain removers)</span></label>
      <div><label htmlFor={`p-${uid}`} className={labelCls}>{item ? "Add photos" : "Photos"} (up to 3)</label><input key={key} id={`p-${uid}`} type="file" accept="image/*" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-1 block w-full text-sm" /></div>
      <button className="btn-secondary" disabled={busy}>{busy ? "Saving" : item ? "Save changes" : "Add item"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function PurchaseForm({ item, points, today }: { item: string; points: { id: string; name: string }[]; today: string }) {
  const { busy, msg, run } = useRun();
  const [quantity, setQuantity] = useState("");
  const [cost, setCost] = useState("");
  const [date, setDate] = useState(today);
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [matches, setMatches] = useState<ExpenseMatch[]>([]);
  const [why, setWhy] = useState("");
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault();
      if (!window.confirm(`Save a purchase of ₦${(kobo(cost) / 100).toLocaleString()}? It is also recorded as a company expense.`)) return;
      await run(async () => {
        const r = await addPurchase({ item, quantity, costKobo: kobo(cost), boughtOn: date, moneyPoint: point, ...(why.trim().length >= 5 ? { notDuplicate: why.trim() } : {}) });
        setMatches(r.matches ?? []);
        return r;
      });
    }}>
      <div><label htmlFor={`q-${item}`} className={labelCls}>Size or quantity</label><input id={`q-${item}`} maxLength={40} value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="e.g. 5 litres" className={inputCls} /></div>
      <div><label htmlFor={`c-${item}`} className={labelCls}>Price it was bought (₦)</label><input id={`c-${item}`} inputMode="decimal" required value={cost} onChange={(e) => setCost(e.target.value)} className={inputCls} /></div>
      <div><label htmlFor={`dt-${item}`} className={labelCls}>Date bought</label><input id={`dt-${item}`} type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} /></div>
      <div><label htmlFor={`m-${item}`} className={labelCls}>Money came from</label><select id={`m-${item}`} value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
      {matches.length > 0 && <DuplicateWarning matches={matches} kobo={kobo(cost)} reason={why} onReason={setWhy} />}
      <button className="btn-secondary" disabled={busy}>{busy ? "Saving" : "Save purchase"}</button>
      <Note msg={msg} />
    </form>
  );
}

export function PurchaseButtons({ batch, canCancel }: { batch: string; canCancel: boolean }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => { if (window.confirm("Is this purchase completely used up?")) run(() => finishPurchase(batch)); }}>Finished</button>
        {canCancel && <button type="button" className="text-sm font-medium text-red-700 underline" disabled={busy} onClick={() => { if (window.confirm("Cancel this purchase? Its expense is voided too.")) run(() => cancelPurchase(batch)); }}>Cancel purchase (entered by mistake)</button>}
      </div>
      <Note msg={msg} />
    </div>
  );
}

export function StainPriceForm({ prices }: { prices: { single: number; multiple: number; extreme: number } }) {
  const { busy, msg, run } = useRun();
  const [v, setV] = useState({ single: String(prices.single / 100), multiple: String(prices.multiple / 100), extreme: String(prices.extreme / 100) });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => saveStainPrices(kobo(v.single), kobo(v.multiple), kobo(v.extreme))); }}>
      {([["single", "Single spot"], ["multiple", "Multiple spots"], ["extreme", "Extreme stain"]] as const).map(([k, label]) => (
        <div key={k}><label htmlFor={`sp-${k}`} className={labelCls}>{label} (₦)</label><input id={`sp-${k}`} inputMode="decimal" required value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={inputCls} /></div>
      ))}
      <button className="btn-secondary" disabled={busy}>{busy ? "Saving" : "Save prices"}</button>
      <Note msg={msg} />
    </form>
  );
}
