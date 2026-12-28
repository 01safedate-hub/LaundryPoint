/** What an agent does when they bring someone who wants to be an agent. */
export function NewAgentSteps({ phone }: { phone: string | null }) {
  const intl = phone ? phone.replace(/\D/g, "").replace(/^0/, "234") : null;
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Bringing a new agent?</p>
      <ol className="mt-1 list-decimal space-y-1 pl-5">
        <li>Contact management and give them the person&apos;s name and phone number.</li>
        <li>Tell the new person they must visit us in person to be fully onboarded. They are not an agent until that is done.</li>
      </ol>
      {phone && <p className="mt-2 flex flex-wrap gap-4 font-semibold"><a className="underline" href={`tel:${phone}`}>Call {phone}</a><a className="underline" href={`https://wa.me/${intl}`} target="_blank" rel="noreferrer">WhatsApp management</a></p>}
    </div>
  );
}
