"use client";

import { useEffect, useState } from "react";
import { Sidebar, type NavGroup } from "@/components/admin/Sidebar";
import { createClient } from "@/lib/supabase/client";
import { GuideRunner } from "@/components/guide/GuideRunner";

const PLAN_ITEM = { href: "/subscriptions", label: "Monthly plans", icon: "weekly", exact: true };
const MANAGE_ITEM = { href: "/subscriptions/manage", label: "Manage subscription", icon: "weekly", exact: true };

const GROUPS: NavGroup[] = [
  { label: "My LaundryPoint", items: [
    { href: "/dashboard", label: "Dashboard", icon: "overview", exact: true },
    { href: "/orders", label: "My orders", icon: "dispatch", exact: true },
    PLAN_ITEM,
    { href: "/request", label: "Book a pickup", icon: "dispatch", exact: true },
    { href: "/account/extra-clothes", label: "Pickup bills", icon: "money", exact: true },
    { href: "/account", label: "Settings", icon: "settings", exact: true },
  ] },
];

export function CustomerSidebar({ onboarding = false, name = "Customer account" }: { onboarding?: boolean; name?: string }) {
  const [hasActiveSubscription, setHasActiveSubscription] = useState(false);
  const [hasCustoms, setHasCustoms] = useState(false);
  const [isAgent, setIsAgent] = useState(false);

  useEffect(() => {
    if (onboarding) return;
    const supabase = createClient();
    let mounted = true;
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return;
      const { data } = await supabase
        .from("subscriptions")
        .select("id")
        .eq("customer_id", user.id)
        .eq("status", "active")
        .limit(1);
      if (mounted) setHasActiveSubscription(Boolean(data?.length));
      const { data: customs } = await supabase.rpc("my_customs");
      if (mounted) setHasCustoms(Array.isArray(customs) && customs.length > 0);
      const { data: agentRow } = await supabase.from("external_agents").select("user_id").eq("user_id", user.id).maybeSingle();
      if (mounted) setIsAgent(Boolean(agentRow));
    });
    return () => { mounted = false; };
  }, [onboarding]);

  const groups = onboarding
    ? [{ label: "Get started", items: [
        { href: "/services", label: "Services", icon: "hub", exact: true },
        { href: "/price-list", label: "Price pictures", icon: "money", exact: true },
        { href: "/onboarding/location", label: "Check service area", icon: "home", exact: true },
        { href: "/cleaning", label: "Home cleaning", icon: "home", exact: false },
        PLAN_ITEM,
      ] }]
    : [{ label: "My LaundryPoint", items: [
        { href: "/dashboard", label: "Dashboard", icon: "overview", exact: true },
        ...(isAgent ? [{ href: "/agent", label: "My agent page", icon: "money", exact: false }] : []),
        { href: "/orders", label: "My orders", icon: "dispatch", exact: true },
        hasActiveSubscription ? MANAGE_ITEM : PLAN_ITEM,
        ...(hasCustoms ? [{ href: "/my-customs", label: "My customs", icon: "customers", exact: false }] : []),
        { href: "/request", label: "Book a pickup", icon: "dispatch", exact: true },
        { href: "/price-list", label: "Price pictures", icon: "money", exact: true },
        { href: "/cleaning/my", label: "My cleaning", icon: "home", exact: false },
        { href: "/account/extra-clothes", label: "Pickup bills", icon: "money", exact: true },
        { href: "/account", label: "Settings", icon: "settings", exact: true },
        { href: "/guide", label: "Getting started", icon: "guide", exact: true },
      ] }];
  const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  if (!onboarding) return <Sidebar title="Customer" name={name} groups={groups} showNotifications={false} extra={<GuideRunner kind="customer" hrefs={hrefs} />} />;
  return <Sidebar title="Customer" name={name} groups={groups} showNotifications={false} />;
}
