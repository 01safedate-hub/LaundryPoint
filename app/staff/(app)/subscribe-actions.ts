"use server";

// Senior staff add a customer to a subscription plan after the customer has PAID IN FULL at the desk.
// The database (staff_add_subscription) enforces every rule: roles, payment details, one add at a time,
// next-term booking for current subscribers and the student ID check. These actions only check the role,
// clean the input and explain errors in plain words.
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

const MONEY = ["cashier", "secretary", "admin", "super_admin"] as const;

export type SubCustomer = { id: string; name: string; phone: string | null; email: string | null; walk_in: boolean; active_plan: string | null; plan_ends: string | null };
export type AddResult = {
  ok: boolean; message: string;
  kind?: "new" | "next_term"; plan_name?: string; starts_on?: string; ends_on?: string; amount_kobo?: number; reference?: string; customer_email?: string | null;
};

// Staff-facing wording for codes whose shared message is written for customers.
const STAFF_MESSAGES: Record<string, string> = {
  next_term_already_paid: "This customer's next term is already paid. Nothing was charged.",
  subscription_under_review: "This customer has a student plan waiting for an ID check. Approve or reject it under Student IDs first.",
  school_required: "Enter the name of the school on the student ID.",
  customer_is_staff: "Staff accounts cannot be added to customer plans.",
  customer_restricted: "This customer's account is restricted. Ask the super admin.",
  invalid_payment_mode: "Choose cash, bank transfer or POS.",
  note_required: "Enter the sender's name or transfer reference, or the POS receipt number.",
  note_too_long: "Keep the payment note under 200 characters.",
  invalid_plan_price: "This plan has no price set. Ask the super admin to fix the plan.",
  invalid_billing_period: "Choose how long the customer is paying for.",
  subscription_not_activated: "The plan could not be switched on, so nothing was recorded. Please try again or tell the super admin.",
};
const explain = (msg: string) => {
  for (const [k, v] of Object.entries(STAFF_MESSAGES)) if (msg.includes(k)) return v;
  return friendlyError(msg);
};

export async function searchSubCustomers(q: string): Promise<{ ok: boolean; message: string; rows: SubCustomer[] }> {
  const { supabase } = await requireRole([...MONEY]);
  const term = q.trim();
  if (term.length < 2) return { ok: false, message: "Type at least 2 letters or 4 digits.", rows: [] };
  const { data, error } = await supabase.rpc("staff_find_customers", { _q: term.slice(0, 80) });
  if (error) return { ok: false, message: explain(error.message), rows: [] };
  return { ok: true, message: "", rows: (Array.isArray(data) ? data : []) as unknown as SubCustomer[] };
}

export async function addCustomerToPlan(input: {
  customerId: string; planSlug: string; period: string; mode: string; moneyPoint: string; note: string; school: string; confirmedPaid: boolean;
}): Promise<AddResult> {
  const { supabase } = await requireRole([...MONEY]);
  if (input.confirmedPaid !== true) return { ok: false, message: "Confirm that the customer has paid the full amount first." };
  if (!/^[0-9a-f-]{36}$/i.test(input.customerId)) return { ok: false, message: "Choose a customer first." };
  if (!/^[0-9a-f-]{36}$/i.test(input.moneyPoint)) return { ok: false, message: "Choose where the money went." };
  if (!["monthly", "three_month", "six_month", "yearly"].includes(input.period)) return { ok: false, message: "Choose how long the customer is paying for." };
  if (!["cash", "transfer", "pos"].includes(input.mode)) return { ok: false, message: "Choose cash, bank transfer or POS." };
  const { data, error } = await supabase.rpc("staff_add_subscription", {
    _customer: input.customerId, _plan_slug: input.planSlug, _billing_period: input.period, _mode: input.mode,
    _money_point: input.moneyPoint, _note: input.note.trim().slice(0, 200), _school_name: input.school.trim().slice(0, 120) || undefined,
  });
  if (error) return { ok: false, message: explain(error.message) };
  revalidatePath("/staff/subscribe");
  revalidatePath("/admin/subscriptions");
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true, message: "", kind: r.kind as AddResult["kind"], plan_name: String(r.plan_name ?? ""), starts_on: String(r.starts_on ?? ""),
    ends_on: String(r.ends_on ?? ""), amount_kobo: Number(r.amount_kobo ?? 0), reference: String(r.reference ?? ""), customer_email: (r.customer_email as string | null) ?? null,
  };
}

// Pay later: the customer is added to a plan before paying. Nothing switches on until the money is recorded.
export async function addCustomerToPlanUnpaid(input: { customerId: string; planSlug: string; period: string; note: string; school: string }): Promise<AddResult> {
  const { supabase } = await requireRole([...MONEY]);
  if (!/^[0-9a-f-]{36}$/i.test(input.customerId)) return { ok: false, message: "Choose a customer first." };
  if (!["monthly", "three_month", "six_month", "yearly"].includes(input.period)) return { ok: false, message: "Choose how long the customer is paying for." };
  const { data, error } = await supabase.rpc("staff_add_subscription_unpaid", {
    _customer: input.customerId, _plan_slug: input.planSlug, _billing_period: input.period, _note: input.note.trim().slice(0, 200), _school_name: input.school.trim().slice(0, 120) || undefined,
  });
  if (error) return { ok: false, message: error.message.includes("already_subscribed") ? "This customer already has an active plan. To book their next term they must pay now." : explain(error.message) };
  revalidatePath("/staff/subscribe");
  const r = (data ?? {}) as Record<string, unknown>;
  return { ok: true, message: "", plan_name: String(r.plan_name ?? ""), amount_kobo: Number(r.amount_kobo ?? 0), customer_email: (r.customer_email as string | null) ?? null };
}

export type PendingSub = { id: string; customer: string | null; phone: string | null; plan: string; billing_period: string; amount_kobo: number; created_at: string; by_desk: boolean; active?: boolean };

export async function payPendingSubscription(subId: string, mode: string, moneyPoint: string, note: string): Promise<AddResult> {
  const { supabase } = await requireRole([...MONEY]);
  if (!/^[0-9a-f-]{36}$/i.test(subId) || !/^[0-9a-f-]{36}$/i.test(moneyPoint)) return { ok: false, message: "Choose where the money went." };
  if (!["cash", "transfer", "pos"].includes(mode)) return { ok: false, message: "Choose cash, bank transfer or POS." };
  const { data, error } = await supabase.rpc("staff_pay_pending_subscription", { _subscription: subId, _mode: mode, _money_point: moneyPoint, _note: note.trim().slice(0, 200) });
  if (error) return { ok: false, message: error.message.includes("wrong_state") ? "This plan is no longer waiting for payment. Refresh the page." : explain(error.message) };
  revalidatePath("/staff/subscribe");
  revalidatePath("/admin/subscriptions");
  const r = (data ?? {}) as Record<string, unknown>;
  return { ok: true, message: `Paid. ${String(r.plan_name)} is active from ${String(r.starts_on)} to ${String(r.ends_on)}. Reference: ${String(r.reference)}`, plan_name: String(r.plan_name ?? "") };
}

export async function cancelPendingSubscription(subId: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireRole([...MONEY]);
  const { error } = await supabase.rpc("staff_cancel_pending_subscription", { _subscription: subId, _reason: reason.trim().slice(0, 200) });
  if (error) return { ok: false, message: error.message.includes("note_required") ? "Write why you are cancelling it." : error.message.includes("wrong_state") ? "Already paid or cancelled. Refresh the page." : explain(error.message) };
  revalidatePath("/staff/subscribe");
  return { ok: true, message: "Cancelled." };
}
