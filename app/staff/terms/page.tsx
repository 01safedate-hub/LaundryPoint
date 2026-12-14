import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { ALL_STAFF } from "@/lib/staff-roles";
import { scaleRows, type IaScale } from "@/lib/inhouse";
import { AcceptPayTerms } from "@/components/staff/AcceptPayTerms";

export const metadata = { title: "Pay terms" };
export const dynamic = "force-dynamic";

type Terms = { version: string; kinds: ("salary" | "commission")[]; accepted_at: string | null; needed: boolean; salary_kobo: number | null; savings_pct: number; loss_pct: number; rent_day_kobo: number; scale: IaScale };

export default async function PayTermsPage() {
  const { supabase } = await requireRole([...ALL_STAFF]);
  const { data, error } = await supabase.rpc("my_pay_terms");
  const t = data as unknown as Terms | null;
  if (error || !t) redirect("/staff");
  const salary = t.kinds.includes("salary");
  const commission = t.kinds.includes("commission");
  const half = t.salary_kobo != null ? Math.round((t.salary_kobo * (100 - t.loss_pct)) / 100) : null;
  return (
    <main id="main" className="container-page max-w-3xl space-y-6 py-10">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Pay terms</h1>
        <p className="mt-1 text-sm text-ink-soft">Version {t.version}. {t.accepted_at ? `You accepted these on ${longDate(t.accepted_at.slice(0, 10))}.` : "Please read and accept these before you continue."}</p>
      </div>

      {salary && (
        <section className="card space-y-3 p-5" aria-labelledby="salary-terms">
          <h2 id="salary-terms" className="text-lg font-semibold">Salary</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-soft">
            <li>You have <strong className="text-ink">one salary</strong>{t.salary_kobo ? <>: <strong className="text-ink">{naira(t.salary_kobo)}</strong> a cycle</> : " (set by the super admin)"}. There is no separate basic or target salary.</li>
            <li>A <strong className="text-ink">cycle</strong> runs from the 10th of one month to the 9th of the next. Salaries are paid after the cycle is closed.</li>
            <li>If the business closes the cycle <strong className="text-ink">in profit (or at break-even), you get 100%</strong> of your salary. If it closes <strong className="text-ink">at a loss, you get {100 - t.loss_pct}%</strong>{half != null ? <> ({naira(half)})</> : null}.</li>
            <li>Profit or loss is worked out the same way every time: what the company made in the cycle (client payments after marketing agent commission), minus the daily rent saving (about {naira(t.rent_day_kobo)} a day), the full salary bill and every approved expense.</li>
            <li>You can see all of it as it happens in <strong className="text-ink">Company money</strong>: every expense with its receipt, the salary bill, and how many clothes we still need to break even.</li>
            <li>When a cycle closes you get an email with the result and your salary, and another when it has been paid.</li>
            <li><strong className="text-ink">Savings:</strong> at least 10% of what you receive ({t.savings_pct}% now) is kept as your savings. You can raise it to 15% or 20%, never lower it. Your savings are paid to you in full when you leave (at the end of your notice, or straight away if you are dismissed).</li>
          </ol>
        </section>
      )}

      {commission && (
        <section className="card space-y-3 p-5" aria-labelledby="commission-terms">
          <h2 id="commission-terms" className="text-lg font-semibold">Marketing agent commission</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-ink-soft">
            <li>As a marketing agent you are paid <strong className="text-ink">commission only, no salary</strong>. {salary ? "Your salary above is for your other job and is separate." : ""}</li>
            <li>You bring clients and pick up and deliver for them. A client is yours when they give the secretary your name; they stay yours for 12 months.</li>
            <li>Commission is a share of what your clients <strong className="text-ink">actually paid</strong> for their clothes, counted in the cycle the order is paid off. Short payments mean less commission. Later corrections (refunds, extra payments, cancellations) are added or taken off in the next cycle, with a note.</li>
            <li>Your rate depends on the clothes your clients paid for in the cycle (big items count as 2):</li>
          </ol>
          <div className="flex flex-wrap gap-2 text-sm">{scaleRows(t.scale).map((r) => <span key={r.label} className="rounded-full border border-line px-3 py-1"><span className="text-ink-soft">{r.label}:</span> <strong>{r.pct}%</strong></span>)}</div>
          <p className="text-sm text-ink-soft">Commission is worked out on the 10th and paid to the bank account in My details. Track it in <strong className="text-ink">My commission</strong>.</p>
        </section>
      )}

      {t.kinds.length === 0 && <p className="card p-5 text-sm text-ink-soft">There are no pay terms for your role.</p>}

      {t.needed ? <AcceptPayTerms version={t.version} /> : <Link href="/staff" className="btn-secondary">Back to home</Link>}
    </main>
  );
}
