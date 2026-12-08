import { createClient } from "@/lib/supabase/server";
import { longDate } from "@/lib/money";

export const metadata = { title: "Materials" };

export default async function AgentMaterials() {
  const supabase = await createClient();
  const [{ data }, { data: hub }] = await Promise.all([supabase.rpc("xa_materials"), supabase.from("settings").select("value").eq("key", "hub").maybeSingle()]);
  const m = data as unknown as { hits: number; needed: number; given_at: string | null } | null;
  if (!m) return <p className="card p-5 text-sm">Materials are for approved partners.</p>;
  const h = (hub?.value ?? {}) as { address?: string; maps_url?: string };
  const ready = m.hits >= m.needed;
  const pct = Math.min(100, Math.round((m.hits / m.needed) * 100));
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Free LaundryPoint materials</h1>
        <p className="mt-1 text-sm text-ink-soft">Look the part and get more clients: we give our partners LaundryPoint branded materials to wear and use when they find clients.</p>
      </div>
      <section className={`card space-y-4 p-6 ${ready && !m.given_at ? "border-emerald-400 bg-emerald-50" : ""}`}>
        {m.given_at ? (
          <p className="text-lg font-semibold text-emerald-800">You collected your materials on {longDate(m.given_at)}. Wear them with pride!</p>
        ) : ready ? (
          <>
            <p className="text-2xl font-bold text-emerald-800">You have unlocked your materials!</p>
            <p>You reached your target {m.hits} times. Come to our hub to collect them{h.address ? `: ${h.address}` : ""}. Show this page at the desk.</p>
            {h.maps_url && <a href={h.maps_url} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex">Open the map</a>}
          </>
        ) : (
          <>
            <p className="text-lg font-semibold">Reach your weekly target <strong>{m.needed} times</strong> to unlock your materials.</p>
            <p className="text-4xl font-bold">{m.hits} <span className="text-lg font-medium text-ink-soft">of {m.needed} rounds with target reached</span></p>
            <div className="h-4 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-brand" style={{ width: `${pct}%` }} /></div>
            <p className="text-sm text-ink-soft">The rounds do not need to be back to back. As soon as you unlock them we email you, and you can collect them at the hub.</p>
          </>
        )}
      </section>
    </>
  );
}
