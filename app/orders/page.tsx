import Link from "next/link";
import { CustomerSidebar } from "@/components/customer/CustomerSidebar";
import { requireUser } from "@/lib/roles";
import { STATUS_LABEL } from "@/lib/orders";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";

export const metadata = { title: "My orders" };
export const dynamic = "force-dynamic";
const DONE = ["delivered", "closed", "cancelled"];

export default async function OrdersPage() {
  const { supabase, user } = await requireUser("/orders");
  const { data } = await supabase.from("orders").select("id,order_no,status,created_at,items_total_kobo,extras_kobo,pickup_fare_kobo,source,subscription_pickup_id").eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
  return (
    <main id="main" className="min-h-screen w-full bg-canvas">
      <CustomerSidebar />
      <div className="container-page mx-auto max-w-4xl space-y-6 py-6 sm:py-8">
      <div className="flex items-center justify-between gap-4"><h1 className="text-3xl font-bold tracking-tight">My orders</h1><Link href="/request?new=1" className="btn-primary shrink-0">Book a pickup</Link></div>
      {[{ title: "In progress", rows: (data ?? []).filter((o) => !DONE.includes(o.status)) }, { title: "Past orders", rows: (data ?? []).filter((o) => DONE.includes(o.status)) }].map((g) => g.rows.length > 0 && (
        <section key={g.title} className="space-y-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-ink-mute">{g.title}</h2>
          <div className="card divide-y divide-line">
            {g.rows.map((o) => (
              <Link key={o.id} href={`/orders/${o.id}`} className="flex flex-wrap items-center justify-between gap-2 p-4 hover:bg-canvas">
                <div><p className="font-medium">Order #{o.order_no}</p><p className="text-sm text-ink-soft">{STATUS_LABEL[o.status] ?? o.status}{o.source === "subscription" ? " · Monthly plan" : ""}</p></div>
                <div className="text-right text-sm"><p>{longDate(o.created_at ?? "")}</p>{o.items_total_kobo > 0 && <p className="text-ink-soft">{naira(o.items_total_kobo + o.extras_kobo)}</p>}</div>
              </Link>
            ))}
          </div>
          {g.title === "Past orders" && <Link href="/request?new=1" className="btn-secondary inline-block">Book again</Link>}
        </section>
      ))}
      {(data ?? []).length === 0 && <p className="card p-5 text-sm text-ink-soft">You have no orders yet.</p>}
      </div>
    </main>
  );
}
