import Link from "next/link";
import { requireRole } from "@/lib/roles";
import { loadCompanyBoard } from "@/lib/company";
import { CompanyBoard } from "@/components/staff/CompanyBoard";

export const metadata = { title: "Company money" };
export const dynamic = "force-dynamic";

export default async function CompanyMoneyPage({ searchParams }: { searchParams: Promise<{ cycle?: string }> }) {
  const { supabase, roles } = await requireRole(["super_admin", "admin", "secretary", "cashier", "washer", "inspector", "cleaning_lead", "cleaner", "scheduler", "delivery_agent", "commission_agent"]);
  if (!roles.some((r) => r !== "delivery_agent" && r !== "commission_agent")) {
    return <p className="card p-5 text-sm text-ink-soft">Company money is shown to salaried staff. As a marketing agent, <Link href="/staff/my-target" className="font-semibold underline">My commission</Link> shows everything about your pay.</p>;
  }
  const { cycle } = await searchParams;
  const { board, proofs } = await loadCompanyBoard(supabase, cycle && /^\d{4}-\d{2}-\d{2}$/.test(cycle) ? cycle : null);
  if (!board) return <p role="alert" className="card p-4 text-sm text-red-700">Could not load company money. Please refresh.</p>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Company money</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-soft">
          Open books for the team. Each cycle runs from the 10th to the 9th. It starts in the red by the rent saving and the full salary bill; every naira our clients pay closes the gap.
          Expenses appear here, with their receipts, as soon as the super admin approves them. If the cycle closes in profit, everyone gets 100% of their salary; at a loss, {100 - board.loss_pct}%.
        </p>
      </div>
      <CompanyBoard board={board} proofs={proofs} />
      <p className="card p-4 text-sm text-ink-soft">Have an idea to bring in more clients or cut a cost? <Link href="/staff/suggestions" className="font-semibold text-brand-dark underline">Use the suggestion box</Link>.</p>
    </div>
  );
}
