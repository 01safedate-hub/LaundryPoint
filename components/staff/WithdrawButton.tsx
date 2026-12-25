"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { iaError } from "@/lib/inhouse";

export function WithdrawButton({ amount }: { amount: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-2">
      <button type="button" className="btn-primary" disabled={busy} onClick={async () => {
        if (!window.confirm(`Request ${amount} to your bank account?`)) return;
        setBusy(true); setMsg(null);
        const { error } = await createClient().rpc("ia_request_withdrawal");
        setBusy(false);
        setMsg(error ? { ok: false, text: iaError(error.message) } : { ok: true, text: "Request sent. You will be told when it is paid." });
        if (!error) router.refresh();
      }}>{busy ? "Sending" : `Withdraw ${amount}`}</button>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
