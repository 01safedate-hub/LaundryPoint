"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { markMonthPaid, setReferrer } from "@/app/admin/inhouse-agents/actions";

type R = { ok: boolean; message: string };
function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  return { busy, msg, run: async (fn: () => Promise<R>) => { setBusy(true); setMsg(null); const r = await fn(); setBusy(false); setMsg(r); if (r.ok) router.refresh(); } };
}
const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.message}</p> : null;

export function MonthPaidControls({ userId, period, requestedAt, canRequest }: { userId: string; period: string; requestedAt: string | null; canRequest: boolean }) {
  const { busy, msg, run } = useRun();
  const [ref, setRef] = useState("");
  if (!requestedAt && canRequest) return <p className="text-sm text-amber-700">Available to the agent. Not requested yet.</p>;
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-emerald-700">{requestedAt ? `Requested on ${new Date(requestedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })}` : "This agent is no longer active, so pay without a request."}</p>
      <div className="flex flex-wrap gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} placeholder="Transfer reference" aria-label="Transfer reference" className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm" />
        <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Confirm you have sent this money?")) void run(() => markMonthPaid(userId, period, ref, false)); }}>Mark paid</button>
        <button type="button" className="!px-3 !py-1.5 text-sm text-red-700 underline" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Cancel this payment? Write the reason in the box.")) void run(() => markMonthPaid(userId, period, ref, true)); }}>Cancel</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}

export function ReferrerForm({ newAgents, agents }: { newAgents: { id: string; name: string | null }[]; agents: { id: string; name: string | null }[] }) {
  const { busy, msg, run } = useRun();
  const [recruit, setRecruit] = useState("");
  const [referrer, setReferrer_] = useState("");
  const cls = "w-full rounded-md border border-line bg-white px-3 py-2 text-sm";
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (window.confirm("Save this referral? Check the names are the right way round.")) void run(() => setReferrer(recruit, referrer)); }}>
      <label className="block text-sm font-medium">New agent<select required value={recruit} onChange={(e) => setRecruit(e.target.value)} className={cls}><option value="">Choose</option>{newAgents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <label className="block text-sm font-medium">Brought by<select required value={referrer} onChange={(e) => setReferrer_(e.target.value)} className={cls}><option value="">Choose</option>{agents.filter((a) => a.id !== recruit).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
      <button className="btn-secondary" disabled={busy}>Save referral</button>
      <Msg m={msg} />
    </form>
  );
}

export function RemoveReferral({ recruit }: { recruit: string }) {
  const { busy, msg, run } = useRun();
  return (<><button type="button" className="text-xs text-red-700 underline" disabled={busy} onClick={() => { if (window.confirm("Remove this referral?")) void run(() => setReferrer(recruit, null)); }}>Remove</button><Msg m={msg} /></>);
}
