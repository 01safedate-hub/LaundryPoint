import { ItemForm, PurchaseButtons, PurchaseForm, StainPriceForm } from "@/components/ops/InventoryForms";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { stainPrices } from "@/lib/extras";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { requireRole } from "@/lib/roles";

export const metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

const GROUPS = ["Detergent", "Liquid soap", "Fabric softener", "Stain remover"];

type Batch = { id: string; quantity: string | null; cost_kobo: number; bought_on: string; finished_at: string | null; expense_status: string | null; uses: number; free_uses: number; money_kobo: number; unpaid_kobo: number; orders_washed: number };
type Item = { id: string; group: string; name: string; description: string | null; charged: boolean; photos: string[]; batches: Batch[] };
type Overview = { prices: unknown; flagged_without_charge: number; items: Item[] };

function Result({ item, b }: { item: Item; b: Batch }) {
  if (!item.charged) {
    return <p className="text-sm text-ink-soft">{b.orders_washed} {b.orders_washed === 1 ? "order" : "orders"} washed since it was bought{b.orders_washed > 0 ? `, about ${naira(Math.round(b.cost_kobo / b.orders_washed))} per order` : ""}.</p>;
  }
  const profit = b.money_kobo - b.cost_kobo;
  return (
    <div className="space-y-1 text-sm">
      <p className="text-ink-soft">Used {b.uses} {b.uses === 1 ? "time" : "times"} · {naira(b.money_kobo)} collected · {naira(b.cost_kobo)} spent{b.unpaid_kobo > 0 ? ` · ${naira(b.unpaid_kobo)} not yet paid by customers` : ""}</p>
      {profit > 0 ? (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-900">Good job: you made {naira(profit)} profit from selling {item.name}.</p>
      ) : (
        <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-950">No profit {b.finished_at ? "was made" : "yet"} from {item.name} at this price.{b.finished_at || b.uses > 0 ? " We recommend raising the charge per use, and check it is not being used for clients for free." : ""}</p>
      )}
      {b.free_uses > 0 && <p className="font-medium text-red-700">Used free of charge {b.free_uses} {b.free_uses === 1 ? "time" : "times"}. Check the reason on those orders.</p>}
    </div>
  );
}

export default async function InventoryPage() {
  const { supabase, roles } = await requireRole(["secretary", "admin", "super_admin"]);
  const boss = roles.includes("super_admin");
  const [{ data, error }, { data: points }] = await Promise.all([
    supabase.rpc("inventory_overview"),
    supabase.from("money_points").select("id,name").eq("active", true).neq("kind", "online").order("name"),
  ]);
  if (error || !data) return <p className="card p-5 text-sm">We could not load the inventory. Please refresh.</p>;
  const view = data as unknown as Overview;
  const groups = [...new Set([...GROUPS, ...view.items.map((i) => i.group)])];
  const paths = view.items.flatMap((i) => i.photos);
  const { data: signed } = paths.length ? await supabase.storage.from("inventory-photos").createSignedUrls(paths, 3600) : { data: [] };
  const url = new Map((signed ?? []).map((s) => [s.path ?? "", s.signedUrl]));
  const prices = stainPrices({ stain: view.prices });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Inventory</h1>
        <p className="mt-1 text-sm text-ink-soft">Record what was bought here only, not again under expenses. A purchase must be marked Finished before the next one is added.</p>
      </div>
      {view.flagged_without_charge > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">{view.flagged_without_charge} {view.flagged_without_charge === 1 ? "order has" : "orders have"} a stain photo but no stain charge. Check they were not treated for free.</p>}

      <details className="card p-5" open={view.items.length === 0}>
        <summary className="cursor-pointer text-lg font-semibold">Add a new item</summary>
        <div className="mt-3"><ItemForm groups={groups} /></div>
      </details>

      {groups.filter((g) => view.items.some((i) => i.group === g)).map((g) => (
        <section key={g} className="space-y-3">
          <h2 className="text-lg font-semibold">{g}</h2>
          {view.items.filter((i) => i.group === g).map((item) => {
            const open = item.batches.find((b) => !b.finished_at);
            const past = item.batches.filter((b) => b.finished_at);
            return (
              <article key={item.id} className="card space-y-3 p-5">
                <div>
                  <h3 className="font-semibold">{item.name}</h3>
                  {item.description && <p className="text-sm text-ink-soft">{item.description}</p>}
                </div>
                {item.photos.length > 0 && (
                  <div className="flex flex-wrap gap-2">{item.photos.map((p) => url.get(p) && <a key={p} href={url.get(p)!} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url.get(p)!} alt={item.name} className="h-20 w-20 rounded-md border border-line object-cover" /></a>)}</div>
                )}
                {open ? (
                  <div className="space-y-3 border-t border-line pt-3">
                    <p className="text-sm font-medium">In use: bought {longDate(open.bought_on)}{open.quantity ? ` · ${open.quantity}` : ""} · {naira(open.cost_kobo)} {open.expense_status && <StatusBadge status={open.expense_status} />}</p>
                    <Result item={item} b={open} />
                    <PurchaseButtons batch={open.id} canCancel={boss && open.uses === 0} />
                  </div>
                ) : (
                  <details className="border-t border-line pt-3">
                    <summary className="cursor-pointer text-sm font-semibold">Out of stock. Add a purchase</summary>
                    <div className="mt-3"><PurchaseForm item={item.id} points={points ?? []} today={today} /></div>
                  </details>
                )}
                {past.length > 0 && (
                  <details className="border-t border-line pt-3">
                    <summary className="cursor-pointer text-sm font-semibold">Finished purchases ({past.length})</summary>
                    <ul className="mt-3 space-y-4">{past.map((b) => (
                      <li key={b.id} className="space-y-2">
                        <p className="text-sm font-medium">Bought {longDate(b.bought_on)}{b.quantity ? ` · ${b.quantity}` : ""} · {naira(b.cost_kobo)} {b.expense_status && b.expense_status !== "approved" && <StatusBadge status={b.expense_status} />}</p>
                        <Result item={item} b={b} />
                      </li>))}</ul>
                  </details>
                )}
                <details className="border-t border-line pt-3">
                  <summary className="cursor-pointer text-sm font-semibold">Edit item or add photos</summary>
                  <div className="mt-3"><ItemForm groups={groups} item={item} /></div>
                </details>
              </article>
            );
          })}
        </section>
      ))}

      {boss && (
        <details className="card p-5">
          <summary className="cursor-pointer text-lg font-semibold">Stain removal prices</summary>
          <div className="mt-3"><StainPriceForm prices={prices} /></div>
        </details>
      )}
    </div>
  );
}
