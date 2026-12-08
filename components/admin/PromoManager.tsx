"use client";

import { useState } from "react";
import { saveItemPrices, setPromo } from "@/app/admin/promo-actions";
import { naira } from "@/lib/format";
import { toKobo } from "@/lib/money";

type R = { ok: boolean; message: string };
export type PromoItem = { id: string; name: string; category: string; active: boolean; price_kobo: number; normal_price_kobo: number; promo_price_kobo: number | null; units: number };

const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`rounded-md border p-2 text-sm ${m.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>{m.message}</p> : null;

/** The one switch: ON charges promo prices where an item has one; OFF charges every item its normal price. */
export function PromoSwitch({ active, onPromo }: { active: boolean; onPromo: number }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  async function flip() {
    const next = !active;
    if (!window.confirm(next
      ? `Turn promo prices ON? ${onPromo} item${onPromo === 1 ? "" : "s"} will charge their promo price on new orders.`
      : "Turn promo prices OFF? Every item goes back to its normal price on new orders. Orders already counted keep their prices.")) return;
    setBusy(true); setMsg(null);
    setMsg(await setPromo(next));
    setBusy(false);
  }
  return (
    <section aria-label="Promo switch" className={`card space-y-3 p-5 ${active ? "border-brand" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Promo prices are {active ? "ON" : "OFF"}</h2>
          <p className="text-sm text-ink-soft">{active
            ? `${onPromo} item${onPromo === 1 ? " is" : "s are"} charging the promo price. Every other item charges its normal price.`
            : "Every item charges its normal price. Turning the promo on charges the promo prices below again."}</p>
        </div>
        <button type="button" onClick={flip} disabled={busy} aria-pressed={active} className={active ? "btn-secondary" : "btn-primary"}>
          {busy ? "Saving" : active ? "Turn promo OFF" : "Turn promo ON"}
        </button>
      </div>
      <Msg m={msg} />
    </section>
  );
}

export function PromoRow({ item }: { item: PromoItem }) {
  const [n, setN] = useState(String(item.normal_price_kobo / 100));
  const [p, setP] = useState(item.promo_price_kobo == null ? "" : String(item.promo_price_kobo / 100));
  const [u, setU] = useState(String(item.units));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  const normal = n.trim() === "0" ? 0 : toKobo(n);
  const promo = p.trim() === "" ? null : toKobo(p);
  const units = Number(u);
  const dirty = normal !== item.normal_price_kobo || promo !== item.promo_price_kobo || units !== item.units;
  const valid = normal != null && (p.trim() === "" || (promo != null && promo > 0 && promo <= normal)) && Number.isInteger(units) && units >= 1 && units <= 5;
  return (
    <li data-search={`${item.name} ${item.category}`} className="grid gap-2 py-2 sm:grid-cols-[1fr_7rem_7rem_5rem_7rem_auto] sm:items-center">
      <span className={`text-sm ${item.active ? "" : "text-ink-mute line-through"}`}>{item.name}{!item.active && " (off sale)"}</span>
      <label className="text-xs text-ink-mute">Normal ₦
        <input value={n} onChange={(e) => setN(e.target.value)} inputMode="decimal" aria-label={`${item.name} normal price in naira`} className="mt-0.5 w-full rounded-md border border-line px-2 py-1.5 text-sm text-ink" />
      </label>
      <label className="text-xs text-ink-mute">Promo ₦
        <input value={p} onChange={(e) => setP(e.target.value)} inputMode="decimal" placeholder="None" aria-label={`${item.name} promo price in naira, empty for no promo`} className="mt-0.5 w-full rounded-md border border-line px-2 py-1.5 text-sm text-ink" />
      </label>
      <label className="text-xs text-ink-mute">Units
        <select value={u} onChange={(e) => setU(e.target.value)} aria-label={`${item.name} units towards agent targets`} className="mt-0.5 w-full rounded-md border border-line px-2 py-1.5 text-sm text-ink">
          {[1, 2, 3, 4, 5].map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <span className="text-xs text-ink-mute">Charging now<br /><strong className="text-sm text-ink">{naira(item.price_kobo)}</strong></span>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy || !dirty || !valid}
          onClick={async () => { setBusy(true); setMsg(null); setMsg(await saveItemPrices(item.id, normal!, promo, units)); setBusy(false); }}>Save</button>
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.message}</span>}
      </div>
    </li>
  );
}
