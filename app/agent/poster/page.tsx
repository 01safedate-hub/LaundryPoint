import { createClient } from "@/lib/supabase/server";
import { longDate } from "@/lib/money";
import { PhotoUpload } from "@/components/agent/PhotoUpload";

export const metadata = { title: "My poster" };
type Media = { photo_path: string | null; photo_at: string | null; poster_path: string | null; poster_at: string | null };

export default async function AgentPoster() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: me }, { data: mediaRaw }] = await Promise.all([supabase.rpc("xa_me"), supabase.rpc("xa_media")]);
  const status = (me as { status?: string } | null)?.status;
  if (!user || status !== "approved") return <p className="card p-5 text-sm">Your poster is made after your agent account is approved.</p>;
  const m = (mediaRaw ?? {}) as unknown as Media;
  const paths = [m.photo_path, m.poster_path].filter(Boolean) as string[];
  const { data: signed } = paths.length ? await supabase.storage.from("agent-media").createSignedUrls(paths, 3600) : { data: [] };
  const url = (p: string | null) => (p ? signed?.find((s) => s.path === p)?.signedUrl ?? null : null);
  const photo = url(m.photo_path);
  const poster = url(m.poster_path);
  const posterIsPdf = m.poster_path?.endsWith(".pdf");
  return (
    <>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">My poster</h1>
        <p className="mt-1 text-sm text-ink-soft">We make you a LaundryPoint poster with your photo and phone number. Print it and put it up where people will see it, so clients call you.</p>
      </div>

      <section className="card space-y-4 p-6" aria-labelledby="s1">
        <h2 id="s1" className="text-lg font-semibold">Step 1: your photo</h2>
        <div className="flex flex-wrap items-start gap-5">
          {photo
            ? <img src={photo} alt="Your profile photo" className="h-36 w-36 rounded-xl border border-line object-cover" />
            : <div className="grid h-36 w-36 place-items-center rounded-xl border border-dashed border-line text-center text-xs text-ink-mute">No photo yet</div>}
          <div className="min-w-0 flex-1 space-y-2 text-sm">
            <p>Use a clear, recent photo of your face and shoulders.</p>
            <ul className="list-disc space-y-1 pl-5 text-ink-soft">
              <li>Stand in good light, facing a window or outside.</li>
              <li>Plain background, no sunglasses, no filters.</li>
              <li>Smile: people trust a friendly face.</li>
            </ul>
            <PhotoUpload userId={user.id} hasPhoto={!!m.photo_path} />
            {m.photo_at && <p className="text-xs text-ink-mute">Uploaded {longDate(m.photo_at)}</p>}
          </div>
        </div>
      </section>

      <section className="card space-y-3 p-6" aria-labelledby="s2">
        <h2 id="s2" className="text-lg font-semibold">Step 2: your poster</h2>
        {poster ? (
          <>
            {posterIsPdf ? <p className="text-sm">Your poster is ready (PDF).</p> : <img src={poster} alt="Your LaundryPoint poster" className="max-h-[520px] w-auto rounded-lg border border-line" />}
            <a href={poster} download target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex">Download poster</a>
            {m.poster_at && <p className="text-xs text-ink-mute">Made {longDate(m.poster_at)}</p>}
            <ul className="list-disc space-y-1 pl-5 text-sm text-ink-soft">
              <li>Print it at any business centre (A4 or A3, colour).</li>
              <li>Put it up in your hostel, street, shop, church or office notice board (ask permission first).</li>
              <li>Share it on your WhatsApp status and in your groups too.</li>
            </ul>
          </>
        ) : (
          <p className="text-sm text-ink-soft">{m.photo_path ? "We are making your poster. You will get an email when it is ready, usually within 2 working days." : "Upload your photo first. We then make your poster and email you."}</p>
        )}
      </section>
    </>
  );
}
