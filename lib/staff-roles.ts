import type { Role } from "@/lib/roles";

/** Every staff role, for pages every staff member may open. */
export const ALL_STAFF: Role[] = ["super_admin", "admin", "secretary", "cashier", "delivery_agent", "commission_agent", "washer", "inspector", "cleaning_lead", "cleaner", "scheduler"];

/** Marketing agents (and commission agents) are paid commission only; anyone with another role is salaried staff. */
export const isMarketingOnly = (roles: string[]) => !roles.some((r) => r !== "delivery_agent" && r !== "commission_agent");
