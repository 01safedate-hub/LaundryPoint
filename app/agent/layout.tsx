import type { Metadata } from "next";
import { Shell, type NavGroup } from "@/components/admin/Shell";
import { requireUser } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { manifest: "/manifest/partner", appleWebApp: { capable: true, title: "LP Partner", statusBarStyle: "default" } };

const GROUPS: NavGroup[] = [
  { label: "My work", items: [
    { href: "/agent", label: "Home", icon: "home", exact: true },
    { href: "/agent/clients", label: "My clients", icon: "customers" },
    { href: "/agent/orders", label: "Order lists", icon: "record" },
    { href: "/agent/payouts", label: "My pay", icon: "money" },
  ] },
  { label: "Marketing", items: [
    { href: "/agent/prices", label: "Prices", icon: "tag" },
    { href: "/agent/poster", label: "My poster", icon: "image" },
    { href: "/agent/materials", label: "Materials", icon: "gift", badge: "Free", pulse: true },
  ] },
  { label: "Help", items: [{ href: "/agent/help", label: "How it works", icon: "help" }] },
];

export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser("/agent");
  const { data: p } = await supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
  return (
    <Shell title="LaundryPoint partner" name={p?.full_name ?? ""} groups={GROUPS}>
      <div className="space-y-6 pt-3">{children}</div>
      <p className="pt-8 text-xs text-ink-mute">Put this page on your phone like an app. Android: tap “Install app” in the menu, or the browser menu then “Install app”. iPhone: tap Share, then “Add to Home Screen”.</p>
    </Shell>
  );
}
