// An approved EXTERNAL agent registers a new client (name, phone, email). The client gets a real account and an
// email to choose a password, and is linked to the agent for one year (client_attributions, source external_agent).
// Agents can never claim a client LaundryPoint already has: an existing phone number or email is refused.
import { createClient } from "npm:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SITE = Deno.env.get("SITE_URL") ?? "https://laundrypoint.app";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const clean = (v: unknown) => String(v ?? "").trim();

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const auth = req.headers.get("Authorization");
  if (!auth) return json(401, { error: "not_signed_in" });
  const caller = createClient(URL_, ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: who } = await caller.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  const me = who.user?.id;
  if (!me) return json(401, { error: "not_signed_in" });

  const admin = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: agent } = await admin.from("external_agents").select("user_id,status").eq("user_id", me).maybeSingle();
  const { data: meProfile } = await admin.from("profiles").select("status").eq("id", me).maybeSingle();
  if (!agent || agent.status !== "approved" || (meProfile?.status ?? "active") !== "active") return json(403, { error: "not_allowed" });

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json(400, { error: "bad_request" }); }
  const name = clean(b.full_name).replace(/\s+/g, " ");
  const digits = clean(b.phone).replace(/\D/g, "");
  const mail = clean(b.email).toLowerCase();
  const whatsappOptIn = b.whatsapp_opt_in === true;
  if (name.length < 2 || name.length > 80) return json(400, { error: "invalid_name" });
  if (digits.length < 10 || digits.length > 15) return json(400, { error: "invalid_phone" });
  if (!EMAIL_RE.test(mail) || mail.length > 120) return json(400, { error: "invalid_email" });
  const tail = digits.slice(-10);

  const { data: byPhone } = await admin.from("profiles").select("id").like("phone", `%${tail}`).limit(1);
  if (byPhone && byPhone.length) return json(409, { error: "client_already_with_us" });
  const { data: byEmail } = await admin.from("profiles").select("id").ilike("email", mail).limit(1);
  if (byEmail && byEmail.length) return json(409, { error: "client_already_with_us" });

  const phoneFull = digits.startsWith("234") ? `+${digits}` : digits.length === 10 ? `0${digits}` : digits;
  const inv = await admin.auth.admin.inviteUserByEmail(mail, {
    data: { full_name: name, phone: phoneFull, whatsapp_opt_in: whatsappOptIn },
    redirectTo: `${SITE}/auth/callback?next=/account`,
  });
  if (inv.error || !inv.data.user) return json(400, { error: inv.error?.message ?? "create_failed" });
  const id = inv.data.user.id;
  await admin.from("profiles").update({ full_name: name, whatsapp_opt_in: whatsappOptIn, whatsapp_opt_in_at: whatsappOptIn ? new Date().toISOString() : null }).eq("id", id);
  const link = await admin.from("client_attributions").insert({ customer_id: id, agent_id: me, source: "external_agent", set_by: me });
  if (link.error) return json(500, { error: "link_failed" });
  return json(200, { ok: true, id, name, phone: phoneFull, email: mail });
});
