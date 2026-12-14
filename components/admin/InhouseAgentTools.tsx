"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { markMonthPaid } from "@/app/admin/inhouse-agents/actions";

type R = { ok: boolean; message: string };
function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  return { busy, msg, run: async (fn: () => Promise<R>) => { setBusy(true); setMsg(null); const r = await fn(); setBusy(false); setMsg(r); if (r.ok) router.refresh(); } };
}
const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.message}</p> : null;

export function MonthPaidControls({ userId, period }: { userId: string; period: string }) {
  const { busy, msg, run } = useRun();
  const [ref, setRef] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} placeholder="Transfer reference" aria-label="Transfer reference" className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm" />
        <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Confirm you have sent this money?")) void run(() => markMonthPaid(userId, period, ref, false)); }}>Mark paid</button>
        <button type="button" className="!px-3 !py-1.5 text-sm text-red-700 underline" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Cancel this payment? Write the reason in the box.")) void run(() => markMonthPaid(userId, period, ref, true)); }}>Cancel</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}
