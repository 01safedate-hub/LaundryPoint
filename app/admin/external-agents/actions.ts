"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { agentError } from "@/lib/agent";

type R = { ok: boolean; message: string };
const ADMIN = ["super_admin", "admin"] as const;
const DESK = ["secretary", "admin", "super_admin"] as const;
function refresh() { revalidatePath("/admin/external-agents"); revalidatePath("/staff/agent-dropoffs"); }

export async function reviewAgent(agentId: string, decision: string, note: string): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { data, error } = await supabase.rpc("admin_xa_review", { _agent: agentId, _decision: decision, _note: note.trim().slice(0, 300) || null });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: `Done: ${(data as { status?: string } | null)?.status ?? "saved"}. The agent has been emailed.` };
}

export async function markHubVisit(agentId: string): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("admin_xa_hub_visit", { _agent: agentId });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "Hub visit recorded." };
}

export async function markPayout(payoutId: string, reference: string, cancel: boolean): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_xa_mark_paid", { _payout: payoutId, _reference: reference.trim().slice(0, 120), _cancel: cancel });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: cancel ? "Payout cancelled; the money is back in the agent's wallet." : "Marked as paid. The agent has been emailed." };
}

export async function receiveDraft(draftId: string): Promise<R & { orderId?: string }> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("desk_xa_receive", { _draft: draftId });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: "", orderId: String(data) };
}

export async function closePickup(pickupId: string, cancel: boolean): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  const { error } = await supabase.rpc("desk_xa_pickup_done", { _pickup: pickupId, _cancel: cancel });
  if (error) return { ok: false, message: agentError(error.message) };
  refresh();
  return { ok: true, message: cancel ? "Pickup cancelled." : "Pickup marked done." };
}

export async function savePoster(agentId: string, path: string): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_xa_set_poster", { _agent: agentId, _path: path });
  if (error) return { ok: false, message: error.message.includes("bad_file") ? "The poster did not upload properly. Please try again." : agentError(error.message) };
  refresh();
  return { ok: true, message: "Poster saved. The partner has been emailed to download it." };
}

export async function markMaterialsGiven(agentId: string): Promise<R> {
  const { supabase } = await requireRole([...ADMIN]);
  const { error } = await supabase.rpc("admin_xa_materials_given", { _agent: agentId });
  if (error) return { ok: false, message: error.message.includes("not_eligible") ? "They have not reached their target enough times yet." : error.message.includes("wrong_state") ? "Already marked as given." : agentError(error.message) };
  refresh();
  return { ok: true, message: "Marked as given." };
}
