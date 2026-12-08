import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { PickupButtons, ReceiveButton } from "@/components/agent/AgentAdminTools";

export const metadata = { title: "Agent drop-offs" };
export const dynamic = "force-dynamic";

type Draft = { id: string; agent: string | null; agent_phone: string | null; mode: string; client: string | null; client_phone: string | null; items: { name: string; qty: number }[]; pieces: number; est_kobo: number; note: string | null; submitted_at: string; pickup_id: string | null };
type Pickup = { id: string; agent: string | null; agent_phone: string | null; pieces: number; address: string; note: string | null; requested_at: string };
type Recent = { id: string; agent: string | null; client: string | null; pieces: number; order_id: string | null; order_no: number | null; received_at: string };

export default async function AgentDropoffs() {
  const { supabase } = await requireRole(["secretary", "admin", "super_admin"]);
  const { data, error } = await supabase.rpc("desk_xa_queue");
  const q = data as unknown as { drafts: Draft[]; pickups: Pickup[]; recent: Recent[] } | null;
  if (error || !q) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load agent drop-offs. Please refresh.</p>;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Agent drop-offs</h1>
        <p className="mt-1 text-sm text-ink-soft">Order lists sent by external agents. When the clothes arrive, tap the button: it opens a walk-in order with the agent&apos;s list filled in. Count the clothes, correct anything that does not match, then carry on as normal. The agent is told what changed.</p>
      </div>
      <section className="card overflow-hidden" aria-labelledby="pk">
        <h2 id="pk" className="border-b border-line p-4 text-lg font-semibold">Pickups requested ({q.pickups.length})</h2>
        {q.pickups.length === 0 ? <p className="p-5 text-sm text-ink-soft">No pickups waiting.</p> : (
          <ul className="divide-y divide-line">{q.pickups.map((p) => (
            <li key={p.id} className="space-y-2 p-4 text-sm">
              <p><strong>{p.agent}</strong> · <a href={`tel:${p.agent_phone ?? ""}`} className="underline">{p.agent_phone}</a> · {p.pieces} pieces</p>
              <p className="text-ink-soft">{p.address}{p.note ? ` · ${p.note}` : ""} · asked {longDate(p.requested_at)}</p>
              <PickupButtons id={p.id} />
            </li>))}</ul>
        )}
      </section>
      <section className="card overflow-hidden" aria-labelledby="dl">
        <h2 id="dl" className="border-b border-line p-4 text-lg font-semibold">Lists waiting for clothes ({q.drafts.length})</h2>
        {q.drafts.length === 0 ? <p className="p-5 text-sm text-ink-soft">No lists waiting.</p> : (
          <ul className="divide-y divide-line">{q.drafts.map((d) => (
            <li key={d.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <p><strong>{d.client}</strong> ({d.client_phone ?? "no phone"}) · agent <strong>{d.agent}</strong> ({d.agent_phone ?? "-"}) · {d.mode === "dropoff" ? "agent drops off" : d.pickup_id ? "pickup requested" : "pickup agent"}</p>
                <p className="font-semibold">{d.pieces} pieces · est. {naira(Number(d.est_kobo))}</p>
              </div>
              <p className="text-ink-soft">{d.items.map((l) => `${l.qty} × ${l.name}`).join(", ")}{d.note ? ` · Note: ${d.note}` : ""}</p>
              <p className="text-xs text-ink-mute">Sent {longDate(d.submitted_at)}</p>
              <ReceiveButton id={d.id} />
            </li>))}</ul>
        )}
      </section>
      {q.recent.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="rc">
          <h2 id="rc" className="border-b border-line p-4 text-lg font-semibold">Recently received</h2>
          <ul className="divide-y divide-line">{q.recent.map((r) => (
            <li key={r.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm">
              <span>{r.client} · agent {r.agent} · {r.pieces} listed</span>
              {r.order_id && <Link href={`/staff/walkin/${r.order_id}`} className="font-medium text-brand-dark underline">Order #{r.order_no}</Link>}
            </li>))}</ul>
        </section>
      )}
    </div>
  );
}
