import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { AgentSignupForm } from "@/components/agent/AgentSignupForm";
import type { PublicInfo } from "@/lib/agent";
import { naira } from "@/lib/format";

export const metadata = { title: "Become a LaundryPoint agent", description: "Earn every week by bringing laundry clients to LaundryPoint." };
export const dynamic = "force-dynamic";

export default async function AgentSignupPage({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const { ref } = await searchParams;
  const code = ref && /^[A-Za-z0-9]{6}$/.test(ref) ? ref.toUpperCase() : "";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data: mine } = await supabase.from("external_agents").select("user_id").eq("user_id", user.id).maybeSingle();
    if (mine) redirect("/agent");
  }
  const { data } = await createPublicClient().rpc("xa_public_info", { _code: code || null });
  const info = data as unknown as PublicInfo | null;
  if (!info) return <main className="p-8 text-center">The agent programme is not available right now. Please try again later.</main>;
  const t150 = info.tiers.find((t) => t.units === 150);
  return (
    <main id="main" className="min-h-screen bg-canvas px-4 py-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <Link href="/" className="flex items-center justify-center gap-2 text-lg font-bold tracking-tight"><Logo size={32} />LaundryPoint</Link>
        <header className="card space-y-3 p-6">
          <h1 className="text-2xl font-bold tracking-tight">Become a LaundryPoint agent</h1>
          {info.referrer_first_name && <p className="rounded-md bg-brand-tint p-3 text-sm"><strong>{info.referrer_first_name}</strong> invited you.</p>}
          <p className="text-ink-soft">
            Earn money every week by bringing us laundry clients. You collect their clothes and we wash, iron and return them.
            It is also a low-risk way to learn the laundry business before you start your own.
          </p>
          {t150 && <p className="text-lg font-semibold">Bring 150 clothes in a week and earn {naira(t150.dropoff_kobo)} (drop-off) or {naira(t150.pickup_kobo)} (we pick up).</p>}
          <p className="text-sm text-ink-soft">150 clothes sounds like a lot, but it is just 10 people giving you 15 clothes each.</p>
          {!user && <p className="text-sm">Already a partner? <Link href="/login?next=/agent" className="font-semibold text-brand-dark hover:underline">Sign in</Link></p>}
        </header>

        <section className="card p-6" aria-labelledby="pay">
          <h2 id="pay" className="text-lg font-semibold">Weekly targets and pay</h2>
          <p className="mt-1 text-sm text-ink-soft">Pick your weekly target. The bigger the target, the bigger the share you earn. Weeks run Monday to Sunday.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[420px] text-sm">
              <thead><tr className="text-left text-xs text-ink-mute"><th className="py-1 pr-3 font-medium">Clothes a week</th><th className="py-1 pr-3 font-medium">You drop off</th><th className="py-1 font-medium">We pick up</th></tr></thead>
              <tbody>{info.tiers.map((t) => (
                <tr key={t.units} className="border-t border-line"><td className="py-1.5 pr-3 font-medium">{t.units.toLocaleString("en-NG")}</td>
                  <td className="py-1.5 pr-3">{naira(t.dropoff_kobo)} <span className="text-xs text-ink-mute">({t.dropoff_pct}%)</span></td>
                  <td className="py-1.5">{naira(t.pickup_kobo)} <span className="text-xs text-ink-mute">({t.pickup_pct}%)</span></td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-ink-mute">Pickup pays less because it covers our transport. Big items such as duvets, curtains, suits and agbada count as 2.</p>
        </section>

        <section className="card p-6" aria-labelledby="rules">
          <h2 id="rules" className="text-lg font-semibold">Our rules</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
            <li><strong>Never charge clients more than our prices.</strong> If we find out you added to our prices, your account is ended immediately.</li>
            <li>Register every client with their name, phone number and email. You earn on that client&apos;s orders for one year, even if they later come to us directly.</li>
            <li>Clothes count towards your target only once the client has <strong>paid</strong>. Your page shows which clients have not paid yet.</li>
            <li>If you miss your weekly target, you earn only <strong>{info.miss_pct}%</strong> of what your clients paid that week. Clothes above your target are not paid, so raise your target when you are doing well.</li>
            <li>You can change your target any time; the new target starts the following Monday.</li>
            <li>If we pick up, you need at least <strong>{info.min_pickup_pieces} clothes</strong> listed before you can ask for a pickup.</li>
            <li>If you drop off yourself, you must visit our hub once before your account is approved{info.hub?.address ? `: ${info.hub.address}` : ""}.</li>
            <li>When the clothes are ready you see the bill and our account details. We release clothes only after the bill is paid.</li>
            <li>We pay you every week to the bank account you give us.</li>
            <li>Referrals: share your link. When someone you invite hits their target twice, you get {naira(info.referral_bonus_kobo)}. For their first {info.referral_share_months} months, {info.referral_share_pct}% of their pay goes to you each week they hit target. If you were invited, that {info.referral_share_pct}% comes from your pay and shows in your pay history.</li>
          </ol>
          {info.hub?.maps_url && <p className="mt-3 text-sm"><a href={info.hub.maps_url} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-dark underline">Open the hub on the map</a></p>}
        </section>

        <section className="card p-6" aria-labelledby="grow">
          <h2 id="grow" className="text-lg font-semibold">How to get clients</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
            <li>Print a sticker or flyer with the LaundryPoint name, your photo and your phone number, and share it around your area.</li>
            <li>Tell everyone in your apartment, hostel or street that you are now a LaundryPoint agent.</li>
            <li>Remind people about curtains, duvets and bedding: they count as 2 each.</li>
            <li>Treat it as your own small business: be on time, be polite and follow up.</li>
          </ul>
        </section>

        <AgentSignupForm info={info} refCode={code} signedIn={!!user} />
        {info.contact_phone && <p className="text-center text-sm text-ink-soft">Questions? Call {info.contact_phone}.</p>}
      </div>
    </main>
  );
}
