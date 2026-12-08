"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { reviewShortPayment } from "@/app/admin/short-payments/actions";

export function ShortPaymentReview({ id }: { id: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Your note (optional)" aria-label="Review note" className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm" />
      <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        const r = await reviewShortPayment(id, note);
        setBusy(false);
        if (r.ok) router.refresh(); else setErr(r.message);
      }}>Mark reviewed</button>
      {err && <p role="alert" className="w-full text-sm text-red-700">{err}</p>}
    </div>
  );
}
