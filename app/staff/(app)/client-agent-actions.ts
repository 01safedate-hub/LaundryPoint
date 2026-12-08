"use server";

// Who brought a client. The database (desk_set_client_agent) enforces the rules: an agent or "came by themselves"
// must be chosen, only real field agents can be named, and once recorded only the super admin can change it.
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/roles";
import { friendlyError } from "@/lib/rpc-errors";

const DESK = ["cashier", "secretary", "admin", "super_admin"] as const;
export type AgentOption = { id: string; name: string; phone: string | null };
export type ClientAgent = { set: boolean; agent_id?: string | null; agent_name?: string | null; set_at?: string; set_by_name?: string | null; link_ends?: string | null };
type R = { ok: boolean; message: string };

const MESSAGES: Record<string, string> = {
  choose_agent_or_none: "Choose the agent who brought this client, or choose that they came by themselves.",
  agent_not_found: "That agent could not be found or is not active.",
  client_agent_already_set: "This client's agent is already recorded. Only the super admin can change it.",
  reason_required: "Give a reason for changing the agent (at least 3 characters).",
  customer_is_staff: "Staff accounts cannot be linked to an agent.",
};
const explain = (m: string) => { for (const [k, v] of Object.entries(MESSAGES)) if (m.includes(k)) return v; return friendlyError(m); };

export async function listAgents(): Promise<AgentOption[]> {
  const { supabase } = await requireRole([...DESK]);
  const { data } = await supabase.rpc("desk_agent_list");
  return (Array.isArray(data) ? data : []).map((a) => {
    const x = a as { id: string; name: string | null; phone: string | null };
    return { id: x.id, name: x.name ?? "Agent", phone: x.phone };
  });
}

export async function getClientAgent(customerId: string): Promise<ClientAgent | null> {
  const { supabase } = await requireRole([...DESK]);
  const { data, error } = await supabase.rpc("client_agent", { _customer: customerId });
  if (error) return null;
  return data as unknown as ClientAgent;
}

/** choice: an agent's id, or "none" for "came by themselves". */
export async function setClientAgent(customerId: string, choice: string, note = ""): Promise<R> {
  const { supabase } = await requireRole([...DESK]);
  if (!/^[0-9a-f-]{36}$/i.test(customerId)) return { ok: false, message: "That customer could not be found." };
  if (choice !== "none" && !/^[0-9a-f-]{36}$/i.test(choice)) return { ok: false, message: MESSAGES.choose_agent_or_none };
  const { error } = await supabase.rpc("desk_set_client_agent", {
    _customer: customerId, _agent: choice === "none" ? null : choice, _none: choice === "none", _note: note.trim().slice(0, 200) || null,
  });
  if (error) return { ok: false, message: explain(error.message) };
  revalidatePath("/staff/walkin");
  return { ok: true, message: "Saved." };
}
