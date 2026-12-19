"use server";

import { requireRole } from "@/lib/roles";

export type ProfitMonth = {
  month: string; end: string; to_date: string; revenue_kobo: number; gross_kobo: number; commission_kobo: number; new: boolean; by_mode: Record<string, number>;
  costs: { category: string; kobo: number; count: number; items: { label: string; kobo: number; on: string; auto: boolean }[] }[];
  costs_kobo: number; salary_now_kobo: number; salary_now_count: number;
  months: { month: string; end: string; revenue_kobo: number; costs_kobo: number }[];
};

export async function getProfitMonth(month: string): Promise<{ ok: boolean; message: string; data?: ProfitMonth }> {
  const { supabase } = await requireRole(["super_admin"]);
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, message: "Choose a month." };
  const { data, error } = await supabase.rpc("admin_profit_month", { _month: `${month}-10` });
  if (error) return { ok: false, message: "Could not load that month. Please try again." };
  return { ok: true, message: "", data: data as unknown as ProfitMonth };
}
