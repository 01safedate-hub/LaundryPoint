// Packaging and stain removal: company charges on top of the clothes bill. Agents earn nothing on them.
export const PACKAGING_KOBO = 20_000;

export const STAIN_LEVELS = [
  { id: "single", label: "Single spot", kobo: 20_000, help: "One small mark, about coin size, that comes out with one treatment." },
  { id: "multiple", label: "Multiple spots", kobo: 50_000, help: "Two or more marks on the same item." },
  { id: "extreme", label: "Extreme stain", kobo: 150_000, help: "A large area, old set-in stains, colour run, mildew or heavy oil." },
] as const;
export type StainLevel = (typeof STAIN_LEVELS)[number]["id"];

/** The prices the super admin has set, falling back to the starting prices above. */
export function stainPrices(extras: unknown): Record<StainLevel, number> {
  const set = (extras as { stain?: Partial<Record<StainLevel, number>> } | null)?.stain;
  return Object.fromEntries(STAIN_LEVELS.map((l) => [l.id, Number(set?.[l.id] ?? l.kobo)])) as Record<StainLevel, number>;
}
