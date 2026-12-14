"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { answerSuggestion } from "@/app/admin/suggestions/actions";

export function SuggestionAnswer({ id, status, canReply }: { id: string; status: "new" | "read" | "done"; canReply: boolean }) {
  const router = useRouter();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  const run = async (s: "new" | "read" | "done") => { setBusy(true); const r = await answerSuggestion(id, s, reply); setBusy(false); setMsg(r); if (r.ok) { setReply(""); router.refresh(); } };
  return (
    <div className="space-y-2">
      {canReply && <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={2} maxLength={2000} aria-label="Reply" placeholder="Reply (optional)" className="w-full rounded-md border border-line bg-white px-3 py-2 text-sm" />}
      <div className="flex flex-wrap gap-2">
        {status !== "read" && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => run("read")}>{reply.trim() ? "Reply and mark read" : "Mark read"}</button>}
        {status !== "done" && <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy} onClick={() => run("done")}>{reply.trim() ? "Reply and mark done" : "Mark done"}</button>}
        {status === "done" && reply.trim() && <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy} onClick={() => run("done")}>Send reply</button>}
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.message}</p>}
    </div>
  );
}
