import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { STATUS_WORDS, type AgentMe } from "@/lib/agent";
import { DraftActions, DraftEditor, PickupForm, type ClientOpt, type ItemOpt } from "@/components/agent/AgentTools";

export const metadata = { title: "Order lists" };
type Draft = {
  id: string; client: string | null; items: { item_id: string; name: string; qty: number }[]; pieces: number; est_kobo: number; status: string; note: string | null;
  pickup_requested: boolean; submitted_at: string | null; created_at: string; order_no: number | null; order_status: string | null; counted: number;
  bill_kobo: number | null; due_kobo: number | null;
};

export default async function AgentOrders() {
  const supabase = await createClient();
  const [{ data: meRaw }, { data: clientsRaw }, { data: items }, { data: cats }, { data: draftsRaw }] = await Promise.all([
    supabase.rpc("xa_me"), supabase.rpc("xa_clients"),
    supabase.from("items").select("id,name,category_id,price_kobo,units").eq("active", true).order("name"),
    supabase.from("item_categories").select("id,name"),
    supabase.rpc("xa_drafts"),
  ]);
  const me = meRaw as unknown as AgentMe | null;
  if (!me || me.status !== "approved") return <p className="card p-5 text-sm">You can list clothes once your agent account is approved.</p>;
  const clients = ((Array.isArray(clientsRaw) ? clientsRaw : []) as unknown as { id: string; name: string | null }[]).map((c) => ({ id: c.id, name: c.name ?? "Client" })) as ClientOpt[];
  const catName = new Map((cats ?? []).map((c) => [c.id, c.name]));
  const itemOpts: ItemOpt[] = (items ?? []).map((i) => ({ id: i.id, name: i.name, category: catName.get(i.category_id) ?? "", price_kobo: Number(i.price_kobo), units: Number(i.units ?? 1) }));
  const drafts = (Array.isArray(draftsRaw) ? draftsRaw : []) as unknown as Draft[];
  const waiting = drafts.filter((d) => d.status === "submitted" && !d.pickup_requested).reduce((s, d) => s + Number(d.pieces), 0);
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Order lists</h1>
      <p className="text-sm text-ink-soft">List each client&apos;s clothes and send the list to the shop. {me.mode === "dropoff" ? "Then bring the clothes to the hub." : `Ask for a pickup once you have at least ${me.rules.min_pickup_pieces} pieces listed.`}</p>
      <DraftEditor clients={clients} items={itemOpts} />
      {me.mode === "pickup" && <PickupForm pieces={waiting} min={me.rules.min_pickup_pieces} address={me.address} />}
      <section className="card overflow-hidden" aria-labelledby="lists">
        <h2 id="lists" className="border-b border-line p-4 text-lg font-semibold">Your lists</h2>
        {drafts.length === 0 ? <p className="p-5 text-sm text-ink-soft">No lists yet.</p> : (
          <ul className="divide-y divide-line">
            {drafts.map((d) => (
              <li key={d.id} className="space-y-1 p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{d.client ?? "Client"} · {d.pieces} pieces · est. {naira(Number(d.est_kobo))}</strong>
                  <span className="text-ink-soft">{d.status === "draft" ? "Not sent yet" : d.status === "submitted" ? (d.pickup_requested ? "Pickup requested" : "Sent, waiting for the clothes")
                    : d.order_no ? `Order #${d.order_no} · ${STATUS_WORDS[d.order_status ?? ""] ?? d.order_status}` : "Received"}</span>
                </div>
                <p className="text-ink-soft">{(d.items ?? []).map((l) => `${l.qty} × ${l.name}`).join(", ")}</p>
                {d.order_no && d.order_status !== "agent_arrived" && (
                  <p>
                    {d.counted !== d.pieces && <span className="mr-2">The shop counted <strong>{d.counted}</strong> (you listed {d.pieces}).</span>}
                    {d.bill_kobo != null && <span className="mr-2">Bill {naira(d.bill_kobo)}.</span>}
                    {(d.due_kobo ?? 0) > 0 ? <span className="font-medium text-amber-800">Client has not paid yet: {naira(d.due_kobo ?? 0)}</span> : <span className="text-emerald-700">Paid</span>}
                  </p>
                )}
                {d.submitted_at && <p className="text-xs text-ink-mute">Sent {longDate(d.submitted_at)}</p>}
                <DraftActions id={d.id} status={d.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
