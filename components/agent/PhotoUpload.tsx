"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Camera } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressImage, extFor } from "@/lib/compress-image";
import { savePhoto } from "@/app/agent/actions";

/** The agent's profile photo for their marketing poster. Kept sharp enough to print (up to about 600 KB). */
export function PhotoUpload({ userId, hasPhoto }: { userId: string; hasPhoto: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function onFile(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      let blob: Blob;
      try { blob = await compressImage(f, 600_000, [1600, 1400, 1200, 1000, 800]); }
      catch { throw new Error("That picture could not be used. Try another photo (JPG or PNG)."); }
      const path = `${userId}/photo-${crypto.randomUUID()}.${extFor(blob)}`;
      const { error } = await createClient().storage.from("agent-media").upload(path, blob, { contentType: blob.type, upsert: false });
      if (error) throw new Error("The photo could not be uploaded. Check your connection and try again.");
      const r = await savePhoto(path);
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Something went wrong. Please try again." });
    } finally { setBusy(false); }
  }
  return (
    <div className="space-y-2">
      <label className={`btn-primary inline-flex cursor-pointer items-center gap-2 ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <Camera className="h-4 w-4" aria-hidden />{busy ? "Uploading…" : hasPhoto ? "Change my photo" : "Upload my photo"}
        <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}
    </div>
  );
}
