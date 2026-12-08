// In-house delivery agents on monthly target pay (10th to the 9th).
export type IaPeriodRow = {
  period_start: string; period_end: string; target_units: number; units: number; revenue_kobo: number; orders: number;
  hit: boolean; pct: number; pay_kobo: number; status: string; paid_at: string | null; reference: string | null;
};
export type IaMe = {
  target_units: number | null; next_target_units: number | null; target_set: boolean; pct: number; miss_pct: number;
  min_target: number; max_target: number; step: number; can_change: boolean; target_since: string | null; first_period: string;
  period: { start: string; end: string; days_left: number; started: boolean; units: number; revenue_kobo: number; orders: number; pay_if_hit_kobo: number; pay_if_missed_kobo: number };
  unpaid: { order_no: number; client: string | null; status: string; due_kobo: number }[];
  clients: number;
  history: IaPeriodRow[];
};

const MESSAGES: Record<string, string> = {
  invalid_target: "Choose a target of at least 200 clothes, in steps of 50.",
  target_locked: "You can change your target every 2 months, or after 1 month if you brought double your target.",
  not_delivery_agent: "Only delivery agents can be put on monthly target pay.",
  not_on_target_pay: "Put this agent on target pay first.",
  reference_required: "Type the transfer reference (at least 3 characters).",
  wrong_state: "This payment has already been handled. Refresh the page.",
  not_allowed: "You are not allowed to do this.",
};

export function iaError(message: string | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  for (const [k, v] of Object.entries(MESSAGES)) if (message.includes(k)) return v;
  return "Something went wrong. Please try again.";
}

// Same curve as the database: 35% at 200, 36.5% at 400, 38% at 600, 40% at 1,000 and above.
const CURVE: [number, number][] = [[200, 35], [400, 36.5], [600, 38], [1000, 40]];
export function iaPct(units: number): number {
  if (units <= CURVE[0][0]) return CURVE[0][1];
  for (let i = 1; i < CURVE.length; i++) {
    const [u0, p0] = CURVE[i - 1]; const [u1, p1] = CURVE[i];
    if (units <= u1) return Math.round((p0 + ((p1 - p0) * (units - u0)) / (u1 - u0)) * 10) / 10;
  }
  return CURVE[CURVE.length - 1][1];
}
