import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { PriceCalculator } from "@/components/staff/PriceCalculator";
import type { PriceItem } from "@/components/agent/PriceImages";

export const metadata = { title: "Prices and calculator" };
export const dynamic = "force-dynamic";

export default async function StaffPricesPage() {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent", "cashier", "secretary", "admin", "super_admin"]);
  const { data } = await supabase.rpc("price_list");
  const pl = data as unknown as { promo: boolean; items: PriceItem[] } | null;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Prices and calculator</h1>
        <p className="mt-1 text-sm text-ink-soft">Search any item to see its price, and add items to tell a client what their clothes will cost.</p>
      </div>
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="font-semibold">How to bring in a client</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Tell them the price using this calculator.</li>
          <li>The client brings the clothes to the hub (or you bring them together). the secretary counts them and takes payment there.</li>
          <li><strong>The client must give the secretary your name</strong> so they are recorded as your client. If they do not, the clothes will not count for you.</li>
        </ol>
      </div>
      <Link href="/price-list" className="btn-secondary inline-block">Download price pictures</Link>
      {pl ? <PriceCalculator items={pl.items} promo={pl.promo} /> : <p className="card p-5 text-sm">Prices could not be loaded. Please refresh.</p>}
    </div>
  );
}
