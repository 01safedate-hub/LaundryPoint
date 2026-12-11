"use server";

import { requireRole } from "@/lib/roles";

export type WashedRange = {
  from: string; to: string; days: number; unit: "day" | "week" | "month"; pieces: number; orders: number;
  series: { start: string; end: string; pieces: number; orders: number }[];
  busiest_day: { day: string; pieces: number } | null;
  by_source: Record<string, { pieces: number; orders: number }>;
  top_items: { name: string; pieces: number }[];
};

export async function getWashedRange(from: string, to: string): Promise<{ ok: boolean; message: string; data?: WashedRange }> {
  const { supabase } = await requireRole(["super_admin"]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return { ok: false, message: "Choose both dates." };
  if (from > to) return { ok: false, message: "The start date must be before the end date." };
  const { data, error } = await supabase.rpc("admin_clothes_washed_range", { _from: from, _to: to });
  if (error) return { ok: false, message: error.message.includes("range_too_long") ? "Choose a range of 3 years or less." : "Could not load that range. Please try again." };
  return { ok: true, message: "", data: data as unknown as WashedRange };
}
