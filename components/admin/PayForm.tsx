"use client";

import { useState } from "react";
import { savePay } from "@/app/admin/staff/[id]/actions";
import { toKobo } from "@/lib/money";
import { inputCls, labelCls } from "./ui";

const toNaira = (k: number | null | undefined) => (k == null ? "" : String(k / 100));

export function PayForm({ userId, pay }: { userId: string; pay: { job_title: string | null; base_salary_kobo: number; boosted_salary_kobo: number; monthly_target_kobo: number | null; earns_weekly_bonus: boolean; active: boolean } | null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const base = String(f.get("base") ?? "").trim() === "0" ? 0 : toKobo(String(f.get("base") ?? ""));
    if (base == null) return setMsg({ ok: false, text: "Enter the salary in naira." });
    setBusy(true); setMsg(null);
    const r = await savePay(userId, { job_title: String(f.get("job_title") ?? ""), base, boosted: base, target: null, weekly: false, active: f.get("active") === "on" });
    setBusy(false); setMsg({ ok: r.ok, text: r.message });
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-4 p-5">
      <h2 className="text-lg font-semibold">Salary</h2>
      <p className="text-sm text-ink-soft">One salary per cycle (10th to the 9th). Paid in full when the cycle closes in profit, half when it closes at a loss. Marketing agents have no salary for that role: give a salary only for another job (for example washer).</p>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`rounded-md border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-800"}`}>{msg.text}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="job_title" className={labelCls}>Job title</label><input id="job_title" name="job_title" defaultValue={pay?.job_title ?? ""} className={inputCls} /></div>
        <div><label htmlFor="base" className={labelCls}>Salary (₦ per cycle)</label><input id="base" name="base" inputMode="decimal" required defaultValue={toNaira(pay?.base_salary_kobo)} className={inputCls} /></div>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={pay?.active ?? true} /> On salary</label>
      <button className="btn-primary" disabled={busy}>{busy ? "Saving" : "Save salary"}</button>
    </form>
  );
}
