"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { addCustomerToPlan, addCustomerToPlanUnpaid, searchSubCustomers, type AddResult, type SubCustomer } from "@/app/staff/(app)/subscribe-actions";
import { addWalkinCustomer, startPlanDropoff } from "@/app/staff/(app)/ops-actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";
import { BroughtByPicker, useAgents } from "@/components/staff/BroughtBy";
import { setClientAgent } from "@/app/staff/(app)/client-agent-actions";
import { longDate } from "@/lib/money";

export type PlanOption = {
  slug: string; name: string; blurb: string | null; monthly_price_kobo: number; pieces_per_month: number; pickups_per_month: number;
  requires_student_id: boolean; monthly_discount_pct: number | null; three_month_discount_pct: number | null; six_month_discount_pct: number | null; yearly_discount_pct: number | null;
};
type Period = "monthly" | "three_month" | "six_month" | "yearly";
const PERIODS: { key: Period; label: string; months: number }[] = [
  { key: "monthly", label: "1 month", months: 1 }, { key: "three_month", label: "3 months", months: 3 },
  { key: "six_month", label: "6 months", months: 6 }, { key: "yearly", label: "12 months", months: 12 },
];

// Same formula as private.plan_term_amount, so the amount shown is the amount the database records.
function termAmount(p: PlanOption, period: Period) {
  const months = PERIODS.find((x) => x.key === period)!.months;
  const pct = period === "three_month" ? (p.three_month_discount_pct ?? 2) : period === "six_month" ? (p.six_month_discount_pct ?? 5)
    : period === "yearly" ? (p.yearly_discount_pct ?? 10) : (p.monthly_discount_pct ?? 0);
  return { months, pct, kobo: Math.round(p.monthly_price_kobo * months * (1 - pct / 100)) };
}

