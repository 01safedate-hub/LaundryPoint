"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cancelUnpaidOrder } from "@/app/staff/(app)/pay-later-actions";

/** Cancel an old unpaid order that is not real (never came in, duplicate, test). Reason required; admin is told. */
export function CancelUnpaid({ orderId, orderNo }: { orderId: string; orderNo: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!open) return <button type="button" className="text-xs font-medium text-red-700 underline" onClick={() => setOpen(true)}>Cancel order</button>;
  return (
    <form className="mt-2 flex w-full flex-wrap gap-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!window.confirm(`Cancel order #${orderNo}? Only do this if the order is not real (never came in, duplicate or test).`)) return;
      setBusy(true); setErr(null);
      const r = await cancelUnpaidOrder(orderId, reason);
      setBusy(false);
      if (r.ok) router.refresh(); else setErr(r.message);
    }}>
      <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Why? e.g. never came in, duplicate of #45" aria-label={`Reason for cancelling order ${orderNo}`} className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm" />
      <button className="btn-secondary !px-3 !py-1.5" disabled={busy || reason.trim().length < 5}>{busy ? "Cancelling" : "Cancel order"}</button>
      <button type="button" className="text-sm underline" onClick={() => setOpen(false)}>Back</button>
      {err && <p role="alert" className="w-full text-sm text-red-700">{err}</p>}
    </form>
  );
}
