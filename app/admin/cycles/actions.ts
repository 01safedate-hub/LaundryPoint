"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

type R = { ok: boolean; message: string };
const refresh = () => { revalidatePath("/admin/cycles"); revalidatePath("/admin"); revalidatePath("/staff/company"); };

export async function closeCycle(cycle: string): Promise<R> {
  const { supabase } = await requireRole(["super_admin"]);
  const { data, error } = await supabase.rpc("admin_cycle_close", { _cycle: cycle });
  if (error) return { ok: false, message: friendlyError(error.message) };
  refresh();
  const d = data as unknown as { result: string; pct: number; people: number };
  return { ok: true, message: `Closed ${d.result === "profit" ? "in profit" : "at a loss"}: ${d.pct}% salary. ${d.people} staff have been emailed their salary.` };
}

export async function markSalariesPaid(cycle: string, reference: string): Promise<R> {
  const { supabase } = await requireRole(["super_admin"]);
  const { error } = await supabase.rpc("admin_cycle_mark_paid", { _cycle: cycle, _reference: reference.trim().slice(0, 120) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  refresh();
  return { ok: true, message: "Marked as paid. Savings are recorded, the Salaries expense is booked and everyone has been told." };
}

export async function paySalaryPerson(cycle: string, userId: string, reference: string): Promise<R> {
  const { supabase } = await requireRole(["super_admin"]);
  const { data, error } = await supabase.rpc("admin_cycle_pay_person", { _cycle: cycle, _user: userId, _reference: reference.trim().slice(0, 120) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  refresh();
  const d = data as unknown as { savings_total_kobo: number; cycle_done: boolean };
  return { ok: true, message: `Marked paid and told them. Their savings now total ₦${Math.round(d.savings_total_kobo / 100).toLocaleString("en-NG")}.${d.cycle_done ? " Everyone in this cycle is now paid." : ""}` };
}
