import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { PriceImages, type PriceExtras, type PriceItem } from "@/components/agent/PriceImages";

export const metadata = { title: "Prices" };

export default async function AgentPrices() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data }, { data: prof }, { data: pub }] = await Promise.all([
    supabase.rpc("price_list"),
    user ? supabase.from("profiles").select("full_name,phone").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.rpc("public_price_list"),
  ]);
  const extras = pub as unknown as PriceExtras;
  const pl = data as unknown as { promo: boolean; updated_at: string | null; items: PriceItem[] } | null;
  if (!pl) return <p className="card p-5 text-sm">Prices show here once your partner account is approved.</p>;
  const groups = new Map<string, PriceItem[]>();
  for (const it of pl.items) { const c = it.category ?? "Other"; groups.set(c, [...(groups.get(c) ?? []), it]); }
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Prices</h1>
        <p className="mt-1 text-sm text-ink-soft">Always quote clients these prices: never add your own fee. This page updates by itself when prices change, and we email you too.{pl.updated_at ? ` Last change: ${longDate(pl.updated_at)}.` : ""}</p>
        {pl.promo && <p className="mt-2 inline-block rounded-full bg-yellow-300 px-3 py-1 text-sm font-bold text-orange-950">Promo prices are on now</p>}
      </div>

      <section className="card space-y-3 p-6" aria-labelledby="img">
        <h2 id="img" className="text-lg font-semibold">Images to share and print</h2>
        <p className="text-sm text-ink-soft">These images carry your name and phone number, so people call you. Download them, post on your WhatsApp status and groups, or print them.</p>
        <PriceImages items={pl.items} promo={pl.promo} extras={extras} agentName={prof?.full_name ?? "LaundryPoint"} agentPhone={prof?.phone ?? null} />
      </section>

      <section className="card overflow-hidden" aria-labelledby="all">
        <h2 id="all" className="border-b border-line p-4 text-lg font-semibold">All prices</h2>
        {[...groups.entries()].map(([cat, rows]) => (
          <div key={cat}>
            <p className="bg-canvas px-4 py-2 text-xs font-semibold uppercase tracking-wide text-ink-mute">{cat}</p>
            <ul className="divide-y divide-line">{rows.map((it) => (
              <li key={it.id} className="flex justify-between gap-2 px-4 py-2 text-sm">
                <span>{it.name}{it.units > 1 && <span className="ml-1 text-xs text-ink-mute">(counts as {it.units})</span>}</span>
                <span>{pl.promo && it.normal_kobo && it.normal_kobo > it.price_kobo && <s className="mr-2 text-ink-mute">{naira(it.normal_kobo)}</s>}<strong>{naira(it.price_kobo)}</strong></span>
              </li>))}</ul>
          </div>
        ))}
      </section>
    </>
  );
}
