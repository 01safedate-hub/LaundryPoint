"use client";

import { useEffect, useState } from "react";
import { getClientAgent, listAgents, setClientAgent, type AgentOption, type ClientAgent } from "@/app/staff/(app)/client-agent-actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { longDate } from "@/lib/money";

/** Loads the agent list once. */
export function useAgents() {
  const [agents, setAgents] = useState<AgentOption[] | null>(null);
  useEffect(() => { let on = true; void listAgents().then((a) => { if (on) setAgents(a); }); return () => { on = false; }; }, []);
  return agents;
}

/** Required choice: which agent brought this client, or "none" (came by themselves). Value is an agent id, "none" or "". */
export function BroughtByPicker({ id, value, onChange, agents }: { id: string; value: string; onChange: (v: string) => void; agents: AgentOption[] | null }) {
  const [q, setQ] = useState("");
  const list = (agents ?? []).filter((a) => !q.trim() || `${a.name} ${a.phone ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className={labelCls}>Who brought this client? <span className="text-red-700">(required)</span></label>
      {(agents?.length ?? 0) > 6 && <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search agents" placeholder="Search agent name or phone" className={inputCls} />}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} required className={inputCls} disabled={agents === null}>
        <option value="">{agents === null ? "Loading agents…" : "Choose the agent"}</option>
        <option value="none">Nobody: they came by themselves</option>
        {list.map((a) => <option key={a.id} value={a.id}>{a.name}{a.phone ? ` · ${a.phone}` : ""}</option>)}
      </select>
      <p className="text-xs text-ink-mute">The agent earns on this client&apos;s orders for one year. Check the agent&apos;s book before choosing.</p>
    </div>
  );
}

/** On an order page: shows who brought the client, or lets the desk record it if nobody has yet. */
export function ClientAgentPanel({ customerId, canChange }: { customerId: string; canChange: boolean }) {
  const [info, setInfo] = useState<ClientAgent | null | undefined>(undefined);
  const agents = useAgents();
  const [choice, setChoice] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const load = () => void getClientAgent(customerId).then(setInfo);
  useEffect(load, [customerId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (info === undefined) return <p className="text-sm text-ink-mute">Loading who brought this client…</p>;
  if (info === null) return null;
  const showForm = !info.set || editing;
  return (
    <section aria-label="Who brought this client" className={`rounded-md border p-4 text-sm ${info.set ? "border-line" : "border-amber-300 bg-amber-50"}`}>
      {info.set && !editing && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <p>
            <strong>Brought by:</strong> {info.agent_name ?? "Nobody (came by themselves)"}
            {info.link_ends && <span className="block text-xs text-ink-mute">Agent earns on this client until {longDate(info.link_ends)}.</span>}
            {info.set_by_name && <span className="block text-xs text-ink-mute">Recorded by {info.set_by_name}{info.set_at ? ` on ${longDate(info.set_at)}` : ""}.</span>}
          </p>
          {canChange && <button type="button" className="text-sm font-medium text-brand-dark underline" onClick={() => setEditing(true)}>Change</button>}
        </div>
      )}
      {showForm && (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!choice) return;
          setBusy(true); setMsg(null);
          const r = await setClientAgent(customerId, choice, note);
          setBusy(false); setMsg(r);
          if (r.ok) { setEditing(false); load(); }
        }}>
          {!info.set && <p className="font-medium text-amber-900">Nobody has recorded who brought this client yet.</p>}
          <BroughtByPicker id={`cap-${customerId}`} value={choice} onChange={setChoice} agents={agents} />
          {editing && <div><label htmlFor={`can-${customerId}`} className={labelCls}>Reason for the change</label><input id={`can-${customerId}`} value={note} onChange={(e) => setNote(e.target.value)} required minLength={3} maxLength={200} className={inputCls} /></div>}
          <div className="flex gap-2">
            <button className="btn-primary" disabled={busy || !choice}>{busy ? "Saving" : "Save"}</button>
            {editing && <button type="button" className="btn-secondary" onClick={() => setEditing(false)}>Cancel</button>}
          </div>
        </form>
      )}
      {msg && !msg.ok && <p role="alert" className="mt-2 text-sm text-red-700">{msg.message}</p>}
    </section>
  );
}
