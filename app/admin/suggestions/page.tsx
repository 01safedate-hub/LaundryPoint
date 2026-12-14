import { requireRole } from "@/lib/roles";
import { longDate } from "@/lib/money";
import { SuggestionAnswer } from "@/components/admin/SuggestionAnswer";

export const metadata = { title: "Staff suggestions" };
export const dynamic = "force-dynamic";

type S = { id: string; body: string; status: "new" | "read" | "done"; reply: string | null; replied_at: string | null; created_at: string; anonymous: boolean; name: string | null };
const STATUS = { new: "New", read: "Read", done: "Done" } as const;

export default async function AdminSuggestionsPage() {
  const { supabase } = await requireRole(["super_admin"]);
  const { data } = await supabase.rpc("admin_suggestions");
  const list = (Array.isArray(data) ? data : []) as S[];
  const fresh = list.filter((s) => s.status === "new").length;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Staff suggestions</h1>
        <p className="mt-1 text-sm text-ink-soft">From the suggestion box in the staff app. {fresh} new. Replies show to the person who sent it (not for suggestions sent without a name).</p>
      </div>
      {list.length === 0 ? <p className="card p-5 text-sm text-ink-soft">No suggestions yet.</p> : (
        <ul className="space-y-3">{list.map((s) => (
          <li key={s.id} className={`card space-y-3 p-5 text-sm ${s.status === "new" ? "border-brand/40" : ""}`}>
            <div className="flex flex-wrap justify-between gap-2"><span className="font-semibold">{s.anonymous ? "Sent without a name" : s.name ?? "Staff"}</span><span className="text-ink-mute">{longDate(s.created_at.slice(0, 10))} · {STATUS[s.status]}</span></div>
            <p className="whitespace-pre-line">{s.body}</p>
            {s.reply && <p className="rounded-md border border-line bg-canvas p-3"><strong>Your reply:</strong> {s.reply}</p>}
            <SuggestionAnswer id={s.id} status={s.status} canReply={!s.anonymous} />
          </li>))}</ul>
      )}
    </div>
  );
}
