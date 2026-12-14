"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

export async function answerSuggestion(id: string, status: "new" | "read" | "done", reply: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole(["super_admin"]);
  const { error } = await supabase.rpc("admin_answer_suggestion", { _id: id, _status: status, _reply: reply.trim().slice(0, 2000) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/admin/suggestions");
  return { ok: true, message: reply.trim() ? "Reply sent." : "Saved." };
}
