"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { iaError } from "@/lib/inhouse";

export async function setMyTarget(units: number): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole(["delivery_agent"]);
  if (!Number.isInteger(units)) return { ok: false, message: iaError("invalid_target") };
  const { data, error } = await supabase.rpc("ia_set_target", { _units: units });
  if (error) return { ok: false, message: iaError(error.message) };
  revalidatePath("/staff/my-target");
  const r = data as { applies?: string; pct?: number } | null;
  return { ok: true, message: r?.applies === "now" ? `Target saved: ${units} clothes. Hit it and you earn ${r?.pct}%.` : `New target ${units} saved. It starts on ${r?.applies}.` };
}