export function AddSubscription({ plans, points, canDesk }: { plans: PlanOption[]; points: { id: string; name: string }[]; canDesk: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<SubCustomer[] | null>(null);
  const [customer, setCustomer] = useState<SubCustomer | null>(null);
  const [adding, setAdding] = useState(false);
  const [nc, setNc] = useState({ name: "", phone: "", email: "", wa: false });
  const [broughtBy, setBroughtBy] = useState("");
  const agents = useAgents();
  const [planSlug, setPlanSlug] = useState(plans[0]?.slug ?? "");
  const [period, setPeriod] = useState<Period>("monthly");
  const [mode, setMode] = useState<"cash" | "transfer" | "pos">("cash");
  const [point, setPoint] = useState(points[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [school, setSchool] = useState("");
  const [idSeen, setIdSeen] = useState(false);
  const [paid, setPaid] = useState(false);
  const [payLater, setPayLater] = useState(false);
  const [toldCustomer, setToldCustomer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<AddResult | null>(null);

  const plan = plans.find((p) => p.slug === planSlug) ?? null;
  const term = useMemo(() => (plan ? termAmount(plan, period) : null), [plan, period]);

  if (points.length === 0) return <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">No cash, bank or POS money point is set up yet. The super admin must add one first.</p>;
  if (plans.length === 0) return <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">There are no active plans. The super admin must switch a plan on first.</p>;

  async function search(e: React.FormEvent) {
    e.preventDefault(); setErr(null); setBusy(true);
    const r = await searchSubCustomers(q);
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    setRows(r.rows); setAdding(canDesk && r.rows.length === 0);
    if (r.rows.length === 0 && /\d{4,}/.test(q)) setNc((v) => ({ ...v, phone: q.replace(/[^\d+]/g, "") }));
  }
  async function addNew(e: React.FormEvent) {
    e.preventDefault(); setErr(null);
    if (!broughtBy) return setErr("Choose who brought this client, or that they came by themselves.");
    setBusy(true);
    const c = await addWalkinCustomer(nc.name, nc.phone, nc.email, nc.wa);
    if (!c.ok || !c.id) { setBusy(false); return setErr(c.message); }
    const a = await setClientAgent(c.id, broughtBy);
    setBusy(false);
    if (!a.ok && !a.message.includes("already recorded")) return setErr(`The customer was added, but the agent was not saved: ${a.message} Search for them and try again.`);
    setCustomer({ id: c.id, name: nc.name.trim(), phone: nc.phone.trim(), email: nc.email.trim() || null, walk_in: !nc.email.trim(), active_plan: null, plan_ends: null });
    setAdding(false);
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || !plan || !term) return;
    if (payLater) {
      if (!toldCustomer) return setErr("Tick the box to confirm you told the customer the plan starts only after they pay.");
      if (plan.requires_student_id && !idSeen) return setErr("Tick the box to confirm you have seen a valid student ID.");
      if (!window.confirm(`Add ${customer.name} to ${plan.name} as NOT PAID YET?\n\nThey owe ${naira(term.kobo)}. The plan stays off until the payment is recorded.`)) return;
      setBusy(true); setErr(null);
      const u = await addCustomerToPlanUnpaid({ customerId: customer.id, planSlug, period, note, school });
      setBusy(false);
      if (!u.ok) return setErr(u.message);
      setDone({ ...u, kind: undefined, reference: "UNPAID" });
      router.refresh();
      return;
    }
    if (!paid) return setErr("Tick the box to confirm the customer has paid in full.");
    if (plan.requires_student_id && !idSeen) return setErr("Tick the box to confirm you have seen a valid student ID.");
    if (!window.confirm(`Add ${customer.name} to ${plan.name} for ${PERIODS.find((x) => x.key === period)!.label}?\n\nYou are confirming you have received ${naira(term.kobo)} by ${mode === "pos" ? "POS" : mode}.`)) return;
    setBusy(true); setErr(null);
    const r = await addCustomerToPlan({ customerId: customer.id, planSlug, period, mode, moneyPoint: point, note, school, confirmedPaid: paid });
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    setDone(r);
  }
  async function dropoff() {
    if (!customer) return;
    setBusy(true); setErr(null);
    const r = await startPlanDropoff(customer.id, "");
    if (r.ok && r.id) { router.push(`/staff/walkin/${r.id}`); return; }
    setBusy(false); setErr(r.message);
  }
  function reset() {
    setQ(""); setRows(null); setCustomer(null); setAdding(false); setNc({ name: "", phone: "", email: "", wa: false });
    setNote(""); setSchool(""); setIdSeen(false); setPaid(false); setPayLater(false); setToldCustomer(false); setErr(null); setDone(null);
  }

  if (done && customer && done.reference === "UNPAID") {
    return (
      <div className="card space-y-4 border-amber-300 p-5" role="status">
        <h2 className="text-lg font-semibold text-amber-900">{customer.name} is added to {done.plan_name}, waiting for payment</h2>
        <p className="text-sm">They owe <strong>{naira(done.amount_kobo ?? 0)}</strong>. The plan is <strong>not active</strong> yet: no pickups or plan benefits until the payment is recorded. When they pay, find them under &quot;Waiting for payment&quot; below and press &quot;Record payment&quot;. The plan then starts that day.</p>
        <p className="text-sm text-ink-soft">{done.customer_email ? <>We have emailed {done.customer_email} how to pay (in the app, or by transfer and a call).</> : <>This customer has no email address. Tell them the amount and how to pay now.</>}</p>
        <button type="button" className="btn-secondary" onClick={reset}>Add another customer</button>
      </div>
    );
  }

  if (done && customer) {
    return (
      <div className="card space-y-4 p-5" role="status">
        <h2 className="text-lg font-semibold text-emerald-800">{customer.name} is on the {done.plan_name} plan</h2>
        <p className="text-sm">
          {done.kind === "next_term"
            ? <>Their current plan carries on. The paid term starts on <strong>{longDate(done.starts_on!)}</strong> and runs to <strong>{longDate(done.ends_on!)}</strong>.</>
            : <>The plan is active from today and runs to <strong>{longDate(done.ends_on!)}</strong>.</>}
        </p>
        <p className="text-sm text-ink-soft">Payment of {naira(done.amount_kobo ?? 0)} recorded under your name. Reference: {done.reference}</p>
        <p className="text-sm text-ink-soft">
          {done.customer_email ? <>We have emailed {done.customer_email} the plan details.</> : <>This customer has no email address, so they did not get an email. Tell them their plan details now.</>}
        </p>
        {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        <div className="flex flex-wrap gap-2">
          {canDesk && <button type="button" className="btn-primary" disabled={busy} onClick={dropoff}>{busy ? "Starting" : "Start today's drop-off on this plan"}</button>}
          <button type="button" className="btn-secondary" onClick={reset}>Add another customer</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {err && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</p>}

      <section className="card space-y-4 p-5" aria-labelledby="s1">
        <h2 id="s1" className="text-lg font-semibold">1. Customer</h2>
        {customer ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-3 text-sm">
            <div>
              <p className="font-medium">{customer.name}</p>
              <p className="text-ink-soft">{customer.phone ?? "No phone"} · {customer.email ?? "No email"}</p>
              {customer.active_plan && <p className="mt-1 text-amber-800">Already on {customer.active_plan}{customer.plan_ends ? ` until ${longDate(customer.plan_ends)}` : ""}. A new payment books the next term.</p>}
            </div>
            <button type="button" className="btn-secondary" onClick={() => { setCustomer(null); setPaid(false); }}>Change</button>
          </div>
        ) : (
          <>
            <form onSubmit={search} className="flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1"><label htmlFor="sq" className={labelCls}>Phone number, name or email</label><input id="sq" value={q} onChange={(e) => setQ(e.target.value)} minLength={2} required className={inputCls} placeholder="08012345678" inputMode="search" /></div>
              <button className="btn-secondary" disabled={busy}>Find</button>
            </form>
            {rows && rows.length === 0 && !canDesk && <p className="text-sm text-ink-soft">No customer found. Ask a secretary or admin to add the customer first.</p>}
            {rows && rows.length > 0 && (
              <ul className="divide-y divide-line rounded-md border border-line">
                {rows.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div>
                      <p className="font-medium">{c.name}{c.active_plan && <span className="ml-2 rounded bg-brand-tint px-2 py-0.5 text-xs font-semibold text-brand-dark">{c.active_plan}</span>}</p>
                      <p className="text-ink-soft">{c.phone ?? "No phone"}{c.email ? ` · ${c.email}` : " · no email"}</p>
                    </div>
                    <button type="button" className="btn-primary" onClick={() => setCustomer(c)}>Choose</button>
                  </li>
                ))}
              </ul>
            )}
            {canDesk && rows && !adding && <button type="button" className="text-sm font-medium text-brand-dark underline" onClick={() => setAdding(true)}>Not them? Add a new customer</button>}
            {adding && (
              <form onSubmit={addNew} className="space-y-3 rounded-md border border-line bg-canvas p-4">
                <p className="text-sm text-ink-soft">Add the customer. With an email, they get their plan details and can track their pieces.</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label htmlFor="nn" className={labelCls}>Full name</label><input id="nn" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} required maxLength={80} className={inputCls} /></div>
                  <div><label htmlFor="np" className={labelCls}>Phone number</label><input id="np" value={nc.phone} onChange={(e) => setNc({ ...nc, phone: e.target.value })} required inputMode="tel" className={inputCls} /></div>
                  <div className="sm:col-span-2"><label htmlFor="ne" className={labelCls}>Email</label><input id="ne" type="email" value={nc.email} onChange={(e) => setNc({ ...nc, email: e.target.value })} maxLength={120} className={inputCls} placeholder="name@example.com" autoComplete="off" /></div>
                  <div className="sm:col-span-2"><label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={nc.wa} onChange={(e) => setNc({ ...nc, wa: e.target.checked })} className="mt-1" /><span>Customer agrees to receive WhatsApp updates from LaundryPoint (optional).</span></label></div>
                  <div className="sm:col-span-2"><BroughtByPicker id="sbb" value={broughtBy} onChange={setBroughtBy} agents={agents} /></div>
                </div>
                <button className="btn-primary" disabled={busy || !broughtBy}>{busy ? "Adding" : "Add customer"}</button>
              </form>
            )}
          </>
        )}
      </section>

      <form onSubmit={submit} className="space-y-5">
        <fieldset className="card space-y-4 p-5" disabled={!customer}>
          <legend className="sr-only">Plan</legend>
          <h2 className="text-lg font-semibold">2. Plan</h2>
          <div role="radiogroup" aria-label="Plan" className="grid gap-2 sm:grid-cols-2">
            {plans.map((p) => (
              <button key={p.slug} type="button" role="radio" aria-checked={planSlug === p.slug} onClick={() => setPlanSlug(p.slug)}
                className={`rounded-md border p-3 text-left text-sm ${planSlug === p.slug ? "border-brand bg-brand-tint" : "border-line bg-white"}`}>
                <span className="block font-semibold">{p.name} · {naira(p.monthly_price_kobo)}/month</span>
                <span className="block text-ink-soft">{p.pieces_per_month} pieces a month{p.pickups_per_month > 0 ? `, ${p.pickups_per_month} free pickups` : ", drop-off at the hub"}{p.requires_student_id ? " · student ID needed" : ""}</span>
              </button>
            ))}
          </div>
          <div>
            <label htmlFor="pp" className={labelCls}>How long they are paying for</label>
            <select id="pp" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className={inputCls}>
              {PERIODS.map((x) => { const t = plan ? termAmount(plan, x.key) : null; return <option key={x.key} value={x.key}>{x.label}{t ? ` · ${naira(t.kobo)}${t.pct > 0 ? ` (${t.pct}% off)` : ""}` : ""}</option>; })}
            </select>
          </div>
          {plan?.requires_student_id && (
            <div className="space-y-3 rounded-md border border-amber-200 bg-amber-50 p-3">
              <div><label htmlFor="sc" className={labelCls}>School on the student ID</label><input id="sc" value={school} onChange={(e) => setSchool(e.target.value)} maxLength={120} className={inputCls} /></div>
              <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={idSeen} onChange={(e) => setIdSeen(e.target.checked)} className="mt-1" /><span>I have seen a valid student ID for this customer.</span></label>
            </div>
          )}
        </fieldset>

        <fieldset className="card space-y-4 p-5" disabled={!customer}>
          <legend className="sr-only">Payment</legend>
          <h2 className="text-lg font-semibold">3. Payment {term && <span className="font-bold">· {naira(term.kobo)}</span>}</h2>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Has the customer paid?">
            <button type="button" role="radio" aria-checked={!payLater} onClick={() => setPayLater(false)} className={`rounded-md border px-4 py-2 text-sm ${!payLater ? "border-brand bg-brand-tint font-semibold text-brand-dark" : "border-line"}`}>Paid now</button>
            <button type="button" role="radio" aria-checked={payLater} onClick={() => setPayLater(true)} className={`rounded-md border px-4 py-2 text-sm ${payLater ? "border-amber-500 bg-amber-50 font-semibold text-amber-900" : "border-line"}`}>Not paid yet (pay later)</button>
          </div>
          {payLater ? (
            <div className="space-y-3 rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">
              <p className="text-amber-950">The customer is added to the plan but it stays <strong>off</strong> until they pay {term ? naira(term.kobo) : "the full amount"}. They get an email with how to pay (in the app, or transfer and call us) and reminders after 2 and 5 days.</p>
              <div><label htmlFor="pln" className={labelCls}>Note (optional, e.g. when they promised to pay)</label><input id="pln" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={inputCls} /></div>
              <label className="flex items-start gap-2 font-medium"><input type="checkbox" checked={toldCustomer} onChange={(e) => setToldCustomer(e.target.checked)} className="mt-1" /><span>I told the customer the plan starts only after they pay, and their clothes today are not on the plan until then.</span></label>
              <button className="btn-primary" disabled={busy || !customer || !toldCustomer}>{busy ? "Adding" : "Add as not paid yet"}</button>
            </div>
          ) : (<>
          <p className="text-sm text-amber-900">Take the full payment first, then add the plan.</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How they paid">
            {(["cash", "transfer", "pos"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={`rounded-md border px-4 py-2 text-sm ${mode === m ? "border-brand bg-brand-tint font-semibold text-brand-dark" : "border-line"}`}>{m === "cash" ? "Cash" : m === "transfer" ? "Bank transfer" : "POS card"}</button>)}
          </div>
          <div><label htmlFor="mp" className={labelCls}>Money went into</label><select id="mp" value={point} onChange={(e) => setPoint(e.target.value)} className={inputCls}>{points.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          {mode !== "cash" && <div><label htmlFor="pn" className={labelCls}>{mode === "transfer" ? "Sender name or transfer reference" : "POS receipt number"}</label><input id="pn" value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={200} className={inputCls} /></div>}
          <label className="flex items-start gap-2 text-sm font-medium">
            <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} className="mt-1" />
            <span>I confirm the customer has paid {term ? naira(term.kobo) : "the full amount"} and the money has reached us{mode === "transfer" ? " (I checked the bank alert)" : ""}.</span>
          </label>
          <button className="btn-primary" disabled={busy || !customer || !paid}>{busy ? "Adding" : "Add to plan"}</button>
          </>)}
        </fieldset>
      </form>
    </div>
  );
}
