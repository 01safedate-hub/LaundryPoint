"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { closePickup, markHubVisit, markPayout, receiveDraft, reviewAgent, savePoster, markMaterialsGiven } from "@/app/admin/external-agents/actions";
import { createClient } from "@/lib/supabase/client";

type R = { ok: boolean; message: string };
const Msg = ({ m }: { m: R | null }) => m ? <p role={m.ok ? "status" : "alert"} className={`text-sm ${m.ok ? "text-emerald-700" : "text-red-700"}`}>{m.message}</p> : null;
function useRun() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<R | null>(null);
  return { busy, msg, run: async (fn: () => Promise<R>) => { setBusy(true); setMsg(null); const r = await fn(); setBusy(false); setMsg(r); if (r.ok) router.refresh(); return r; } };
}

export function ReviewControls({ id, status, mode, hubVisited, canAdmin }: { id: string; status: string; mode: string; hubVisited: boolean; canAdmin: boolean }) {
  const { busy, msg, run } = useRun();
  const [note, setNote] = useState("");
  const act = (d: string, needsNote: boolean, confirmText: string) => {
    if (needsNote && note.trim().length < 3) return void run(async () => ({ ok: false, message: "Write the reason in the box first." }));
    if (window.confirm(confirmText)) void run(() => reviewAgent(id, d, note));
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {mode === "dropoff" && !hubVisited && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => void run(() => markHubVisit(id))}>They visited the hub</button>}
        {canAdmin && status === "pending" && <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy || (mode === "dropoff" && !hubVisited)} onClick={() => act("approve", false, "Approve this agent?")}>Approve</button>}
        {canAdmin && status === "pending" && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => act("reject", true, "Reject this application?")}>Reject</button>}
        {canAdmin && status === "approved" && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => act("suspend", true, "Put this agent on hold?")}>Put on hold</button>}
        {canAdmin && status === "suspended" && <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => act("reinstate", false, "Reinstate this agent?")}>Reinstate</button>}
        {canAdmin && (status === "approved" || status === "suspended") && <button type="button" className="!px-3 !py-1.5 text-sm font-medium text-red-700 underline" disabled={busy} onClick={() => act("terminate", true, "End this agent's account? For example, for charging clients above our prices.")}>End account</button>}
      </div>
      {canAdmin && status !== "terminated" && status !== "rejected" && <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Reason (needed to reject, hold or end)" aria-label="Reason" className="w-full rounded-md border border-line px-3 py-1.5 text-sm" />}
      <Msg m={msg} />
    </div>
  );
}

export function PayoutControls({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  const [ref, setRef] = useState("");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={120} placeholder="Transfer reference" aria-label="Transfer reference" className="min-w-0 flex-1 rounded-md border border-line px-3 py-1.5 text-sm" />
        <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Confirm you have sent this money?")) void run(() => markPayout(id, ref, false)); }}>Mark paid</button>
        <button type="button" className="!px-3 !py-1.5 text-sm text-red-700 underline" disabled={busy || ref.trim().length < 3} onClick={() => { if (window.confirm("Cancel this payout? The amount goes back to the agent's wallet. Use the box for the reason.")) void run(() => markPayout(id, ref, true)); }}>Cancel</button>
      </div>
      <Msg m={msg} />
    </div>
  );
}

export function ReceiveButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <button type="button" className="btn-primary !px-3 !py-1.5" disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        const r = await receiveDraft(id);
        if (r.ok && r.orderId) { router.push(`/staff/walkin/${r.orderId}`); return; }
        setBusy(false); setErr(r.message);
      }}>{busy ? "Opening" : "Clothes arrived: count them"}</button>
      {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
    </div>
  );
}

export function PickupButtons({ id }: { id: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => void run(() => closePickup(id, false))}>Picked up</button>
      <button type="button" className="text-sm text-red-700 underline" disabled={busy} onClick={() => { if (window.confirm("Cancel this pickup request?")) void run(() => closePickup(id, true)); }}>Cancel</button>
      <Msg m={msg} />
    </div>
  );
}

/** Admin uploads the finished poster (image or PDF) for a partner to download and print. */
export function PosterUpload({ agentId, hasPoster }: { agentId: string; hasPoster: boolean }) {
  const { busy, msg, run } = useRun();
  async function onFile(f: File | undefined) {
    if (!f) return;
    await run(async () => {
      const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : f.type === "image/jpeg" ? "jpg" : "";
      if (!ext) return { ok: false, message: "Use a JPG, PNG, WebP or PDF file." };
      if (f.size > 8 * 1024 * 1024) return { ok: false, message: "The file is too big (8 MB at most)." };
      const path = `${agentId}/poster-${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("agent-media").upload(path, f, { contentType: f.type, upsert: false });
      if (error) return { ok: false, message: "Upload failed. Check your connection and try again." };
      return savePoster(agentId, path);
    });
  }
  return (
    <div className="space-y-1">
      <label className={`btn-secondary inline-flex cursor-pointer !px-3 !py-1.5 ${busy ? "pointer-events-none opacity-60" : ""}`}>
        {busy ? "Uploading…" : hasPoster ? "Replace poster" : "Upload poster"}
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      <Msg m={msg} />
    </div>
  );
}

export function MaterialsGiven({ agentId, name }: { agentId: string; name: string }) {
  const { busy, msg, run } = useRun();
  return (
    <div className="space-y-1">
      <button type="button" className="btn-secondary !px-3 !py-1.5" disabled={busy} onClick={() => { if (window.confirm(`Confirm you have given ${name} their LaundryPoint materials?`)) void run(() => markMaterialsGiven(agentId)); }}>Materials given</button>
      <Msg m={msg} />
    </div>
  );
}
