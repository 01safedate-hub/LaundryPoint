// Marketing agents (database role key: delivery_agent) are paid commission on what their clients pay, per cycle (10th to the 9th).
export type IaScale = { low_units?: number; low_pct?: number; below_pct: number; from_units: number; from_pct: number; step_units: number; step_pct: number; max_pct: number };
/** Per-client and subscription rules (settings inhouse_agents). */
export type IaRules = { rules_from: string; legacy_pct: number; full_months: number; half_factor: number; sub_first_months: number; sub_first_pct: number; sub_later_pct: number };
export const DEFAULT_RULES: IaRules = { rules_from: "2026-12-20", legacy_pct: 30, full_months: 3, half_factor: 0.5, sub_first_months: 2, sub_first_pct: 30, sub_later_pct: 10 };

export type IaPeriodRow = {
  period_start: string; period_end: string; units: number; paid_kobo: number; adjust_kobo: number; orders: number;
  pct: number; pay_kobo: number; status: string; requested_at: string | null; paid_at: string | null; reference: string | null;
};
export type IaPhase = "full" | "half" | "old";
export type IaLine = { order_no: number; client: string | null; paid_on: string; units: number; paid_kobo: number; rate_pct: number; earned_kobo: number; phase: IaPhase };
export type IaSub = { client: string | null; paid_on: string; amount_kobo: number; rate_pct: number; earned_kobo: number };
export type IaAdjustment = { order_no: number; client: string | null; counted_in: string; diff_kobo: number; rate_pct: number; earned_kobo: number };
export type IaClient = { name: string | null; since: string; full_until: string; ends_on: string; phase: "full" | "half" | "ended";
  paid_kobo: number; earned_kobo: number; owed_kobo: number; orders: number; subscribed: boolean };

export type IaMe = {
  scale: IaScale; rules: IaRules; first_period: string;
  period: { start: string; end: string; days: number; days_gone: number; days_left: number; started: boolean };
  units: number; paid_kobo: number; orders: number; pct: number; adjust_kobo: number; earned_kobo: number;
  orders_earned_kobo: number; subs_paid_kobo: number; subs_earned_kobo: number; adjust_earned_kobo: number; carry_kobo: number;
  next_step: { units: number; needed: number; pct: number } | null;
  projection: { units: number; pct: number; earned_kobo: number };
  lines: IaLine[]; subs: IaSub[]; adjustments: IaAdjustment[]; clients: IaClient[];
  unpaid: { order_no: number; client: string | null; status: string; due_kobo: number }[];
  history: IaPeriodRow[];
  referral_in_kobo: number; referral_out_kobo: number; referred_by: string | null;
  recruits: { name: string | null; starts: string | null; ends: string | null; earned_kobo: number }[];
};

const MESSAGES: Record<string, string> = {
  targets_removed: "Targets are no longer used. Your rate now goes up automatically with the clothes your clients pay for.",
  reference_required: "Type the transfer reference (at least 3 characters).",
  not_requested: "The agent has not requested this money yet.",
  nothing_to_withdraw: "There is nothing to withdraw right now.",
  bank_missing: "Add your bank details in My details first.",
  referral_paid: "Money has already been shared for this referral, so it cannot be removed.",
  referral_invalid: "Choose two different active agents who did not bring each other.",
  referral_exists: "This agent already has someone recorded as bringing them.",
  referral_not_new: "Referrals apply to new agents only, recorded before their first cycle closes.",
  wrong_state: "This payment has already been handled. Refresh the page.",
  not_allowed: "You are not allowed to do this.",
};

export function iaError(message: string | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  for (const [k, v] of Object.entries(MESSAGES)) if (message.includes(k)) return v;
  return "Something went wrong. Please try again.";
}

export const DEFAULT_SCALE: IaScale = { low_units: 100, low_pct: 20, below_pct: 30, from_units: 200, from_pct: 30, step_units: 50, step_pct: 1, max_pct: 40 };

/** Same rule as the database (private.ia_pct). */
export function iaPct(units: number, s: IaScale = DEFAULT_SCALE): number {
  if (s.low_units && units < s.low_units) return s.low_pct ?? s.below_pct;
  if (units < s.from_units) return s.below_pct;
  return Math.min(s.max_pct, s.from_pct + Math.floor((units - s.from_units) / s.step_units) * s.step_pct);
}

/** Rows for the rate table shown to agents: under 100, 100–199, 200–249, 250 … up to the top rate. */
export function scaleRows(s: IaScale = DEFAULT_SCALE): { label: string; pct: number }[] {
  const rows = s.low_units
    ? [{ label: `Under ${s.low_units}`, pct: s.low_pct ?? s.below_pct }, { label: `${s.low_units}–${s.from_units - 1}`, pct: s.below_pct }]
    : [{ label: `Under ${s.from_units}`, pct: s.below_pct }];
  for (let u = s.from_units; ; u += s.step_units) {
    const p = iaPct(u, s);
    rows.push({ label: p >= s.max_pct ? `${u.toLocaleString("en-NG")} or more` : `${u.toLocaleString("en-NG")}–${(u + s.step_units - 1).toLocaleString("en-NG")}`, pct: p });
    if (p >= s.max_pct) break;
  }
  return rows;
}
