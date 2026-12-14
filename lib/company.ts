import type { SupabaseClient } from "@supabase/supabase-js";
import type { Proof } from "@/lib/proofs";

/** One business cycle (10th to the 9th), as staff and the super admin see it. */
export type CycleFigures = {
  cycle_start: string; cycle_end: string; days: number; days_gone: number; days_left: number; over: boolean;
  revenue_kobo: number; company_revenue_kobo: number; company_costs_kobo: number; rent_kobo: number; rent_full_kobo?: number; rent_per_day_kobo: number; rent_accrued_kobo: number;
  salary_full_kobo: number; salary_half_kobo: number; headcount: number; commission_kobo: number; expenses_kobo: number;
  costs_kobo: number; profit_kobo: number; clothes: number; avg_item_kobo: number | null; net_item_kobo: number | null;
  clothes_needed: number | null; projected_profit_kobo: number | null; loss_pct: number;
  closed: boolean; result: "profit" | "loss" | null; salary_pct: number | null; closed_at: string | null; salaries_paid_at: string | null;
};
export type BoardExpense = {
  id: string; label: string; category: string | null; spent_on: string; amount_kobo: number; note: string | null; auto: boolean;
  proofs: { id: string; kind: string; path: string }[];
};
export type CycleHistory = { cycle_start: string; cycle_end: string; revenue_kobo: number; costs_kobo: number; profit_kobo: number; result: "profit" | "loss"; salary_pct: number; salaries_paid_at: string | null };
export type CompanyBoard = CycleFigures & {
  current_cycle: string; admin?: boolean;
  me: { full_kobo: number; savings_pct: number; pct: number | null; due_kobo: number | null; savings_kobo: number | null; take_home_kobo: number | null; paid_at?: string | null; savings_total_kobo?: number } | null;
  expenses: BoardExpense[];
  rent_days?: { spent_on: string; amount_kobo: number }[];
  history: CycleHistory[];
};

/** Board data plus short-lived links to every expense proof. */
export async function loadCompanyBoard(supabase: SupabaseClient, cycle?: string | null) {
  const { data, error } = await supabase.rpc("company_board", { _cycle: cycle ?? null });
  if (error || !data) return { board: null as CompanyBoard | null, proofs: new Map<string, Proof[]>() };
  const board = data as unknown as CompanyBoard;
  const paths = board.expenses.flatMap((e) => e.proofs.map((p) => p.path));
  const { data: signed } = paths.length ? await supabase.storage.from("expense-evidence").createSignedUrls(paths, 600) : { data: [] };
  const urlByPath = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const proofs = new Map<string, Proof[]>(board.expenses.map((e) => [e.id, e.proofs.map((p) => ({ id: p.id, kind: p.kind, url: urlByPath.get(p.path) ?? null }))]));
  return { board, proofs };
}
