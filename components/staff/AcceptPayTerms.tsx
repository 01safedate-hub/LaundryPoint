"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { acceptPayTerms } from "@/app/staff/terms/actions";

export function AcceptPayTerms({ version }: { version: string }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="card space-y-3 p-5">
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={ok} onChange={(e) => setOk(e.target.checked)} /> I have read these pay terms and I accept them.</label>
      {msg && <p role="alert" className="text-sm text-red-700">{msg}</p>}
      <button type="button" className="btn-primary" disabled={!ok || busy} onClick={async () => {
        setBusy(true); setMsg(null); const r = await acceptPayTerms(version); setBusy(false);
        if (r.ok) { router.push("/staff"); router.refresh(); } else setMsg(r.message);
      }}>{busy ? "Saving" : "Accept and continue"}</button>
    </div>
  );
}
