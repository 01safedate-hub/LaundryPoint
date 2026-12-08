"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { setMyTarget } from "@/app/staff/(app)/my-target/actions";
import { iaPct } from "@/lib/inhouse";

export function TargetPicker({ current, min, max, step, firstTime }: { current: number; min: number; max: number; step: number; firstTime: boolean }) {
  const router = useRouter();
  const [units, setUnits] = useState(Math.max(min, current));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium" htmlFor="target">{firstTime ? "Choose your monthly target" : "Choose your next target"}</label>
      <div className="flex items-center gap-2">
        <button type="button" className="btn-secondary !px-3 !py-1.5" aria-label="Lower target" disabled={busy || units <= min} onClick={() => setUnits((u) => Math.max(min, u - step))}>−</button>
        <input id="target" type="number" inputMode="numeric" min={min} max={max} step={step} value={units}
          onChange={(e) => setUnits(Number(e.target.value) || min)} className="w-28 rounded-md border border-line px-3 py-1.5 text-center text-lg font-semibold" />
        <button type="button" className="btn-secondary !px-3 !py-1.5" aria-label="Raise target" disabled={busy || units >= max} onClick={() => setUnits((u) => Math.min(max, u + step))}>+</button>
        <span className="text-sm text-ink-soft">clothes · earn <strong>{iaPct(units)}%</strong> if you hit it</span>
      </div>
      <p className="text-xs text-ink-mute">Higher target, higher percentage. But if you miss it you earn only 15%, so pick a number you can reach. {firstTime ? "" : "A new target starts next month."}</p>
      <button type="button" className="btn-primary" disabled={busy || units < min || units > max || units % step !== 0} onClick={async () => {
        if (!window.confirm(`Set your target to ${units} clothes? You can change it every 2 months (or after 1 month if you double it).`)) return;
        setBusy(true); setMsg(null);
        const r = await setMyTarget(units);
        setBusy(false); setMsg(r); if (r.ok) router.refresh();
      }}>Save target</button>
      {units % step !== 0 && <p className="text-sm text-red-700">Use steps of {step} (for example 200, 250, 300).</p>}
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.message}</p>}
    </div>
  );
}
