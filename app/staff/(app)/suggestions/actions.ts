"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";
import { ALL_STAFF } from "@/lib/staff-roles";

export async function sendSuggestion(body: string, anonymous: boolean): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole([...ALL_STAFF]);
  const text = body.trim().slice(0, 2000);
  if (text.length < 3) return { ok: false, message: "Write a little more (at least 3 characters)." };
  const { error } = await supabase.rpc("send_suggestion", { _body: text, _anonymous: anonymous });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/suggestions");
  return { ok: true, message: anonymous ? "Sent without your name. Thank you." : "Sent. The super admin will read it and may reply here." };
}
