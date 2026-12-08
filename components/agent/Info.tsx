"use client";

import { useId, useState } from "react";
import { Info as InfoIcon } from "lucide-react";

/** A small "i" button that shows a plain explanation underneath when tapped. */
export function Info({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="inline">
      <button type="button" aria-expanded={open} aria-controls={id} aria-label={`What is ${label}?`} onClick={() => setOpen((o) => !o)}
        className="ml-1 inline-flex h-5 w-5 translate-y-[3px] items-center justify-center rounded-full text-ink-mute hover:bg-canvas hover:text-brand-dark">
        <InfoIcon className="h-4 w-4" aria-hidden />
      </button>
      {open && <span id={id} role="note" className="mt-2 block rounded-md border border-line bg-brand-tint p-3 text-sm font-normal text-ink">{children}</span>}
    </span>
  );
}
