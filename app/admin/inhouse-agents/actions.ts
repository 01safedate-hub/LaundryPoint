"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { iaError } from "@/lib/inhouse";

type R = { ok: boolean; message: string };
const ADMIN = ["super_admin", "admin"] as const;
const refresh = () => revalidatePath("/admin/inhouse-agents");

export async function markMonthPaid(userId: string, period: string, reference: string, cancel: boolean): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_ia_mark_paid", { _user: userId, _period: period, _reference: reference.trim().slice(0, 120), _cancel: cancel });
  if (error) return { ok: false, message: iaError(error.message) };
  refresh();
  return { ok: true, message: cancel ? "Cancelled." : "Marked as paid. The agent has been emailed and it is recorded as an expense." };
}

export async function setReferrer(recruit: string, referrer: string | null): Promise<R> {
  const { supabase } = await requireRole(["super_admin"]);
  const { error } = await supabase.rpc("admin_ia_set_referrer", { _recruit: recruit, _referrer: referrer });
  if (error) return { ok: false, message: iaError(error.message) };
  refresh();
  return { ok: true, message: referrer ? "Referral saved." : "Referral removed." };
}
