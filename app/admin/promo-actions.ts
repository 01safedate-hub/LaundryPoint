"use server";

// The promo switch and per-item promo/normal prices. The database (admin_set_promo, admin_set_item_prices)
// checks the role and keeps every price list consistent; these actions only clean input and explain errors.
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

type R = { ok: boolean; message: string };
const MESSAGES: Record<string, string> = {
  promo_above_normal: "The promo price must be more than ₦0 and not above the normal price.",
  invalid_units: "Units must be a whole number from 1 to 5.",
  invalid_amount: "Enter a valid normal price.",
};
const explain = (m: string) => { for (const [k, v] of Object.entries(MESSAGES)) if (m.includes(k)) return v; return friendlyError(m); };
function refresh() { revalidatePath("/admin/promo"); revalidatePath("/admin/prices"); }

export async function setPromo(active: boolean): Promise<R> {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  const { data, error } = await supabase.rpc("admin_set_promo", { _active: active === true });
  if (error) return { ok: false, message: explain(error.message) };
  refresh();
  const d = (data ?? {}) as { items_changed?: number };
  return { ok: true, message: active
    ? `Promo prices are ON. ${d.items_changed ?? 0} item${d.items_changed === 1 ? "" : "s"} now charge the promo price.`
    : `Promo prices are OFF. ${d.items_changed ?? 0} item${d.items_changed === 1 ? "" : "s"} went back to the normal price.` };
}

export async function saveItemPrices(id: string, normalKobo: number, promoKobo: number | null, units: number): Promise<R> {
  const { supabase } = await requireRole(["super_admin", "admin"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, message: "That item could not be found." };
  if (!Number.isSafeInteger(normalKobo) || normalKobo < 0) return { ok: false, message: "Enter a valid normal price." };
  if (promoKobo !== null && (!Number.isSafeInteger(promoKobo) || promoKobo <= 0 || promoKobo > normalKobo)) return { ok: false, message: MESSAGES.promo_above_normal };
  if (!Number.isInteger(units) || units < 1 || units > 5) return { ok: false, message: MESSAGES.invalid_units };
  const { error } = await supabase.rpc("admin_set_item_prices", { _item: id, _normal_kobo: normalKobo, _promo_kobo: promoKobo, _units: units });
  if (error) return { ok: false, message: explain(error.message) };
  refresh();
  return { ok: true, message: "Saved." };
}
