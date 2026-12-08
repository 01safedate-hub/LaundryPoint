import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { EnrollControls, MonthPaidControls } from "@/components/admin/InhouseAgentTools";

export const metadata = { title: "Delivery agent pay" };
export const dynamic = "force-dynamic";

type Agent = {
  id: string; name: string | null; phone: string | null; roles: string[] | null; job_title: string | null; salary_on: boolean; base_kobo: number | null;
  enrolled: boolean; target_units: number | null; next_target_units: number | null; clients: number; units: number | null; revenue_kobo: number | null;
};
type Due = {
  user_id: string; name: string | null; period_start: string; period_end: string; units: number; target_units: number; hit: boolean; pct: number;
  revenue_kobo: number; pay_kobo: number; status: string; paid_at: string | null; reference: string | null; bank: string | null;
};
type Overview = { period_start: string; period_end: string; agents: Agent[]; due: Due[] };

export default async function InhouseAgentsPage() {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const { data, error } = await supabase.rpc("admin_ia_overview");
  const o = data as unknown as Overview | null;
  if (error || !o) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load delivery agent pay. Please refresh.</p>;
  const due = o.due.filter((d) => d.status === "due");
  const done = o.due.filter((d) => d.status !== "due");
  const dueTotal = due.reduce((s, d) => s + Number(d.pay_kobo), 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Delivery agent pay</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Delivery agents work for themselves on a monthly target (10th to the 9th). Hit it: 35% to 40% of what their clients paid. Miss it: 15%. Washers stay on salary.
          This month: {longDate(o.period_start)} to {longDate(o.period_end)}. Pay is worked out at 00:30 on the 10th and you get an email for each agent.
        </p>
      </div>

      <section className="card overflow-hidden" aria-labelledby="due">
        <h2 id="due" className="border-b border-line p-4 text-lg font-semibold">Payments due {due.length > 0 && <span className="text-brand-dark">· {naira(dueTotal)}</span>}</h2>
        {due.length === 0 ? <p className="p-5 text-sm text-ink-soft">Nothing to pay right now.</p> : (
          <ul className="divide-y divide-line">{due.map((d) => (
            <li key={d.user_id + d.period_start} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span><strong>{d.name}</strong> · {longDate(d.period_start)} – {longDate(d.period_end)} · {d.units}/{d.target_units} {d.hit ? "hit" : "missed"} · {Number(d.pct)}% of {naira(d.revenue_kobo)}
                  <span className="block text-ink-soft">{d.bank ?? "Bank details missing in staff profile"}</span></span>
                <strong className="text-lg">{naira(Number(d.pay_kobo))}</strong>
              </div>
              <MonthPaidControls userId={d.user_id} period={d.period_start} />
            </li>))}</ul>
        )}
      </section>

      <section className="card overflow-hidden" aria-labelledby="agents">
        <h2 id="agents" className="border-b border-line p-4 text-lg font-semibold">Delivery agents</h2>
        <ul className="divide-y divide-line">{o.agents.map((a) => {
          const washer = (a.roles ?? []).includes("washer");
          const t = a.target_units ?? 200;
          const pct = a.enrolled ? Math.min(100, Math.round(((a.units ?? 0) / t) * 100)) : 0;
          return (
            <li key={a.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{a.name ?? "Agent"} {a.enrolled
                    ? <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Target pay</span>
                    : <span className="ml-1 rounded-full border border-line px-2 py-0.5 text-xs">Not enrolled</span>}</p>
                  <p className="text-ink-soft">{a.phone ?? "-"} · {a.job_title ?? "-"}{washer ? " · also a washer" : ""} · {a.clients} client{a.clients === 1 ? "" : "s"}</p>
                  <p className="text-ink-soft">Old salary: {a.salary_on ? `on (${naira(Number(a.base_kobo ?? 0))})` : "off"}</p>
                  {a.enrolled && <p className="text-ink-soft">Target: {a.target_units ?? "not set yet (200 used)"}{a.next_target_units ? ` → ${a.next_target_units} next month` : ""}</p>}
                </div>
                {a.enrolled && (
                  <div className="w-44 text-right">
                    <p className="font-semibold">{a.units ?? 0} / {t} this month</p>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas" aria-hidden><div className="h-full bg-brand" style={{ width: `${pct}%` }} /></div>
                    <p className="text-xs text-ink-mute">{naira(Number(a.revenue_kobo ?? 0))} paid by clients</p>
                  </div>
                )}
              </div>
              <EnrollControls id={a.id} name={a.name ?? "this agent"} enrolled={a.enrolled} salaryOn={a.salary_on} washer={washer} />
            </li>
          );
        })}</ul>
      </section>

      <section className="card overflow-x-auto p-4">
        <h2 className="font-semibold">Paid and closed months</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Agent</th><th className="p-2">Month</th><th className="p-2">Clothes</th><th className="p-2">Pay</th><th className="p-2">Status</th></tr></thead>
          <tbody>
            {done.map((d) => (
              <tr key={d.user_id + d.period_start} className="border-b border-line">
                <td className="p-2">{d.name}</td><td className="p-2">{longDate(d.period_start)}</td><td className="p-2">{d.units}/{d.target_units}</td>
                <td className="p-2">{naira(Number(d.pay_kobo))}</td><td className="p-2 capitalize">{d.status}{d.reference ? ` · ${d.reference}` : ""}</td>
              </tr>
            ))}
            {done.length === 0 && <tr><td colSpan={5} className="p-4 text-ink-soft">Nothing yet.</td></tr>}
          </tbody>
        </table>
      </section>
    </div>
  );
}
