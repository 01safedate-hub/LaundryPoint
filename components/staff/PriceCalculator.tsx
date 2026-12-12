"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, Search, X } from "lucide-react";
import type { PriceItem } from "@/components/agent/PriceImages";

const n = (k: number) => "₦" + Math.round(k / 100).toLocaleString("en-NG");

/** A price list with search, and a calculator to tell a client what their clothes will cost. Nothing here is saved or sent. */
export function PriceCalculator({ items, promo }: { items: PriceItem[]; promo: boolean }) {
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? items.filter((i) => i.name.toLowerCase().includes(t) || (i.category ?? "").toLowerCase().includes(t)) : items;
    return [...list].sort((a, b) => a.popular - b.popular || a.name.localeCompare(b.name));
  }, [q, items]);
  const picked = items.filter((i) => (qty[i.id] ?? 0) > 0);
  const total = picked.reduce((s, i) => s + i.price_kobo * (qty[i.id] ?? 0), 0);
  const pieces = picked.reduce((s, i) => s + (qty[i.id] ?? 0), 0);
  const units = picked.reduce((s, i) => s + (qty[i.id] ?? 0) * (i.units || 1), 0);
  const set = (id: string, v: number) => setQty((m) => ({ ...m, [id]: Math.max(0, Math.min(500, v)) }));

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-10 space-y-2 rounded-xl border border-brand/40 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">Estimate for your client</p>
            <p className="text-3xl font-bold">{n(total)}</p>
            <p className="text-xs text-ink-mute">{pieces} piece{pieces === 1 ? "" : "s"}{units !== pieces ? ` · counts as ${units} toward your target` : ""}</p></div>
          {picked.length > 0 && <button type="button" className="btn-secondary !px-3 !py-1.5" onClick={() => setQty({})}>Clear</button>}
        </div>
        {picked.length > 0 && (
          <ul className="max-h-32 space-y-0.5 overflow-y-auto text-sm">
            {picked.map((i) => <li key={i.id} className="flex justify-between gap-2"><span>{qty[i.id]} × {i.name}</span><span>{n(i.price_kobo * (qty[i.id] ?? 0))}</span></li>)}
          </ul>
        )}
        <p className="text-xs text-amber-800">This is only a calculator. It does not create an order. The client brings the clothes to the hub, where they are counted and paid for.</p>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-mute" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an item, e.g. agbada, duvet, shirt" aria-label="Search items"
          className="w-full rounded-md border border-line py-2 pl-9 pr-9 text-sm" />
        {q && <button type="button" onClick={() => setQ("")} className="absolute right-2 top-2 text-ink-mute" aria-label="Clear search"><X className="h-4 w-4" /></button>}
      </div>
      {promo && <p className="text-sm font-semibold text-orange-700">Promo prices are on now.</p>}

      <ul className="card divide-y divide-line">
        {shown.map((i) => {
          const v = qty[i.id] ?? 0;
          return (
            <li key={i.id} className="flex items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{i.name}{i.units > 1 && <span className="ml-1 text-xs text-ink-mute">(counts as {i.units})</span>}</p>
                <p className="text-xs text-ink-mute">{i.category ?? ""}</p>
              </div>
              <p className="text-right">{promo && i.normal_kobo && i.normal_kobo > i.price_kobo && <s className="mr-1 text-xs text-ink-mute">{n(i.normal_kobo)}</s>}<strong>{n(i.price_kobo)}</strong></p>
              <div className="flex items-center gap-1">
                <button type="button" aria-label={`One less ${i.name}`} disabled={v === 0} onClick={() => set(i.id, v - 1)} className="rounded-md border border-line p-1.5 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
                <span className="w-7 text-center font-semibold tabular-nums" aria-live="polite">{v}</span>
                <button type="button" aria-label={`One more ${i.name}`} onClick={() => set(i.id, v + 1)} className="rounded-md border border-line p-1.5"><Plus className="h-4 w-4" /></button>
              </div>
            </li>
          );
        })}
        {shown.length === 0 && <li className="p-4 text-sm text-ink-soft">No item matches &quot;{q}&quot;.</li>}
      </ul>
    </div>
  );
}
