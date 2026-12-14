"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { sendSuggestion } from "@/app/staff/(app)/suggestions/actions";

export function SuggestionForm() {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [anon, setAnon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <form className="card space-y-3 p-5" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setMsg(null);
      const r = await sendSuggestion(body, anon); setBusy(false); setMsg(r);
      if (r.ok) { setBody(""); router.refresh(); }
    }}>
      <label htmlFor="suggestion" className="block font-semibold">Your suggestion</label>
      <textarea id="suggestion" value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={2000} required
        placeholder="For example: a way to bring in more clients, cut a cost, or make the work easier."
        className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={anon} onChange={(e) => setAnon(e.target.checked)} /> Send without my name (you will not see a reply)</label>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.message}</p>}
      <button className="btn-primary" disabled={busy || body.trim().length < 3}>{busy ? "Sending" : "Send suggestion"}</button>
    </form>
  );
}
