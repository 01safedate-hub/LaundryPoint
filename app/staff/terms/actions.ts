"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";
import { ALL_STAFF } from "@/lib/staff-roles";

export async function acceptPayTerms(version: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole([...ALL_STAFF]);
  const { error } = await supabase.rpc("accept_pay_terms", { _version: version });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff", "layout");
  return { ok: true, message: "Accepted. Thank you." };
}
