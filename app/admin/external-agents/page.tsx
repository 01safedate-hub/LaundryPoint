import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { MaterialsGiven, PayoutControls, PosterUpload, ReviewControls } from "@/components/agent/AgentAdminTools";

export const metadata = { title: "External agents" };
export const dynamic = "force-dynamic";

type Agent = {
  id: string; name: string | null; phone: string | null; email: string | null; code: string; status: string; mode: string; target_units: number; next_target_units: number | null;
  target_pay_kobo: number; address: string; area: string | null; bank: string; hub_visited_at: string | null; approved_at: string | null; created_at: string; review_note: string | null;
  referred_by: string | null; clients: number; week_units: number; week_revenue_kobo: number;
};
type Payout = { id: string; agent: string | null; kind: string; week_start: string | null; amount_kobo: number; status: string; requested_at: string; paid_at: string | null; reference: string | null; bank: string };
type Overview = { week_start: string; agents: Agent[]; payouts: Payout[]; can_admin: boolean };

export default async function ExternalAgentsPage() {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const { data, error } = await supabase.rpc("admin_xa_overview");
  const o = data as unknown as Overview | null;
  const { data: mediaRaw } = await supabase.rpc("admin_xa_media");
  const media = (mediaRaw ?? {}) as Record<string, { photo_path: string | null; poster_path: string | null; photo_at: string | null; poster_at: string | null; hits: number; materials_needed: number; materials_given_at: string | null }>;
  const mediaPaths = Object.values(media).flatMap((m) => [m.photo_path, m.poster_path]).filter(Boolean) as string[];
  const { data: signed } = mediaPaths.length ? await supabase.storage.from("agent-media").createSignedUrls(mediaPaths, 3600) : { data: [] };
  const signedUrl = (p: string | null | undefined) => (p ? signed?.find((s) => s.path === p)?.signedUrl ?? null : null);
  if (error || !o) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load external agents. Please refresh.</p>;
  const pending = o.agents.filter((a) => a.status === "pending");
  const active = o.agents.filter((a) => a.status !== "pending");
  const due = o.payouts.filter((p) => p.status === "due");
  const done = o.payouts.filter((p) => p.status !== "due");
  const dueTotal = due.reduce((s, p) => s + Number(p.amount_kobo), 0);
  const card = (a: Agent) => {
    const pct = Math.min(100, Math.round((a.week_units / a.target_units) * 100));
    return (
      <li key={a.id} className="space-y-2 p-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="font-semibold">{a.name ?? "Agent"} <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-xs capitalize">{a.status}</span></p>
            <p className="text-ink-soft">{a.phone ?? "-"} · {a.email ?? "-"} · link laundrypoint.app/a/{a.code}</p>
            <p className="text-ink-soft">{a.mode === "dropoff" ? "Drops off" : "We pick up"} · {a.area ? `${a.area} · ` : ""}{a.address}</p>
            <p className="text-ink-soft">Target {a.target_units} ({naira(a.target_pay_kobo)}){a.next_target_units ? ` → ${a.next_target_units} from Monday` : ""} · {a.clients} client{a.clients === 1 ? "" : "s"}{a.referred_by ? ` · invited by ${a.referred_by}` : ""}</p>
            <p className="text-ink-soft">Bank: {a.bank}</p>
            <p className="text-xs text-ink-mute">Applied {longDate(a.created_at)}{a.hub_visited_at ? ` · hub visit ${longDate(a.hub_visited_at)}` : a.mode === "dropoff" ? " · hub visit not yet" : ""}{a.approved_at ? ` · approved ${longDate(a.approved_at)}` : ""}{a.review_note ? ` · note: ${a.review_note}` : ""}</p>
          </div>
          {a.status === "approved" && (
            <div className="w-40 text-right">
              <p className="font-semibold">{a.week_units} / {a.target_units} this week</p>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden><div className="h-full bg-brand" style={{ width: `${pct}%` }} /></div>
              <p className="text-xs text-ink-mute">{naira(a.week_revenue_kobo)} paid by clients</p>
            </div>
          )}
        </div>
        {a.status === "approved" && (() => {
          const m = media[a.id]; const photo = signedUrl(m?.photo_path); const poster = signedUrl(m?.poster_path);
          return (
            <div className="flex flex-wrap items-center gap-3 rounded-md bg-canvas p-3">
              {photo ? <a href={photo} target="_blank" rel="noopener noreferrer" download><img src={photo} alt={`${a.name ?? "Partner"} photo`} className="h-14 w-14 rounded-md object-cover" /></a> : <span className="text-xs text-ink-mute">No photo yet</span>}
              <span className="text-xs text-ink-soft">{photo ? "Tap the photo to download it for the poster." : "They have not uploaded a photo yet."}{poster ? <> · <a href={poster} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-dark underline">current poster</a></> : ""}</span>
              {o.can_admin && <PosterUpload agentId={a.id} hasPoster={!!poster} />}
              <span className="w-full text-xs text-ink-soft">Materials: {m?.materials_given_at ? "given" : `${m?.hits ?? 0} of ${m?.materials_needed ?? 2} targets reached`}</span>
              {o.can_admin && m && !m.materials_given_at && m.hits >= m.materials_needed && <MaterialsGiven agentId={a.id} name={a.name ?? "this partner"} />}
            </div>
          );
        })()}
        <ReviewControls id={a.id} status={a.status} mode={a.mode} hubVisited={!!a.hub_visited_at} canAdmin={o.can_admin} />
      </li>
    );
  };
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">External agents</h1>
        <p className="mt-1 text-sm text-ink-soft">People who bring us clients and are paid weekly against a target. Sign-up page: laundrypoint.app/agent-signup. Pay is worked out every Monday for the week before; you get an email for each payment due.</p>
      </div>
      <section className="card overflow-hidden" aria-labelledby="due">
        <h2 id="due" className="border-b border-line p-4 text-lg font-semibold">Payments due {due.length > 0 && <span className="text-brand-dark">· {naira(dueTotal)}</span>}</h2>
        {due.length === 0 ? <p className="p-5 text-sm text-ink-soft">Nothing to pay right now.</p> : (
          <ul className="divide-y divide-line">{due.map((p) => (
            <li key={p.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><span><strong>{p.agent}</strong> · {p.kind === "weekly" ? `week of ${p.week_start ? longDate(p.week_start) : ""}` : "withdrawal"}<span className="block text-ink-soft">{p.bank}</span></span><strong className="text-lg">{naira(Number(p.amount_kobo))}</strong></div>
              {o.can_admin && <PayoutControls id={p.id} />}
            </li>))}</ul>
        )}
      </section>
      <section className="card overflow-hidden" aria-labelledby="apps">
        <h2 id="apps" className="border-b border-line p-4 text-lg font-semibold">Applications ({pending.length})</h2>
        {pending.length === 0 ? <p className="p-5 text-sm text-ink-soft">No applications waiting.</p> : <ul className="divide-y divide-line">{pending.map(card)}</ul>}
      </section>
      <section className="card overflow-hidden" aria-labelledby="agents">
        <h2 id="agents" className="border-b border-line p-4 text-lg font-semibold">Agents ({active.length})</h2>
        {active.length === 0 ? <p className="p-5 text-sm text-ink-soft">No agents yet.</p> : <ul className="divide-y divide-line">{active.map(card)}</ul>}
      </section>
      {done.length > 0 && (
        <section className="card overflow-hidden" aria-labelledby="hist">
          <h2 id="hist" className="border-b border-line p-4 text-lg font-semibold">Payment history</h2>
          <ul className="divide-y divide-line">{done.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3 text-sm"><span>{p.agent} · {p.kind === "weekly" ? `week of ${p.week_start ? longDate(p.week_start) : ""}` : "withdrawal"} · {p.status}{p.reference ? ` · ref ${p.reference}` : ""}</span><span>{naira(Number(p.amount_kobo))}</span></li>))}</ul>
        </section>
      )}
    </div>
  );
}
