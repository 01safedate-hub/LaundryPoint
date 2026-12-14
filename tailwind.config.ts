import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Colours come from CSS variables so the staff and admin areas can switch to dark mode (app/globals.css).
        ink: { DEFAULT: "rgb(var(--c-ink) / <alpha-value>)", soft: "rgb(var(--c-ink-soft) / <alpha-value>)", mute: "rgb(var(--c-ink-mute) / <alpha-value>)" },
        line: "rgb(var(--c-line) / <alpha-value>)",
        canvas: "rgb(var(--c-canvas) / <alpha-value>)",
        brand: { DEFAULT: "#ea580c", dark: "rgb(var(--c-brand-dark) / <alpha-value>)", tint: "rgb(var(--c-brand-tint) / <alpha-value>)" },
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
      },
      boxShadow: { card: "0 1px 2px rgba(15,23,42,.06), 0 1px 3px rgba(15,23,42,.04)" },
    },
  },
  plugins: [],
};
export default config;
