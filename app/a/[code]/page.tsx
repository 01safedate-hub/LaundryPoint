import { redirect } from "next/navigation";

// Short referral link: laundrypoint.app/a/K7Q2XM opens the agent sign-up with the referrer filled in.
export default async function ShortAgentLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const clean = /^[A-Za-z0-9]{6}$/.test(code) ? code.toUpperCase() : "";
  redirect(clean ? `/agent-signup?ref=${clean}` : "/agent-signup");
}
