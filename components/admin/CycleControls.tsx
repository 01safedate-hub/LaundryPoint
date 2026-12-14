"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { closeCycle, markSalariesPaid, paySalaryPerson } from "@/app/admin/cycles/actions";

type R = { ok: boolean; message: string };
const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.message}</p> : null;

export function CloseCycleButton({ cycle, label, result, disabled }: { cycle: string; label: string; result: string; disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  return (
    <div className="space-y-2">
      <button type="button" className="btn-primary" disabled={busy || disabled} onClick={async () => {
        if (!window.confirm(`Close ${label}?\n\n${result}\n\nThis locks the cycle (no expense dated in it can be added or changed) and emails every salaried staff member their salary.`)) return;
        setBusy(true); const r = await closeCycle(cycle); setBusy(false); setMsg(r); if (r.ok) router.refresh();
      }}>{busy ? "Closing" : "Close this cycle"}</button>
      <Msg m={msg} />
    </div>
  );
}

export function MarkSalariesPaid({ cycle, total }: { cycle: string; total: string }) {
  const router = useRouter();
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} placeholder="Payment reference or note" aria-label="Payment reference" className="min-w-0 flex-1 rounded-md border border-line bg-white px-3 py-2 text-sm" />
        <button type="button" className="btn-primary" disabled={busy || ref.trim().length < 3} onClick={async () => {
          if (!window.confirm(`Confirm you have paid everyone still unpaid (take-home amounts as listed, ${total} in salaries for the cycle)?\n\nEach person's savings will be recorded and they will be told their savings total.`)) return;
          setBusy(true); const r = await markSalariesPaid(cycle, ref); setBusy(false); setMsg(r); if (r.ok) router.refresh();
        }}>{busy ? "Saving" : "Mark everyone paid"}</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}

export function PayPersonButton({ cycle, userId, name, amount }: { cycle: string; userId: string; name: string; amount: string }) {
  const router = useRouter();
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  if (msg?.ok) return <Msg m={msg} />;
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} placeholder="Reference" aria-label={`Payment reference for ${name}`} className="w-28 min-w-0 rounded-md border border-line bg-white px-2 py-1 text-sm" />
        <button type="button" className="btn-primary !px-3 !py-1" disabled={busy || ref.trim().length < 3} onClick={async () => {
          if (!window.confirm(`Confirm you have sent ${amount} to ${name}?\n\nThey will be told, and their savings for this cycle recorded.`)) return;
          setBusy(true); const r = await paySalaryPerson(cycle, userId, ref); setBusy(false); setMsg(r); if (r.ok) router.refresh();
        }}>{busy ? "…" : "Paid"}</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}
