import { requireRole } from "@/lib/roles";
import { ListSearch } from "@/components/admin/ListSearch";
import { PromoRow, PromoSwitch, type PromoItem } from "@/components/admin/PromoManager";

export const metadata = { title: "Promo prices" };
export const dynamic = "force-dynamic";

export default async function PromoPage() {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const [{ data: cats }, { data: items }, { data: setting }] = await Promise.all([
    supabase.from("item_categories").select("id,name,sort_order").order("sort_order").order("name"),
    supabase.from("items").select("id,category_id,name,active,price_kobo,normal_price_kobo,promo_price_kobo,units,sort_order").order("sort_order").order("name"),
    supabase.from("settings").select("value").eq("key", "promo").maybeSingle(),
  ]);
  const active = Boolean((setting?.value as { active?: boolean } | null)?.active);
  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const rows: PromoItem[] = (items ?? []).map((i) => ({
    id: i.id, name: i.name, category: catName.get(i.category_id) ?? "", active: !!i.active, price_kobo: Number(i.price_kobo),
    normal_price_kobo: Number(i.normal_price_kobo), promo_price_kobo: i.promo_price_kobo == null ? null : Number(i.promo_price_kobo), units: Number(i.units ?? 1),
  }));
  const onPromo = rows.filter((r) => r.active && r.promo_price_kobo != null).length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Promo prices</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Every item has a normal price. Items on promo also have a promo price. Use the switch to charge promo prices or go back to normal prices
          in one step. Changes apply to new orders only. Units are how many pieces an item counts as towards agent targets (big items count as 2).
        </p>
      </div>
      <PromoSwitch active={active} onPromo={onPromo} />
      <ListSearch label="Search items" placeholder="Search items or categories, e.g. agbada, duvet">
        {(cats ?? []).map((c) => {
          const list = rows.filter((r) => r.category === c.name);
          if (list.length === 0) return null;
          return (
            <section key={c.id} data-search-group={c.name} className="card p-5">
              <h2 className="text-lg font-semibold">{c.name}</h2>
              <ul className="mt-2 divide-y divide-line">{list.map((r) => <PromoRow key={r.id} item={r} />)}</ul>
            </section>
          );
        })}
      </ListSearch>
    </div>
  );
}
