export type ThemePref = "system" | "light" | "dark";
export const THEME_KEY = "lp-theme";

/**
 * Runs before the first paint on staff and admin pages, so there is no flash of the wrong theme.
 * Kept as a string: it is put in an inline <script>.
 */
export const THEME_BOOT = `(function(){try{var p=localStorage.getItem("${THEME_KEY}")||"system";var d=p==="dark"||(p==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("theme-dark",d);}catch(e){}})();`;

export function readThemePref(): ThemePref {
  try {
    const v = window.localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch { return "system"; }
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("theme-dark", dark);
}
