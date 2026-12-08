"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";
import { parseLocation } from "@/lib/maps";
import type { Service } from "@/lib/services";
import { SHELF_RE } from "@/lib/shelves";

type R = { ok: boolean; message: string };
const DESK = ["secretary", "admin", "super_admin"] as const;

export async function assignAgent(orderId: string, agentId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("assign_pickup_agent", { _order: orderId, _agent: agentId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Agent assigned. The customer has been told." };
}

export async function showArrivalCode(orderId: string, step: "arrival" | "delivery" = "arrival"): Promise<R & { code?: string }> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  const { data, error } = await supabase.rpc("issue_order_code", { _order: orderId, _step: step });
  if (error) return { ok: false, message: friendlyError(error.message) };
  return { ok: true, message: "", code: String(data) };
}

export async function sendBill(orderId: string, lines: { item: string; qty: number; service?: Service }[]): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  for (const l of lines) {
    const { error } = await supabase.rpc("agent_set_item", { _order: orderId, _item: l.item, _qty: l.qty, _service: l.service ?? "dry_clean" });
    if (error) return { ok: false, message: friendlyError(error.message) };
  }
  const { error } = await supabase.rpc("agent_submit_count", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/jobs/${orderId}`);
  return { ok: true, message: "Bill sent to the customer's phone." };
}

export async function reopenBill(orderId: string): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  const { error } = await supabase.rpc("agent_reopen_count", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/jobs/${orderId}`);
  return { ok: true, message: "Bill withdrawn. You can correct the list." };
}

