"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";

export async function reviewShortPayment(id: number, note: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const { error } = await supabase.rpc("admin_review_short_payment", { _id: id, _note: note.trim().slice(0, 300) });
  if (error) return { ok: false, message: error.message.includes("wrong_state") ? "Already reviewed. Refresh the page." : "Something went wrong. Please try again." };
  revalidatePath("/admin/short-payments");
  return { ok: true, message: "Marked as reviewed." };
}
