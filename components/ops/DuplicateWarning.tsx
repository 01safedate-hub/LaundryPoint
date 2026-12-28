"use client";

import { naira } from "@/lib/format";
import { longDate } from "@/lib/money";
import { inputCls, labelCls } from "@/components/admin/ui";

export type ExpenseMatch = { id: string; label: string; spent_on: string; status: string; by?: string };

/** Shown when something that looks like the same payment is already recorded. */
export function DuplicateWarning({ matches, kobo, reason, onReason }: { matches: ExpenseMatch[]; kobo: number; reason: string; onReason: (v: string) => void }) {
  return (
    <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">{matches.length > 0 ? "This may already be recorded. Check before saving again." : "This receipt has already been used on another expense."}</p>
      {matches.length > 0 && <ul className="list-disc pl-5">{matches.map((m) => (
        <li key={m.id}>{m.label} · {naira(kobo)} · {longDate(m.spent_on)}{m.by ? ` · by ${m.by}` : ""}{m.status === "pending" ? " · awaiting approval" : ""}</li>))}</ul>}
      <label className={labelCls}>If it really is a different payment, say why
        <input value={reason} onChange={(e) => onReason(e.target.value)} maxLength={200} className={inputCls} placeholder="e.g. Second fuel purchase the same day" /></label>
    </div>
  );
}
