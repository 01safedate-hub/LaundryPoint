"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

const STAFF = ["secretary", "admin", "super_admin"] as const;
const ERRORS: Record<string, string> = {
  name_required: "Type the group and the name.",
  batch_still_open: "Press Finished on the current purchase before adding a new one.",
  invalid_amount: "Check the amount. Stain prices must go up from single spot to extreme.",
  invalid_date: "The date cannot be in the future.",
  batch_used: "This purchase has already been used on an order, so it cannot be cancelled.",
  cycle_closed: "That date is in a pay cycle that is already closed.",
  wrong_state: "This purchase was already finished. Refresh the page.",
  duplicate: "There is already an item with that name in this group.",
};
const say = (m: string) => Object.entries(ERRORS).find(([k]) => m.includes(k))?.[1] ?? friendlyError(m);
type Result = { ok: boolean; message: string };

function done(error: { message: string } | null, message: string): Result {
  if (error) return { ok: false, message: say(error.message) };
  revalidatePath("/staff/inventory");
  return { ok: true, message };
}

export async function saveItem(input: { id: string | null; group: string; name: string; description: string; charged: boolean; photos: string[] }): Promise<Result> {
  const { supabase } = await requireRole([...STAFF]);
  const { error } = await supabase.rpc("inv_save_item", { _id: input.id, _group: input.group.slice(0, 60), _name: input.name.slice(0, 80), _description: input.description.slice(0, 500), _charged: input.charged, _photos: input.photos.slice(0, 6) });
  return done(error, "Saved.");
}

export async function addPurchase(input: { item: string; quantity: string; costKobo: number; boughtOn: string; moneyPoint: string; notDuplicate?: string }): Promise<Result & { matches?: { id: string; label: string; spent_on: string; status: string; by?: string }[] }> {
  const { supabase } = await requireRole([...STAFF]);
  if (!Number.isFinite(input.costKobo) || input.costKobo <= 0) return { ok: false, message: "Type what it cost." };
  const { error } = await supabase.rpc("inv_add_batch", { _item: input.item, _quantity: input.quantity.slice(0, 40), _cost_kobo: Math.round(input.costKobo), _bought_on: input.boughtOn, _money_point: input.moneyPoint, ...(input.notDuplicate ? { _not_duplicate: input.notDuplicate } : {}) });
  if (error?.message.includes("possible_duplicate")) {
    const { data } = await supabase.rpc("expense_duplicate_check", { _amount: Math.round(input.costKobo), _spent_on: input.boughtOn });
    return { ok: false, message: friendlyError(error.message), matches: (data ?? []) as unknown as { id: string; label: string; spent_on: string; status: string; by?: string }[] };
  }
  return done(error, "Purchase saved.");
}

export async function finishPurchase(batch: string): Promise<Result> {
  const { supabase } = await requireRole([...STAFF]);
  const { error } = await supabase.rpc("inv_finish_batch", { _batch: batch });
  return done(error, "Marked as finished.");
}

export async function cancelPurchase(batch: string): Promise<Result> {
  const { supabase } = await requireRole(["super_admin"]);
  const { error } = await supabase.rpc("inv_cancel_batch", { _batch: batch });
  return done(error, "Purchase cancelled.");
}

export async function saveStainPrices(single: number, multiple: number, extreme: number): Promise<Result> {
  const { supabase } = await requireRole(["super_admin"]);
  if (![single, multiple, extreme].every((n) => Number.isFinite(n) && n > 0)) return { ok: false, message: "Type all three prices." };
  const { error } = await supabase.rpc("set_stain_prices", { _single: Math.round(single), _multiple: Math.round(multiple), _extreme: Math.round(extreme) });
  return done(error, "Prices saved.");
}
