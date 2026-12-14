import Link from "next/link";
import { ThemePicker } from "@/components/theme/ThemePicker";

export const metadata = { title: "Settings" };

export default function StaffSettingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-ink-soft">These settings are saved on this phone or computer.</p>
      </div>
      <section aria-labelledby="appearance" className="space-y-3">
        <h2 id="appearance" className="text-lg font-semibold">Appearance</h2>
        <ThemePicker />
        <p className="text-xs text-ink-mute">Dark mode is for the staff and admin areas. The public website stays light.</p>
      </section>
      <section aria-labelledby="account" className="card space-y-2 p-5">
        <h2 id="account" className="font-semibold">Account</h2>
        <ul className="space-y-1 text-sm">
          <li><Link href="/staff/onboarding" className="text-brand-dark underline">My details</Link></li>
          <li><Link href="/account/security" className="text-brand-dark underline">Change password</Link></li>
          <li><Link href="/staff/terms" className="text-brand-dark underline">Pay terms</Link></li>
        </ul>
      </section>
    </div>
  );
}
