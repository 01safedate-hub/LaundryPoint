import { requireRole } from "@/lib/roles";
import { longDate } from "@/lib/money";
import { ALL_STAFF } from "@/lib/staff-roles";
import { SuggestionForm } from "@/components/staff/SuggestionForm";

export const metadata = { title: "Suggestion box" };
export const dynamic = "force-dynamic";

type S = { id: string; body: string; status: "new" | "read" | "done"; reply: string | null; replied_at: string | null; created_at: string };
const STATUS = { new: "Not read yet", read: "Read", done: "Done" } as const;

export default async function SuggestionsPage() {
  const { supabase } = await requireRole([...ALL_STAFF]);
  const { data } = await supabase.rpc("my_suggestions");
  const list = (Array.isArray(data) ? data : []) as S[];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Suggestion box</h1>
        <p className="mt-1 text-sm text-ink-soft">Ideas to bring in more clients, cut costs or make the work better go straight to the super admin. You can send without your name.</p>
      </div>
      <SuggestionForm />
      <section className="card overflow-hidden" aria-labelledby="mine">
        <h2 id="mine" className="border-b border-line p-4 text-lg font-semibold">My suggestions</h2>
        {list.length === 0 ? <p className="p-5 text-sm text-ink-soft">You have not sent any yet. Suggestions sent without your name are not listed here.</p> : (
          <ul className="divide-y divide-line">{list.map((s) => (
            <li key={s.id} className="space-y-2 p-4 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><span className="text-ink-mute">{longDate(s.created_at.slice(0, 10))}</span><span className="rounded-full border border-line px-2 py-0.5 text-xs">{STATUS[s.status]}</span></div>
              <p className="whitespace-pre-line">{s.body}</p>
              {s.reply && <p className="rounded-md border border-line bg-canvas p-3"><strong>Reply:</strong> {s.reply}</p>}
            </li>))}</ul>
        )}
      </section>
    </div>
  );
}
