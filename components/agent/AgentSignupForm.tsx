"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cleanPhone, isPwnedPassword, MIN_PASSWORD, passwordProblem, PWNED_MESSAGE } from "@/lib/auth";
import { applyAsAgent } from "@/app/agent/actions";
import { inputCls, labelCls } from "@/components/admin/ui";
import { naira } from "@/lib/format";
import type { PublicInfo } from "@/lib/agent";

export function AgentSignupForm({ info, refCode, signedIn }: { info: PublicInfo; refCode: string; signedIn: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"dropoff" | "pickup">("dropoff");
  const [target, setTarget] = useState(info.min_target);
  const [quote, setQuote] = useState<{ pay_kobo: number; pct: number } | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const targets: number[] = [];
  for (let u = info.min_target; u <= info.max_target; u += info.step) targets.push(u);

  useEffect(() => {
    let on = true;
    void createClient().rpc("xa_quote", { _mode: mode, _units: target }).then(({ data }) => { if (on) setQuote((data as { pay_kobo: number; pct: number } | null) ?? null); });
    return () => { on = false; };
  }, [mode, target]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null);
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    if (!agreed) return setErr("Read the rules above and tick the box to accept them.");
    if (get("address").length < 5) return setErr("Enter your address (at least 5 characters).");
    if (!/^\d{10}$/.test(get("account_number").replace(/\D/g, ""))) return setErr("Enter your 10-digit bank account number.");
    if (get("bank_name").length < 2 || get("account_name").length < 2) return setErr("Enter your bank name and the name on the account.");
    setBusy(true);
    if (!signedIn) {
      const fullName = get("full_name"); const email = get("email").toLowerCase(); const phone = cleanPhone(get("phone")); const password = String(f.get("password") ?? "");
      if (fullName.length < 2) { setBusy(false); return setErr("Enter your full name."); }
      if (!phone) { setBusy(false); return setErr("Enter a valid phone number, for example 08012345678."); }
      const problem = passwordProblem(password, email);
      if (problem) { setBusy(false); return setErr(problem); }
      if (password !== String(f.get("confirm") ?? "")) { setBusy(false); return setErr("The two passwords do not match."); }
      if (await isPwnedPassword(password)) { setBusy(false); return setErr(PWNED_MESSAGE); }
      const { data, error } = await createClient().auth.signUp({ email, password, options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/agent`,
        data: { full_name: fullName, phone, marketing_opt_in: "false", whatsapp_opt_in: false } } });
      if (error) { setBusy(false); return setErr(error.message.toLowerCase().includes("rate") ? "Too many attempts. Please wait a few minutes and try again." : error.message); }
      if (data.user && data.user.identities && data.user.identities.length === 0) { setBusy(false); return setErr("An account with this email already exists. Sign in first, then open this page again."); }
      if (!data.session) { setBusy(false); return setErr("Check your email to confirm your account, then sign in and open this page again to finish."); }
    }
    const r = await applyAsAgent({ mode, target, address: get("address"), area: get("area"), bankName: get("bank_name"), accountNumber: get("account_number"),
      accountName: get("account_name"), ref: refCode, termsVersion: info.terms_version, agreed });
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    router.replace("/agent?welcome=1"); router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="card space-y-5 p-6" noValidate>
      <h2 className="text-lg font-semibold">Sign up</h2>
      {err && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</p>}
      {!signedIn ? (
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Your details</legend>
          <div><label htmlFor="full_name" className={labelCls}>Full name</label><input id="full_name" name="full_name" required autoComplete="name" className={inputCls} /></div>
          <div><label htmlFor="phone" className={labelCls}>Phone number</label><input id="phone" name="phone" required inputMode="tel" autoComplete="tel" className={inputCls} /></div>
          <div className="sm:col-span-2"><label htmlFor="email" className={labelCls}>Email</label><input id="email" name="email" type="email" required autoComplete="email" className={inputCls} /></div>
          <div><label htmlFor="password" className={labelCls}>Password</label><input id="password" name="password" type="password" required minLength={MIN_PASSWORD} autoComplete="new-password" className={inputCls} /><p className="mt-1 text-xs text-ink-mute">At least {MIN_PASSWORD} characters.</p></div>
          <div><label htmlFor="confirm" className={labelCls}>Confirm password</label><input id="confirm" name="confirm" type="password" required autoComplete="new-password" className={inputCls} /></div>
        </fieldset>
      ) : <p className="text-sm text-ink-soft">You are signed in. We will use the name, phone and email on your account.</p>}

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold">How you will work</legend>
        <div role="radiogroup" aria-label="Drop-off or pickup" className="grid gap-2 sm:grid-cols-2">
          {([["dropoff", "I will drop clothes off at the hub", "Higher pay. You must visit the hub once before approval."], ["pickup", "LaundryPoint picks up from me", `Lower pay to cover transport. At least ${info.min_pickup_pieces} clothes per pickup.`]] as const).map(([k, title, hint]) => (
            <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)}
              className={`rounded-md border p-3 text-left text-sm ${mode === k ? "border-brand bg-brand-tint" : "border-line bg-white"}`}>
              <span className="block font-semibold">{title}</span><span className="block text-ink-soft">{hint}</span>
            </button>
          ))}
        </div>
        <div>
          <label htmlFor="target" className={labelCls}>Weekly target (clothes)</label>
          <select id="target" value={target} onChange={(e) => setTarget(Number(e.target.value))} className={inputCls}>
            {targets.map((u) => <option key={u} value={u}>{u.toLocaleString("en-NG")}</option>)}
          </select>
          <p className="mt-1 text-sm font-medium" aria-live="polite">{quote ? `Hit it and earn ${naira(quote.pay_kobo)} for the week (${quote.pct}%).` : " "}</p>
          <p className="text-xs text-ink-mute">Miss it and you earn {info.miss_pct}% of what your clients paid. You can change your target later; it starts the next Monday.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label htmlFor="address" className={labelCls}>Your address{mode === "pickup" ? " (where we pick up)" : ""}</label><input id="address" name="address" required maxLength={300} className={inputCls} /></div>
          <div><label htmlFor="area" className={labelCls}>Area or estate</label><input id="area" name="area" maxLength={80} className={inputCls} placeholder="e.g. Ifite, Amawbia" /></div>
        </div>
      </fieldset>

      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Where we pay you</legend>
        <div><label htmlFor="bank_name" className={labelCls}>Bank</label><input id="bank_name" name="bank_name" required maxLength={60} className={inputCls} /></div>
        <div><label htmlFor="account_number" className={labelCls}>Account number</label><input id="account_number" name="account_number" required inputMode="numeric" maxLength={10} className={inputCls} /></div>
        <div className="sm:col-span-2"><label htmlFor="account_name" className={labelCls}>Account name</label><input id="account_name" name="account_name" required maxLength={80} className={inputCls} /></div>
      </fieldset>

      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
        <span>I have read the rules above. I will never charge clients more than LaundryPoint&apos;s prices, and I understand my account ends if I do.</span></label>
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Sending" : "Send my application"}</button>
      {mode === "dropoff" && info.hub?.address && <p className="text-xs text-ink-mute">After you apply, visit the hub once so we can meet you: {info.hub.address}.</p>}
    </form>
  );
}
