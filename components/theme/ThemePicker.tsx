"use client";

import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { applyTheme, readThemePref, THEME_KEY, type ThemePref } from "./theme";

const OPTIONS: { value: ThemePref; label: string; note: string; Icon: typeof Sun }[] = [
  { value: "system", label: "Match my phone", note: "Light or dark, following your phone or computer setting.", Icon: Monitor },
  { value: "light", label: "Light", note: "Always light.", Icon: Sun },
  { value: "dark", label: "Dark", note: "Always dark. Easier on the eyes at night.", Icon: Moon },
];

export function ThemePicker() {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => setPref(readThemePref()), []);
  const choose = (v: ThemePref) => {
    setPref(v);
    try { if (v === "system") window.localStorage.removeItem(THEME_KEY); else window.localStorage.setItem(THEME_KEY, v); } catch { /* private browsing: applies for this visit */ }
    applyTheme(v);
  };
  return (
    <fieldset className="grid gap-3 sm:grid-cols-3">
      <legend className="sr-only">Appearance</legend>
      {OPTIONS.map(({ value, label, note, Icon }) => {
        const on = pref === value;
        return (
          <label key={value} className={`card flex cursor-pointer flex-col gap-2 p-4 ${on ? "!border-brand ring-2 ring-brand/40" : ""}`}>
            <span className="flex items-center gap-2 font-semibold"><input type="radio" name="theme" value={value} checked={on} onChange={() => choose(value)} className="accent-orange-600" /><Icon className="h-4 w-4" aria-hidden /> {label}</span>
            <span className="text-sm text-ink-soft">{note}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
