import type { Metadata } from "next";
import { Shell, type NavGroup } from "@/components/admin/Shell";
import { requireRole } from "@/lib/roles";
import { enforceStaffGate } from "@/lib/staff-gate";
import { GuideRunner } from "@/components/guide/GuideRunner";
import { ThemeSync } from "@/components/theme/ThemeSync";
import { buildStaffNav, navHrefs } from "@/lib/staff-nav";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { manifest: "/manifest/admin", appleWebApp: { capable: true, title: "LaundryPoint Admin", statusBarStyle: "default" } };

const GROUPS: NavGroup[] = [
  { label: "Business", items: [
    { href: "/admin", label: "Overview", icon: "overview", exact: true },
    { href: "/admin/cycles", label: "Profit and salaries", icon: "money" },
    { href: "/admin/money", label: "Daily money", icon: "money" },
    { href: "/admin/expenses", label: "Expenses", icon: "expenses" },
    { href: "/staff/inventory", label: "Inventory", icon: "costs" },
    { href: "/admin/costs", label: "Start-up costs", icon: "costs" },
  ] },
  { label: "Operations", items: [
    { href: "/admin/attention", label: "Needs attention", icon: "admin" },
    { href: "/admin/disputes", label: "Bank disputes", icon: "money" },
    { href: "/admin/roster", label: "Roster and attendance", icon: "weekly" },
    { href: "/staff/leave", label: "Leave and shift swaps", icon: "weekly" },
    { href: "/staff/instant", label: "Instant orders", icon: "dispatch" },
    { href: "/staff/speed", label: "Speed analytics", icon: "overview" },
    { href: "/admin/orders", label: "Orders and timelines", icon: "orders" },
    { href: "/admin/agents", label: "Agent performance", icon: "jobs" },
    { href: "/admin/commissions", label: "Commissions and payouts", icon: "money" },
    { href: "/admin/partner-requests", label: "Partner requests", icon: "customers" },
    { href: "/admin/agent-operations", label: "Agent custody and discipline", icon: "jobs" },
    { href: "/staff/dispatch", label: "Dispatch", icon: "dispatch" },
    { href: "/staff/receiving", label: "Receiving", icon: "receiving" },
    { href: "/staff/hub", label: "Wash queue", icon: "hub" },
  ] },
  { label: "People", items: [
    { href: "/admin/staff", label: "Staff and station assignments", icon: "staff" },
    { href: "/admin/savings", label: "Staff savings", icon: "money" },
    { href: "/admin/suggestions", label: "Staff suggestions", icon: "support" },
    { href: "/staff/guide/progress", label: "Staff guide progress", icon: "guide" },
    { href: "/admin/customers", label: "Customers and growth", icon: "customers" },
    { href: "/admin/inhouse-agents", label: "Marketing agent pay", icon: "money" },
    { href: "/admin/short-payments", label: "Short payments", icon: "expenses" },
    { href: "/admin/external-agents", label: "External agents", icon: "customers" },
    { href: "/admin/subscriptions", label: "Subscribers", icon: "customers" },
    { href: "/admin/subscription-plans", label: "Subscription plans", icon: "prices" },
    { href: "/admin/subscription-reports", label: "Subscription reports", icon: "reports" },
  ] },
  { label: "Catalogue", items: [
    { href: "/admin/prices", label: "Price list", icon: "prices" },
    { href: "/price-list", label: "Download price pictures", icon: "prices" },
    { href: "/admin/promo", label: "Promo prices", icon: "prices" },
    { href: "/admin/categories", label: "Expense categories", icon: "categories" },
    { href: "/admin/points", label: "Money points", icon: "points" },
  ] },
  { label: "Records", items: [
    { href: "/admin/audit", label: "Audit log", icon: "audit" },
    { href: "/admin/waitlist", label: "Waitlist", icon: "waitlist" },
  ] },
  { label: "System", items: [
    { href: "/admin/setup", label: "Go-live check", icon: "reports" },
    { href: "/admin/pricing", label: "Fares and hours", icon: "prices" },
    { href: "/staff/transport", label: "Free transport", icon: "dispatch" },
    { href: "/staff/cleaning", label: "Cleaning", icon: "record" },
    { href: "/staff/cleaning/report", label: "Cleaning report", icon: "reports" },
    { href: "/admin/zones", label: "Coverage zones", icon: "points" },
    { href: "/admin/payments", label: "Online payments", icon: "money" },
    { href: "/admin/emails", label: "Email delivery", icon: "waitlist" },
    { href: "/admin/settings", label: "Settings", icon: "settings" },
    { href: "/staff/settings", label: "Appearance (dark mode)", icon: "settings" },
  ] },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { supabase, name, roles } = await requireRole(["super_admin"]);
  await enforceStaffGate(supabase, { skipOnboarding: true });
  const [{ data: supportAllowed }, { data: prefs }] = await Promise.all([
    supabase.rpc("staff_support_allowed"),
    supabase.rpc("my_ui_prefs" as never),
  ]);
  const p = (prefs ?? {}) as unknown as { nav?: Record<string, unknown>; tours?: Record<string, unknown> };
  const staffHrefs = navHrefs(buildStaffNav(roles, supportAllowed === true));
  const groups = [...GROUPS, { label: "Switch", items: [{ href: "/staff", label: "Staff view", icon: "home", exact: true }, { href: "/staff/guide", label: "Staff guide", icon: "guide" }] }];
  return (
    <Shell title="Super admin" name={name} groups={groups} customize={{ area: "admin", layout: p.nav?.admin ?? null }}
      extra={<GuideRunner kind="staff" hrefs={staffHrefs} roles={roles} initial={(p.tours?.staff ?? {}) as Record<string, unknown>} />}>
      <ThemeSync />
      {children}
    </Shell>
  );
}