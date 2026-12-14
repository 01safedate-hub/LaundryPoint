// Marketing agents (database role key: delivery_agent) are paid commission on what their clients pay, per cycle (10th to the 9th).
export type IaScale = { below_pct: number; from_units: number; from_pct: number; step_units: number; step_pct: number; max_pct: number };

export type IaPeriodRow = {
  period_start: string; period_end: string; units: number; paid_kobo: number; adjust_kobo: number; orders: number;
  pct: number; pay_kobo: number; status: string; paid_at: string | null; reference: string | null;
};
export type IaLine = { order_no: number; client: string | null; paid_on: string; units: number; paid_kobo: number };
export type IaAdjustment = { order_no: number; client: string | null; counted_in: string; diff_kobo: number };
export type IaClient = { name: string | null; since: string; paid_kobo: number; owed_kobo: number; orders: number };

export type IaMe = {
  scale: IaScale; first_period: string;
  period: { start: string; end: string; days: number; days_gone: number; days_left: number; started: boolean };
  units: number; paid_kobo: number; orders: number; pct: number; adjust_kobo: number; earned_kobo: number;
  next_step: { units: number; needed: number; pct: number } | null;
  projection: { units: number; paid_kobo: number; pct: number; earned_kobo: number };
  lines: IaLine[]; adjustments: IaAdjustment[]; clients: IaClient[];
  unpaid: { order_no: number; client: string | null; status: string; due_kobo: number }[];
  history: IaPeriodRow[];
};

const MESSAGES: Record<string, string> = {
  targets_removed: "Targets are no longer used. Your rate now goes up automatically with the clothes your clients pay for.",
  reference_required: "Type the transfer reference (at least 3 characters).",
  wrong_state: "This payment has already been handled. Refresh the page.",
  not_allowed: "You are not allowed to do this.",
};

export function iaError(message: string | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  for (const [k, v] of Object.entries(MESSAGES)) if (message.includes(k)) return v;
  return "Something went wrong. Please try again.";
}

export const DEFAULT_SCALE: IaScale = { below_pct: 30, from_units: 200, from_pct: 35, step_units: 50, step_pct: 0.5, max_pct: 40 };

/** Same rule as the database (private.ia_pct). */
export function iaPct(units: number, s: IaScale = DEFAULT_SCALE): number {
  if (units < s.from_units) return s.below_pct;
  return Math.min(s.max_pct, s.from_pct + Math.floor((units - s.from_units) / s.step_units) * s.step_pct);
}

/** Rows for the rate table shown to agents: 0–199, 200, 250 … up to the top rate. */
export function scaleRows(s: IaScale = DEFAULT_SCALE): { label: string; pct: number }[] {
  const rows = [{ label: `Under ${s.from_units}`, pct: s.below_pct }];
  for (let u = s.from_units; ; u += s.step_units) {
    const p = iaPct(u, s);
    rows.push({ label: p >= s.max_pct ? `${u.toLocaleString("en-NG")} or more` : `${u.toLocaleString("en-NG")}–${(u + s.step_units - 1).toLocaleString("en-NG")}`, pct: p });
    if (p >= s.max_pct) break;
  }
  return rows;
}
