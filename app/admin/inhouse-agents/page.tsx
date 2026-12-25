import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { scaleRows, type IaScale } from "@/lib/inhouse";
import { MonthPaidControls, ReferrerForm, RemoveReferral } from "@/components/admin/InhouseAgentTools";

export const metadata = { title: "Marketing agent pay" };
export const dynamic = "force-dynamic";

type Agent = {
  id: string; name: string | null; phone: string | null; roles: string[] | null; salary_on: boolean; salary_kobo: number | null;
  clients: number; units: number; paid_kobo: number; pct: number; adjust_kobo: number; earned_kobo: number;
};
type Due = {
  user_id: string; name: string | null; period_start: string; period_end: string; units: number; pct: number;
  revenue_kobo: number; adjust_kobo: number; pay_kobo: number; status: string; paid_at: string | null; reference: string | null; bank: string | null; requested_at: string | null; can_request: boolean;
};
type Overview = { period_start: string; period_end: string; scale: IaScale; agents: Agent[]; due: Due[] };

const OTHER: Record<string, string> = { washer: "washer", secretary: "secretary", cashier: "cashier", admin: "admin", super_admin: "super admin" };

export default async function MarketingAgentPayPage() {
  const { supabase, roles } = await requireRole(["super_admin", "admin"]);
  const { data: refData } = await supabase.rpc("admin_ia_referrals");
  const refs = (refData ?? { referrals: [], new_agents: [] }) as unknown as { referrals: { recruit_id: string; recruit: string; referrer: string; starts: string | null; ends: string | null }[]; new_agents: { id: string; name: string | null }[] };
  const { data, error } = await supabase.rpc("admin_ia_overview");
  const o = data as unknown as Overview | null;
  if (error || !o) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load marketing agent pay. Please refresh.</p>;
  const due = o.due.filter((d) => d.status === "due");
  const done = o.due.filter((d) => d.status !== "due");
  const dueTotal = due.reduce((s, d) => s + Number(d.pay_kobo), 0);
  const earnedTotal = o.agents.reduce((s, a) => s + Number(a.earned_kobo), 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Marketing agent pay</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Marketing agents earn commission only: a share of what their clients paid in the cycle (10th to the 9th). The rate rises with the clothes paid for.
          A marketing agent with another job (for example washer) gets that job&apos;s salary separately, in Staff. This cycle: {longDate(o.period_start)} to {longDate(o.period_end)}.
          Commission is worked out at 00:30 on the 10th and you get an email for each agent.
        </p>
      </div>

      <section className="card p-4">
        <h2 className="font-semibold">Rates</h2>
        <div className="mt-2 flex flex-wrap gap-2 text-sm">{scaleRows(o.scale).map((r) => <span key={r.label} className="rounded-full border border-line px-3 py-1"><span className="text-ink-soft">{r.label}:</span> <strong>{r.pct}%</strong></span>)}</div>
      </section>

      <section className="card overflow-hidden" aria-labelledby="due">
        <h2 id="due" className="border-b border-line p-4 text-lg font-semibold">Payments due {due.length > 0 && <span className="text-brand-dark">· {naira(dueTotal)}</span>}</h2>
        {due.length === 0 ? <p className="p-5 text-sm text-ink-soft">Nothing to pay right now.</p> : (
          <ul className="divide-y divide-line">{due.map((d) => (
            <li key={d.user_id + d.period_start} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span><strong>{d.name}</strong> · {longDate(d.period_start)} – {longDate(d.period_end)} · {d.units} clothes · {Number(d.pct)}% of {naira(d.revenue_kobo)}
                  {d.adjust_kobo ? ` (${d.adjust_kobo > 0 ? "+" : "−"}${naira(Math.abs(d.adjust_kobo))} corrections)` : ""}
                  <span className="block text-ink-soft">{d.bank ?? "Bank details missing in staff profile"}</span></span>
                <strong className="text-lg">{naira(Number(d.pay_kobo))}</strong>
              </div>
              <MonthPaidControls userId={d.user_id} period={d.period_start} requestedAt={d.requested_at} canRequest={d.can_request} />
            </li>))}</ul>
        )}
      </section>

      <section className="card space-y-3 p-4" aria-labelledby="referrals">
        <h2 id="referrals" className="text-lg font-semibold">Agents bringing agents</h2>
        <p className="text-sm text-ink-soft">The agent who brought a new agent gets 5% of the new agent&apos;s commission for 30 days from the new agent&apos;s first paid order. It comes out of the new agent&apos;s commission, so it costs the company nothing extra.</p>
        {refs.referrals.length > 0 && <ul className="divide-y divide-line text-sm">{refs.referrals.map((x) => (
          <li key={x.recruit_id} className="flex flex-wrap justify-between gap-2 py-2">
            <span><strong>{x.referrer}</strong> brought <strong>{x.recruit}</strong><span className="block text-xs text-ink-mute">{x.starts && x.ends ? `${longDate(x.starts)} to ${longDate(x.ends)}` : "Starts at their first paid order"}</span></span>
            {roles.includes("super_admin") && <RemoveReferral recruit={x.recruit_id} />}
          </li>))}</ul>}
        {roles.includes("super_admin") && (refs.new_agents.length > 0
          ? <ReferrerForm newAgents={refs.new_agents} agents={o.agents.map((a) => ({ id: a.id, name: a.name }))} />
          : <p className="text-sm text-ink-mute">No new agents to record. A new agent appears here once you give them the Marketing agent role.</p>)}
      </section>

      <section className="card overflow-hidden" aria-labelledby="agents">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line p-4">
          <h2 id="agents" className="text-lg font-semibold">Marketing agents this cycle</h2>
          <span className="text-sm text-ink-soft">Earned so far: <strong className="text-ink">{naira(earnedTotal)}</strong></span>
        </div>
        {o.agents.length === 0 ? <p className="p-5 text-sm text-ink-soft">No marketing agents. Give a staff member the Marketing agent role in Staff.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-line text-ink-soft"><th className="p-3">Agent</th><th className="p-3">Clients</th><th className="p-3">Clothes</th><th className="p-3">Paid</th><th className="p-3">Rate</th><th className="p-3">Earned so far</th></tr></thead>
            <tbody>{o.agents.map((a) => {
              const other = (a.roles ?? []).filter((r) => OTHER[r]).map((r) => OTHER[r]);
              return (
                <tr key={a.id} className="border-b border-line last:border-0">
                  <td className="p-3"><span className="font-medium">{a.name ?? "Agent"}</span>
                    <span className="block text-xs text-ink-mute">{a.phone ?? "-"}{other.length ? ` · also ${other.join(", ")}` : ""}{a.salary_on && a.salary_kobo ? ` · salary ${naira(a.salary_kobo)}` : ""}</span></td>
                  <td className="p-3 tabular-nums">{a.clients}</td>
                  <td className="p-3 tabular-nums">{a.units}</td>
                  <td className="p-3 tabular-nums">{naira(a.paid_kobo)}{a.adjust_kobo ? <span className="block text-xs text-ink-mute">{a.adjust_kobo > 0 ? "+" : "−"}{naira(Math.abs(a.adjust_kobo))} corrections</span> : null}</td>
                  <td className="p-3">{Number(a.pct)}%</td>
                  <td className="p-3 font-semibold tabular-nums">{naira(a.earned_kobo)}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </section>

      <section className="card overflow-x-auto p-4">
        <h2 className="font-semibold">Paid and closed cycles</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Agent</th><th className="p-2">Cycle</th><th className="p-2">Clothes</th><th className="p-2">Rate</th><th className="p-2">Pay</th><th className="p-2">Status</th></tr></thead>
          <tbody>
            {done.map((d) => (
              <tr key={d.user_id + d.period_start} className="border-b border-line">
                <td className="p-2">{d.name}</td><td className="p-2">{longDate(d.period_start)}</td><td className="p-2">{d.units}</td><td className="p-2">{Number(d.pct)}%</td>
                <td className="p-2">{naira(Number(d.pay_kobo))}</td><td className="p-2 capitalize">{d.status}{d.reference ? ` · ${d.reference}` : ""}</td>
              </tr>
            ))}
            {done.length === 0 && <tr><td colSpan={6} className="p-4 text-ink-soft">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
