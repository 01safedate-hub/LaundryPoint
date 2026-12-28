import type { Metadata } from "next";
import Link from "next/link";
import { PriceImages, type PriceExtras, type PriceItem } from "@/components/agent/PriceImages";
import { createPublicClient } from "@/lib/supabase/public";

export const metadata: Metadata = { title: "Price list", description: "Download the latest LaundryPoint laundry prices as a picture.", alternates: { canonical: "/price-list" } };
export const dynamic = "force-dynamic";

export default async function PriceListPage() {
  const { data } = await createPublicClient().rpc("public_price_list");
  const pl = data as unknown as (PriceExtras & { promo: boolean; phone: string | null; items: PriceItem[] }) | null;
  return (
    <main id="main" className="container-page mx-auto max-w-4xl space-y-6 py-8">
      <div>
        <Link href="/" className="text-sm font-medium text-brand-dark underline">Back to LaundryPoint</Link>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Download our prices</h1>
        <p className="mt-1 text-sm text-ink-soft">These pictures are made from today&apos;s prices each time you open this page.</p>
      </div>
      {pl ? <PriceImages items={pl.items} promo={pl.promo} extras={{ packaging_kobo: pl.packaging_kobo, stain: pl.stain }} agentPhone={pl.phone} />
        : <p className="card p-5 text-sm">Prices could not be loaded. Please refresh.</p>}
    </main>
  );
}
