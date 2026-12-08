import Link from "next/link";
import type { Metadata } from "next";
import { InstallApp } from "@/components/brand/InstallApp";
import { Logo } from "@/components/brand/Logo";
import { requireUser } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { manifest: "/manifest/partner", appleWebApp: { capable: true, title: "LP Partner", statusBarStyle: "default" } };

const NAV = [["/agent", "Home"], ["/agent/clients", "My clients"], ["/agent/orders", "Order lists"], ["/agent/payouts", "Pay"]] as const;

export default async function AgentLayout({ children }: { children: React.ReactNode }) {
  await requireUser("/agent");
  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/agent" className="flex items-center gap-2 font-bold tracking-tight"><Logo size={28} />LaundryPoint agent</Link>
          <nav aria-label="Agent" className="flex flex-wrap gap-1 text-sm">
            {NAV.map(([href, label]) => <Link key={href} href={href} className="rounded-md px-3 py-1.5 font-medium text-ink-soft hover:bg-canvas">{label}</Link>)}
            <InstallApp label="Install app" />
            <form action="/auth/signout" method="post"><button className="rounded-md px-3 py-1.5 text-ink-mute hover:bg-canvas">Sign out</button></form>
          </nav>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-4xl space-y-6 px-4 py-6">{children}</main>
      <p className="mx-auto max-w-4xl px-4 pb-8 text-xs text-ink-mute">Put this page on your phone like an app. Android: tap “Install app” above, or the browser menu then “Install app”. iPhone: tap Share, then “Add to Home Screen”.</p>
    </div>
  );
}
