"use server";

// Everything an external agent can do. The database checks who they are and every rule; these actions only clean
// input and turn error codes into plain words.
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { agentError } from "@/lib/agent";

type R = { ok: boolean; message: string };
const UUID = /^[0-9a-f-]{36}$/i;

async function signedIn() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}
function refresh() { ["/agent", "/agent/clients", "/agent/orders", "/agent/payouts"].forEach((p) => revalidatePath(p)); }

export async function applyAsAgent(v: {
  mode: string; target: number; address: string; area: string; bankName: string; accountNumber: string; accountName: string; ref: string; termsVersion: string; agreed: boolean;
}): Promise<R> {
  const { supabase, user } = await signedIn();
  if (!user) return { ok: false, message: agentError("auth_required") };
  if (v.agreed !== true) return { ok: false, message: "Read and accept the rules first." };
  if (v.address.trim().length < 5) return { ok: false, message: "Enter your address (at least 5 characters)." };
  if (v.bankName.trim().length < 2 || v.accountName.trim().length < 2) return { ok: false, message: "Enter your bank name and account name." };
  if (!/^\d{10}$/.test(v.accountNumber.replace(/\D/g, ""))) return { ok: false, message: agentError("invalid_account_number") };
  const { error } = await supabase.rpc("xa_apply", {
    _mode: v.mode, _target: Math.round(v.target), _address: v.address.trim().slice(0, 300), _area: v.area.trim().slice(0, 80),
    _bank_name: v.bankName.trim().slice(0, 60), _bank_account_number: v.accountNumber, _bank_account_name: v.accountName.trim().slice(0, 80),
    _ref_code: v.ref.trim().slice(0, 6) || null, _terms_version: v.termsVersion,
  });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Application sent." };
}

export async function setNextTarget(units: number): Promise<R> {
  const { supabase } = await signedIn();
  const { data, error } = await supabase.rpc("xa_set_next_target", { _units: Math.round(units) });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  const d = (data ?? {}) as { starts_on?: string };
  return { ok: true, message: `Saved. Your new target starts on Monday ${d.starts_on ?? ""}.` };
}

export async function updateBank(bankName: string, accountNumber: string, accountName: string): Promise<R> {
  const { supabase } = await signedIn();
  const { error } = await supabase.rpc("xa_update_bank", { _bank_name: bankName.trim().slice(0, 60), _bank_account_number: accountNumber, _bank_account_name: accountName.trim().slice(0, 80) });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Bank details saved." };
}

export async function addClient(name: string, phone: string, email: string, whatsappOptIn: boolean): Promise<R & { id?: string }> {
  const { supabase } = await signedIn();
  const { data, error } = await supabase.functions.invoke("external-agent-client", { body: { full_name: name, phone, email, whatsapp_opt_in: whatsappOptIn === true } });
  if (error) {
    let code = error.message;
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") { try { code = (await ctx.json())?.error ?? code; } catch { /* keep */ } }
    return { ok: false, message: agentError(String(code)) };
  }
  refresh();
  return { ok: true, message: "Client added. They will get an email to set their password.", id: (data as { id?: string } | null)?.id };
}

export async function saveDraft(draftId: string | null, customerId: string, items: { item_id: string; qty: number }[], note: string): Promise<R & { id?: string }> {
  const { supabase } = await signedIn();
  if (!UUID.test(customerId)) return { ok: false, message: "Choose the client." };
  const clean = items.filter((i) => UUID.test(i.item_id) && Number.isInteger(i.qty) && i.qty > 0);
  if (clean.length === 0) return { ok: false, message: agentError("no_items") };
  const { data, error } = await supabase.rpc("xa_draft_save", { _draft: draftId && UUID.test(draftId) ? draftId : null, _customer: customerId, _items: clean, _note: note.trim().slice(0, 300) });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Saved.", id: (data as { id?: string } | null)?.id };
}

export async function submitDraft(draftId: string): Promise<R> {
  const { supabase } = await signedIn();
  const { error } = await supabase.rpc("xa_draft_submit", { _draft: draftId });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Sent to the shop." };
}

export async function cancelDraft(draftId: string): Promise<R> {
  const { supabase } = await signedIn();
  const { error } = await supabase.rpc("xa_draft_cancel", { _draft: draftId });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Removed." };
}

export async function requestPickup(address: string, note: string): Promise<R> {
  const { supabase } = await signedIn();
  const { data, error } = await supabase.rpc("xa_request_pickup", { _address: address.trim().slice(0, 300), _note: note.trim().slice(0, 300) });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: `Pickup requested for ${(data as { pieces?: number } | null)?.pieces ?? ""} pieces. We will call you.` };
}

export async function requestWithdrawal(): Promise<R> {
  const { supabase } = await signedIn();
  const { error } = await supabase.rpc("xa_request_withdrawal");
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Withdrawal requested. We will pay you and email you." };
}

export async function savePhoto(path: string): Promise<R> {
  const { supabase, user } = await signedIn();
  if (!user) return { ok: false, message: agentError("auth_required") };
  const { error } = await supabase.rpc("xa_set_photo", { _path: path });
  if (error) return { ok: false, message: error.message.includes("bad_file") ? "The photo did not upload properly. Please try again." : agentError(error.message) };
  revalidatePath("/agent"); revalidatePath("/agent/poster");
  return { ok: true, message: "Photo saved. We will make your poster and email you when it is ready." };
}
