import { createClient } from "@/lib/supabase/server";
import { longDate } from "@/lib/money";
import { AddClientForm } from "@/components/agent/AgentTools";

export const metadata = { title: "My clients" };
type Client = { id: string; name: string | null; phone: string | null; email: string | null; since: string; link_ends: string; orders: number };

export default async function AgentClients() {
  const supabase = await createClient();
  const [{ data: me }, { data }] = await Promise.all([supabase.rpc("xa_me"), supabase.rpc("xa_clients")]);
  const status = (me as { status?: string } | null)?.status;
  const rows = (Array.isArray(data) ? data : []) as unknown as Client[];
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">My clients</h1>
      {status === "approved" ? <AddClientForm /> : <p className="card p-5 text-sm">You can add clients once your agent account is approved.</p>}
      <section className="card overflow-hidden">
        {rows.length === 0 ? <p className="p-5 text-sm text-ink-soft">No clients yet.</p> : (
          <ul className="divide-y divide-line">
            {rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                <span><strong>{c.name}</strong><span className="block text-ink-soft">{c.phone ?? "No phone"}{c.email ? ` · ${c.email}` : ""}</span></span>
                <span className="text-right text-ink-soft">{c.orders} order{c.orders === 1 ? "" : "s"}<span className="block text-xs">Yours until {longDate(c.link_ends)}</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
