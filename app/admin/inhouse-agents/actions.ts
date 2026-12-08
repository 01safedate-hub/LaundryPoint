"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { iaError } from "@/lib/inhouse";

type R = { ok: boolean; message: string };
const ADMIN = ["super_admin", "admin"] as const;
const refresh = () => revalidatePath("/admin/inhouse-agents");

export async function enrollAgent(userId: string, active: boolean): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_ia_enroll", { _user: userId, _active: active });
  if (error) return { ok: false, message: iaError(error.message) };
  refresh();
  return { ok: true, message: active ? "On target pay. They have been emailed to set their target." : "Taken off target pay." };
}

export async function stopSalary(userId: string): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_ia_stop_salary", { _user: userId });
  if (error) return { ok: false, message: iaError(error.message) };
  refresh();
  return { ok: true, message: "Old salary, weekly bonus and old commission stopped for this agent." };
}

export async function markMonthPaid(userId: string, period: string, reference: string, cancel: boolean): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_ia_mark_paid", { _user: userId, _period: period, _reference: reference.trim().slice(0, 120), _cancel: cancel });
  if (error) return { ok: false, message: iaError(error.message) };
  refresh();
  return { ok: true, message: cancel ? "Cancelled." : "Marked as paid. The agent has been emailed." };
}
