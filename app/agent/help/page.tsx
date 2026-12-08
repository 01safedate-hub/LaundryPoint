import { createClient } from "@/lib/supabase/server";
import { naira } from "@/lib/format";
import type { AgentMe } from "@/lib/agent";

export const metadata = { title: "How it works" };

export default async function AgentHelp() {
  const supabase = await createClient();
  const [{ data }, { data: contact }] = await Promise.all([supabase.rpc("xa_me"), supabase.from("settings").select("value").eq("key", "contact").maybeSingle()]);
  const me = data as unknown as AgentMe | null;
  const miss = me?.rules.miss_pct ?? 15;
  const phone = ((contact?.value ?? {}) as { phone?: string }).phone;
  const qa: [string, React.ReactNode][] = [
    ["What do I do?", "Find people who need laundry: friends, neighbours, hostels, offices, shops. Add them as your clients, list their clothes, then either drop the clothes at our hub or ask us to pick up. We wash, iron and return them."],
    ["How am I paid?", <>Every week (Monday to Sunday) you have a target number of clothes. If your clients pay for at least that many clothes in the week, you earn your full target pay{me ? <> (now {naira(me.target_pay_kobo)} for {me.target_units} clothes)</> : null}. If you miss it, you earn {miss}% of what your clients paid. Pay is worked out every Monday and sent to your bank.</>],
    ["When does a cloth count?", "Only when the client has paid for the order. Clothes that are counted but not paid do not count yet. Big items (duvets, curtains, heavy coats, suits, agbada, two-piece sets) count as 2."],
    ["What does “Client has not paid yet” mean?", "We have counted the clothes and the client still owes money. Call the client and ask them to pay by transfer using the order number. As soon as they pay, those clothes count for you."],
    ["Can I change my target?", "Yes. A higher target pays more, but if you miss it you earn only the small percentage. A new target starts the next Monday."],
    ["Who are my clients?", `A client is linked to you once you add them (or the desk marks you as the person who brought them). They stay yours for ${me?.rules.link_months ?? 12} months, so you earn on every order they make in that time.`],
    ["Drop-off or pickup?", `If you chose drop-off, bring the clothes to our hub yourself. If you chose pickup, ask for a pickup once you have at least ${me?.rules.min_pickup_pieces ?? 20} clothes listed.`],
    ["Inviting other agents", "Share your invite link. When someone you invite hits their target twice you get a bonus, and a small share of their pay for their first months. It goes into your referral wallet; withdraw it when it reaches the minimum."],
    ["My poster", "Upload a clear photo in “My poster”. We design a LaundryPoint poster with your photo and phone number for you to print and put up."],
    ["Rules", "Charge clients only our prices: never add your own fee. Be polite and on time. Breaking the rules ends your account."],
  ];
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">How it works</h1>
      <section className="card divide-y divide-line">
        {qa.map(([q, a]) => (
          <details key={q} className="group p-4">
            <summary className="cursor-pointer list-none font-semibold marker:hidden">
              <span className="mr-2 inline-block text-brand transition-transform group-open:rotate-90">›</span>{q}
            </summary>
            <div className="mt-2 pl-5 text-sm text-ink-soft">{a}</div>
          </details>
        ))}
      </section>
      {phone && <p className="text-sm text-ink-soft">Still confused? Call us on <a className="font-semibold text-brand-dark" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>.</p>}
    </>
  );
}
