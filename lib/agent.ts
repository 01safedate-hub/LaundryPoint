// Shared types and plain-language errors for the external agent programme.
export type AgentMe = {
  status: "pending" | "approved" | "rejected" | "suspended" | "terminated"; code: string; mode: "dropoff" | "pickup";
  target_units: number; next_target_units: number | null; target_pay_kobo: number; target_pct: number; next_target_pay_kobo: number | null;
  address: string; area: string | null; bank_name: string; bank_account_number: string; bank_account_name: string;
  hub_visited: boolean; approved_at: string | null; review_note: string | null; created_at: string;
  week: { start: string; end: string; days_left: number; units: number; revenue_kobo: number; orders: number; pay_if_missed_kobo: number };
  unpaid: { order_id: string; order_no: number; client: string | null; status: string; due_kobo: number; units: number }[];
  balance_kobo: number; min_withdrawal_kobo: number;
  pay_to: { bank_name: string | null; account_number: string | null; account_name: string | null } | null;
  referrals: { name: string | null; status: string; joined: string; hits: number; bonus_paid: boolean }[];
  referred_by: string | null; referral_share_until: string | null;
  rules: { miss_pct: number; min_pickup_pieces: number; referral_bonus_kobo: number; referral_share_pct: number; referral_share_months: number; link_months: number };
};
export type Tier = { units: number; dropoff_kobo: number; pickup_kobo: number; dropoff_pct: number; pickup_pct: number };
export type PublicInfo = {
  referrer_first_name: string | null; tiers: Tier[]; min_target: number; max_target: number; step: number; min_pickup_pieces: number; miss_pct: number;
  referral_bonus_kobo: number; referral_share_pct: number; referral_share_months: number; terms_version: string;
  hub: { address: string | null; maps_url: string | null } | null; contact_phone: string | null;
};

const MESSAGES: Record<string, string> = {
  already_applied: "You have already applied. Open your agent page to see your status.",
  staff_cannot_apply: "Staff accounts cannot join as external agents.",
  phone_required: "Add a phone number to your account first.",
  invalid_target: "Choose a weekly target between 150 and 1,500, in steps of 50.",
  invalid_mode: "Choose whether you will drop clothes off or need a pickup.",
  terms_changed: "The rules were updated. Refresh the page and read them again.",
  not_your_client: "That client is not linked to you.",
  no_items: "Add at least one item.",
  too_many_items: "One list can have up to 60 different items.",
  item_not_found: "One of the items is no longer on the price list. Remove it and try again.",
  duplicate_item: "Each item can appear once. Change its quantity instead.",
  invalid_qty: "Quantities must be whole numbers from 1 to 500.",
  draft_locked: "This list was already sent or received, so it cannot be changed.",
  dropoff_agent: "You chose to drop clothes off yourself, so pickups are not available.",
  pickup_already_requested: "You already have a pickup waiting. We will call you.",
  pickup_minimum: "You need at least 20 listed pieces before you can ask for a pickup.",
  below_minimum: "You need at least ₦1,000 in your wallet to withdraw.",
  invalid_account_number: "Enter a 10-digit account number.",
  client_already_with_us: "This person is already a LaundryPoint customer, so they cannot be added as your client.",
  invalid_email: "Enter the client's email address.",
  invalid_phone: "Enter a phone number with 10 to 15 digits.",
  invalid_name: "Enter the client's full name.",
  hub_visit_required: "This agent chose drop-off, so they must visit the hub before approval. Mark the visit first.",
  wrong_state: "This has already been handled. Refresh the page.",
  reason_required: "Give a reason (at least 3 characters).",
  reference_required: "Enter the payment reference (at least 3 characters).",
  account_restricted: "Your account is restricted. Please contact us.",
  auth_required: "Please sign in first.",
  not_allowed: "You do not have permission to do this.",
};
export function agentError(message: string | undefined): string {
  if (!message) return "Something went wrong. Please try again.";
  for (const [k, v] of Object.entries(MESSAGES)) if (message.includes(k)) return v;
  return "Something went wrong. Please try again.";
}
export const STATUS_WORDS: Record<string, string> = {
  agent_arrived: "Being counted", counted: "Counted, bill ready", count_confirmed: "Bill confirmed", received: "At the shop", in_house: "Being washed",
  ready: "Ready", out_for_delivery: "On the way", delivered: "Delivered", closed: "Closed", cancelled: "Cancelled",
};
