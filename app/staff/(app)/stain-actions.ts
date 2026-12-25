"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

const MONEY = ["secretary", "cashier", "admin", "super_admin"] as const;
const ERRORS: Record<string, string> = {
  chemical_required: "Choose which stain remover was used.",
  chemical_not_in_stock: "That stain remover is finished. Choose another, or add the new purchase in Inventory.",
  stain_already_added: "Every piece on this line already has a stain charge.",
  payment_needed_now: "This bill is already settled, so choose how the customer paid for the stain.",
  invalid_amount: "The amount cannot be more than the price for this stain level.",
  reason_required: "Say why you are charging less (at least 5 characters).",
  already_paid: "This stain charge has already been paid, so it cannot be removed.",
  note_required: "Type the sender name, transfer reference or POS receipt number.",
};
const say = (m: string) => Object.entries(ERRORS).find(([k]) => m.includes(k))?.[1] ?? friendlyError(m);

function refresh(orderId: string) {
  revalidatePath(`/staff/walkin/${orderId}`);
  revalidatePath(`/staff/orders/${orderId}`);
}

export async function addStainCharge(input: { orderId: string; itemId: string; level: string; chargedKobo: number; reason: string; mode?: string; moneyPoint?: string; refNote?: string; chemical?: string }): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole([...MONEY]);
  if (!input.itemId) return { ok: false, message: "Choose the clothing item." };
  if (!Number.isFinite(input.chargedKobo) || input.chargedKobo < 0) return { ok: false, message: "Type the amount the customer paid." };
  const { error } = await supabase.rpc("add_stain_charge", {
    _order: input.orderId, _item: input.itemId, _level: input.level, _charged_kobo: Math.round(input.chargedKobo), _reason: input.reason.trim().slice(0, 200),
    ...(input.chemical ? { _chemical: input.chemical } : {}),
    ...(input.mode ? { _mode: input.mode, _money_point: input.moneyPoint, _ref_note: (input.refNote ?? "").trim().slice(0, 100) } : {}),
  });
  if (error) return { ok: false, message: say(error.message) };
  refresh(input.orderId);
  return { ok: true, message: "Stain charge saved." };
}

export async function removeStainCharge(orderId: string, id: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole([...MONEY]);
  const { error } = await supabase.rpc("remove_stain_charge", { _id: id });
  if (error) return { ok: false, message: say(error.message) };
  refresh(orderId);
  return { ok: true, message: "Removed." };
}
