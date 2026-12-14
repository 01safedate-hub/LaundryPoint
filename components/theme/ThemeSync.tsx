"use client";

import { useEffect } from "react";
import { applyTheme, readThemePref, THEME_BOOT, THEME_KEY } from "./theme";

/**
 * Dark mode for the staff and admin areas only. Follows the phone or computer setting unless the person picked
 * Light or Dark in Settings. Leaving these areas (for example to the public website) removes it again.
 */
export function ThemeSync() {
  useEffect(() => {
    applyTheme(readThemePref());
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSystem = () => { if (readThemePref() === "system") applyTheme("system"); };
    const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY) applyTheme(readThemePref()); };
    mq.addEventListener("change", onSystem);
    window.addEventListener("storage", onStorage);
    return () => {
      mq.removeEventListener("change", onSystem);
      window.removeEventListener("storage", onStorage);
      document.documentElement.classList.remove("theme-dark");
    };
  }, []);
  return <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />;
}