export async function checkLine(orderId: string, lineId: string, ok: boolean, note: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("check_order_item", { _item: lineId, _ok: ok, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/receiving/${orderId}`);
  return { ok: true, message: "Saved." };
}

export async function receiveOrder(orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("mark_received", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/receiving");
  return { ok: true, message: "Received." };
}

export async function assignDelivery(orderId: string, agentId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("assign_delivery_agent", { _order: orderId, _agent: agentId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Delivery agent assigned. The customer has been told." };
}

export async function redispatch(orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("redispatch_delivery", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Back in the delivery queue." };
}

const cleanShelves = (shelves: string[]) => Array.from(new Set(shelves.map((s) => s.replace(/\s+/g, "").toUpperCase()).filter(Boolean)));

export async function hubStep(orderId: string, step: "wash" | "ready", shelves: string[] = []): Promise<R> {
  const { supabase } = await requireRole(["washer", ...DESK]);
  let error;
  if (step === "wash") ({ error } = await supabase.rpc("start_washing", { _order: orderId }));
  else {
    const list = cleanShelves(shelves);
    if (list.length === 0) return { ok: false, message: "Choose the shelf where the clothes are kept." };
    if (list.some((s) => !SHELF_RE.test(s))) return { ok: false, message: "Shelves run from A1 to G9." };
    ({ error } = await supabase.rpc("mark_ready", { _order: orderId, _shelves: list }));
  }
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/hub");
  revalidatePath("/staff/shelves");
  return { ok: true, message: step === "wash" ? "Washing started." : "Marked ready. The customer can pay for delivery." };
}

export async function moveShelves(orderId: string, shelves: string[]): Promise<R> {
  const { supabase } = await requireRole(["washer", "cashier", ...DESK]);
  const list = cleanShelves(shelves);
  if (list.length === 0) return { ok: false, message: "Choose at least one shelf." };
  if (list.some((s) => !SHELF_RE.test(s))) return { ok: false, message: "Shelves run from A1 to G9." };
  const { error } = await supabase.rpc("set_order_shelves", { _order: orderId, _shelves: list });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/shelves");
  revalidatePath(`/staff/orders/${orderId}`);
  return { ok: true, message: `Moved to ${list.join(", ")}.` };
}

export async function failedDelivery(orderId: string, outcome: string, note: string): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", ...DESK]);
  const { error } = await supabase.rpc("report_failed_delivery", { _order: orderId, _outcome: outcome, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/jobs/${orderId}`);
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Logged. The office will follow up with the customer." };
}

export async function correctLine(orderId: string, lineId: string, newItem: string, note: string): Promise<R & { due?: number }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("correct_order_item", { _line: lineId, _new_item: newItem, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/receiving/${orderId}`);
  return { ok: true, message: "Corrected.", due: Number((data as { due_kobo?: number } | null)?.due_kobo ?? 0) };
}

export async function cancelPaidOrder(orderId: string, refundPickup: boolean, note: string): Promise<R & { refund?: number }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("cancel_paid_order", { _order: orderId, _refund_pickup: refundPickup, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Cancelled.", refund: Number((data as { refund_kobo?: number } | null)?.refund_kobo ?? 0) };
}

export async function failedPickup(orderId: string, reason: string, note: string): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  const { error } = await supabase.rpc("report_failed_pickup", { _order: orderId, _reason: reason, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/jobs");
  return { ok: true, message: "Logged. The office will call the customer and send another agent." };
}

export async function logContact(orderId: string, outcome: string, note: string, promisedIso: string | null): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("log_contact", { _order: orderId, _outcome: outcome, _note: note, _promised: promisedIso as string });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Call logged." };
}

export async function deskResolveIssue(id: string, action: "resolve" | "reject" | "escalate", text: string, naira: number): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const kobo = Math.round((Number.isFinite(naira) ? naira : 0) * 100);
  const { data, error } = await supabase.rpc("desk_resolve_issue", { _id: id, _action: action, _text: text, _comp_kobo: kobo });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/issues");
  return { ok: true, message: (data as { result?: string } | null)?.result === "escalated" ? "Sent to the super admin." : "Saved. The customer has been told." };
}

export async function saveShiftTemplate(staff: string, weekday: number, start: string | null, end: string | null, active: boolean): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("set_shift_template", { _staff: staff, _weekday: weekday, _start: start as string, _end: end as string, _active: active });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/roster");
  return { ok: true, message: "Saved." };
}

export async function makeShifts(days: number): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const from = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
  const to = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date(Date.now() + Math.min(Math.max(days, 1), 60) * 86400000));
  const { data, error } = await supabase.rpc("generate_shifts", { _from: from, _to: to });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/roster");
  return { ok: true, message: Number(data) > 0 ? `${data} shift${Number(data) === 1 ? "" : "s"} added.` : "Nothing new to add. Every planned shift already exists." };
}

export async function addOneShift(staff: string, date: string, start: string, end: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("add_shift", { _staff: staff, _date: date, _start: start, _end: end });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/roster");
  return { ok: true, message: "Shift added." };
}

export async function cancelShift(id: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { data: s } = await supabase.from("shifts").select("starts_at").eq("id", id).maybeSingle();
  if (!s || new Date(s.starts_at).getTime() <= Date.now()) return { ok: false, message: "Only shifts that have not started can be removed." };
  const { count } = await supabase.from("attendance").select("id", { count: "exact", head: true }).eq("shift_id", id);
  if ((count ?? 0) > 0) return { ok: false, message: "This shift already has a check-in and cannot be removed." };
  const { error } = await supabase.from("shifts").delete().eq("id", id);
  if (error) return { ok: false, message: "Could not remove the shift." };
  revalidatePath("/staff/roster");
  return { ok: true, message: "Shift removed." };
}

export async function pingLocation(orderId: string, lat: number, lng: number, accuracy: number): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, message: friendlyError("invalid_location") };
  const { error } = await supabase.rpc("agent_ping", { _order: orderId, _lat: lat, _lng: lng, _accuracy: Number.isFinite(accuracy) ? accuracy : 0 });
  return error ? { ok: false, message: friendlyError(error.message) } : { ok: true, message: "" };
}

// ---------- walk-in orders made at the desk ----------
export async function findDeskCustomers(q: string): Promise<{ ok: boolean; message: string; rows: { id: string; name: string; phone: string | null; is_walk_in: boolean; orders: number; plan?: string | null }[] }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("desk_find_customer", { _q: q.slice(0, 60) });
  if (error) return { ok: false, message: friendlyError(error.message), rows: [] };
  return { ok: true, message: "", rows: (data ?? []) as never };
}

export async function addWalkinCustomer(name: string, phone: string, email = "", whatsappOptIn = false): Promise<R & { id?: string }> {
  const { supabase } = await requireRole([...DESK]);
  const n = name.trim(); const digits = phone.replace(/\D/g, "");
  if (n.length < 2 || n.length > 80) return { ok: false, message: "Enter the customer's name." };
  if (digits.length < 10 || digits.length > 15) return { ok: false, message: "Enter a phone number with 10 to 15 digits." };
  const { data, error } = await supabase.functions.invoke("desk-walkin", { body: { full_name: n, phone: phone.trim(), whatsapp_opt_in: whatsappOptIn === true, ...(email.trim() ? { email: email.trim() } : {}) } });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") { try { code = (await ctx.json())?.error ?? code; } catch { /* keep */ } }
    return { ok: false, message: friendlyError(String(code)) };
  }
  const id = (data as { id?: string } | null)?.id;
  return id ? { ok: true, message: "", id } : { ok: false, message: "Something went wrong. Please try again." };
}

export async function startWalkin(customerId: string, notes: string): Promise<R & { id?: string }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("desk_create_walkin_order", { _customer: customerId, _notes: notes.trim().slice(0, 300) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/walkin");
  return { ok: true, message: "", id: String(data) };
}

export async function startPlanDropoff(customerId: string, notes: string): Promise<R & { id?: string }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("desk_create_subscription_dropoff", { _customer: customerId, _notes: notes.trim().slice(0, 300) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/walkin");
  return { ok: true, message: "", id: String(data) };
}

export async function deskSendCount(orderId: string, lines: { item: string; qty: number; service?: Service }[], instant: { item: string; qty: number; service?: Service }[] = []): Promise<R & { orderId?: string }> {
  const { supabase } = await requireRole([...DESK]);
  for (const l of lines) {
    const { error } = await supabase.rpc("desk_set_item", { _order: orderId, _item: l.item, _qty: l.qty, _service: l.service ?? "dry_clean" });
    if (error) return { ok: false, message: friendlyError(error.message) };
  }
  const inst = instant.filter((l) => l.qty > 0);
  let child: string | null = null;
  if (inst.length) {
    const { data, error } = await supabase.rpc("desk_split_instant", { _order: orderId, _lines: inst });
    if (error) return { ok: false, message: friendlyError(error.message) };
    if (data && String(data) !== orderId) child = String(data);
  }
  const { error } = await supabase.rpc("desk_submit_count", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  if (child) {
    const r2 = await supabase.rpc("desk_submit_count", { _order: child });
    if (r2.error) return { ok: false, message: friendlyError(r2.error.message) };
    revalidatePath(`/staff/walkin/${child}`);
  }
  revalidatePath(`/staff/walkin/${orderId}`);
  revalidatePath("/staff/walkin");
  return { ok: true, message: "Bill ready.", orderId };
}

export async function deskAddItem(category: string, name: string, priceNaira: number, description: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const kobo = Math.round(Number(priceNaira) * 100);
  if (!Number.isFinite(kobo) || kobo < 100 || kobo > 100_000_000) return { ok: false, message: friendlyError("invalid_amount") };
  const { error } = await supabase.rpc("desk_add_item", { _category: category, _name: name.trim().slice(0, 80), _price_kobo: kobo, _description: description.trim().slice(0, 300) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/walkin", "layout");
  return { ok: true, message: "Item added." };
}

export async function deskRequestDelivery(orderId: string, address: string, where: string): Promise<R & { fare?: number }> {
  const { supabase } = await requireRole([...DESK]);
  const a = address.trim().slice(0, 300);
  if (a.length < 5) return { ok: false, message: friendlyError("address_required") };
  const pin = await parseLocation(where);
  if (!pin) return { ok: false, message: "We could not read that location. Paste the Google Maps link or the two numbers the customer sent on WhatsApp, for example 6.2510, 7.1003." };
  const { data, error } = await supabase.rpc("desk_request_delivery", { _order: orderId, _lat: pin.lat, _lng: pin.lng, _address: a });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "", fare: Number((data as { fare_kobo?: number; delivery_fare_kobo?: number } | null)?.delivery_fare_kobo ?? (data as { fare_kobo?: number } | null)?.fare_kobo ?? 0) };
}

export async function deskCancelDelivery(orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("desk_cancel_delivery", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Delivery cancelled." };
}

export async function deskPayDelivery(orderId: string, mode: "cash" | "transfer" | "pos", moneyPoint: string, note: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  if (!["cash", "transfer", "pos"].includes(mode)) return { ok: false, message: "Choose how the customer paid." };
  const { error } = await supabase.rpc("desk_pay_delivery", { _order: orderId, _mode: mode, _money_point: moneyPoint, _note: note.trim().slice(0, 200) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Delivery fee recorded. You can now assign a rider." };
}

export async function deskPayLink(orderId: string, provider: "paystack" | "flutterwave"): Promise<R & { url?: string }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.functions.invoke("desk-pay-link", { body: { order_id: orderId, provider } });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") { try { code = (await ctx.json())?.error ?? code; } catch { /* keep */ } }
    return { ok: false, message: friendlyError(String(code)) };
  }
  const url = (data as { url?: string } | null)?.url;
  return url ? { ok: true, message: "", url } : { ok: false, message: "Something went wrong. Please try again." };
}

export async function deskUpgradeCustomer(customerId: string, email: string, orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.functions.invoke("desk-walkin", { body: { upgrade_id: customerId, email: email.trim() } });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") { try { code = (await ctx.json())?.error ?? code; } catch { /* keep */ } }
    return { ok: false, message: friendlyError(String(code)) };
  }
  if (!(data as { ok?: boolean } | null)?.ok) return { ok: false, message: "Something went wrong. Please try again." };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Done. We emailed them a link to choose a password." };
}

export async function deskReopenCount(orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("desk_reopen_count", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Reopened." };
}

export async function deskTakePayment(orderId: string, mode: "cash" | "transfer" | "pos", moneyPoint: string, note: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  if (!["cash", "transfer", "pos"].includes(mode)) return { ok: false, message: "Choose how the customer paid." };
  const { error } = await supabase.rpc("desk_record_payment", { _order: orderId, _mode: mode, _money_point: moneyPoint, _note: note.trim().slice(0, 200) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Payment recorded." };
}

export async function deskHandover(orderId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { data: order, error: lookupError } = await supabase.from("orders").select("source").eq("id", orderId).maybeSingle();
  if (lookupError || !order) return { ok: false, message: "This order could not be found. Refresh the page and try again." };
  const { error } = order.source === "one_time"
    ? await supabase.rpc("confirm_one_time_collection" as never, { _order: orderId } as never)
    : await supabase.rpc("desk_handover", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  revalidatePath(`/orders/${orderId}`);
  revalidatePath("/staff/walkin");
  return { ok: true, message: "Collection handover confirmed." };
}

export async function deskCancelWalkin(orderId: string, note: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("desk_cancel_walkin", { _order: orderId, _note: note.trim().slice(0, 200) });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/walkin");
  return { ok: true, message: "Cancelled." };
}

export async function deskSetInstant(orderId: string, on: boolean): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("desk_set_instant", { _order: orderId, _on: on });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: on ? "Instant added." : "Instant removed." };
}

export async function flagStain(orderId: string, itemId: string | null, itemName: string, path: string, note: string): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "secretary", "admin", "super_admin"]);
  const { error } = await supabase.rpc("flag_stain", { _order: orderId, _item: (itemId || null) as string, _item_name: itemName, _path: path, _note: note });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath(`/staff/jobs/${orderId}`);
  revalidatePath(`/staff/walkin/${orderId}`);
  revalidatePath(`/orders/${orderId}`);
  return { ok: true, message: "Stain recorded. The customer has been told." };
}

export async function addClient(v: { name: string; email: string; phone: string }): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent", "admin", "super_admin"]);
  const { data, error } = await supabase.functions.invoke("agent-add-client", { body: { full_name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim() } });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") { try { code = (await ctx.json())?.error ?? code; } catch { /* keep */ } }
    return { ok: false, message: friendlyError(String(code)) };
  }
  if (!(data as { ok?: boolean } | null)?.ok) return { ok: false, message: "Something went wrong. Please try again." };
  revalidatePath("/staff/referrals");
  return { ok: true, message: "Added. We sent them an email to choose a password." };
}

export async function claimOwnClientReturn(orderId: string): Promise<R> {
  const { supabase: client } = await requireRole(["delivery_agent", "commission_agent"]);
  const supabase = client as any;
  const { error } = await supabase.rpc("claim_own_client_return", { _order: orderId });
  if (error) return { ok: false, message: friendlyError(error.message) };
  revalidatePath("/staff/jobs");
  revalidatePath(`/staff/jobs/${orderId}`);
  revalidatePath("/staff/dispatch");
  return { ok: true, message: "Return delivery assigned to you. Follow the delivery code process and do not collect cash." };
}

export async function resendClientInvite(inviteId: string): Promise<R> {
  const { supabase } = await requireRole(["delivery_agent", "commission_agent"]);
  const { data, error } = await supabase.functions.invoke("agent-resend-client-invite", {
    body: { invite_id: inviteId },
  });
  if (error) return { ok: false, message: friendlyError(error.message) };
  const result = data as { ok?: boolean; error?: string; resend_count?: number } | null;
  if (!result?.ok) return { ok: false, message: friendlyError(result?.error ?? "resend_failed") };
  revalidatePath("/staff/referrals");
  return { ok: true, message: `Invitation resent. ${result.resend_count ?? 0} of 2 resends used.` };
}

const SHORT_REASONS = ["refused_price", "damaged_or_stained", "missing_item", "late", "agreed_discount", "other"];
export async function deskShortPayment(orderId: string, paidNaira: number, mode: "cash" | "transfer" | "pos", moneyPoint: string, reason: string, note: string, refNote: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  if (!Number.isFinite(paidNaira) || paidNaira < 0) return { ok: false, message: "Type how much the client actually paid (0 if nothing)." };
  if (!SHORT_REASONS.includes(reason)) return { ok: false, message: "Choose a reason." };
  if (note.trim().length < 5) return { ok: false, message: "Explain what happened (at least 5 characters)." };
  const { error } = await supabase.rpc("desk_record_short_payment", {
    _order: orderId, _paid_kobo: Math.round(paidNaira * 100), _mode: mode, _money_point: moneyPoint, _reason: reason, _note: note.trim().slice(0, 500), _ref_note: refNote.trim().slice(0, 120),
  });
  if (error) {
    if (error.message.includes("invalid_amount")) return { ok: false, message: "The amount paid must be less than what the client owes. If they paid in full, use the normal payment button." };
    if (error.message.includes("note_required")) return { ok: false, message: "Add the reason, and for transfer or POS the sender name or receipt number." };
    return { ok: false, message: friendlyError(error.message) };
  }
  revalidatePath(`/staff/walkin/${orderId}`);
  return { ok: true, message: "Saved. The difference has been noted and the manager has been told." };
}
