import { redirect } from "next/navigation";
import { requireRole } from "@/lib/roles";
import { naira } from "@/lib/format";
import { WithdrawCommission, type Wallet } from "@/components/staff/WithdrawCommission";
export const metadata={title:"My commissions"}; export const dynamic="force-dynamic";
const money=(v:number)=>naira(Number(v)||0);
const day=(v:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",day:"numeric",month:"short",year:"numeric"}).format(new Date(v));
export default async function MyCommissions(){
 const {supabase,user,roles}=await requireRole(["commission_agent", "delivery_agent"]);
 if(!roles.includes("commission_agent")) redirect("/staff/my-target");
 const [{data:commissions},{data:payouts},{data:holds},{data:wallet}]=await Promise.all([
  supabase.from("commissions").select("id,order_id,order_sequence,rate,basis_kobo,amount_kobo,status,created_at").eq("agent_id",user.id).order("created_at",{ascending:false}).limit(200),
  supabase.from("commission_payouts").select("id,period_start,period_end,amount_kobo,gross_kobo,running_costs_kobo,status,payment_method,payment_reference,paid_at").eq("agent_id",user.id).order("created_at",{ascending:false}).limit(100),
  (supabase as any).from("agent_commission_holds").select("starts_at,ends_at,reason").eq("agent_id",user.id).gt("ends_at",new Date().toISOString()).order("ends_at",{ascending:false}).limit(5),
  supabase.rpc("my_commission_wallet")
 ]);
 const w=wallet as unknown as Wallet|null;
 const rows=commissions??[]; const total=(statuses:string[])=>rows.filter(x=>statuses.includes(x.status)).reduce((n,x)=>n+Number(x.amount_kobo),0);
 return <div className="space-y-6"><div><h1 className="text-2xl font-bold tracking-tight">My commissions</h1><p className="mt-1 text-sm text-ink-soft">Earned only after eligible service payments succeed. Transport fares and refunds are excluded.</p></div>
 {w&&!w.started&&<section className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><b>Commission has not started yet.</b> It starts once LaundryPoint has recovered its start-up costs. Orders delivered before then do not earn commission. Keep bringing in customers: their orders after that point will count.</section>}
 <div className="grid gap-3 sm:grid-cols-3">{[["Awaiting review",total(["pending"])],["Approved, unpaid",total(["approved"])],["Paid",total(["paid"]) ]].map(([label,value])=><div key={String(label)} className="card p-4"><p className="text-sm text-ink-soft">{label}</p><p className="mt-1 text-2xl font-bold">{money(Number(value))}</p></div>)}</div>
 {(holds??[]).length>0&&<section className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950"><h2 className="font-semibold">Temporary commission hold</h2>{(holds??[]).map((h:any,i:number)=><p key={i} className="mt-1 text-sm">{h.reason} · Ends {day(h.ends_at)}</p>)}</section>}
 {w&&<WithdrawCommission w={w}/>}
 <section className="card overflow-x-auto p-4"><h2 className="font-semibold">Commission ledger</h2><table className="mt-3 w-full text-left text-sm"><thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Date</th><th className="p-2">Order</th><th className="p-2">Type</th><th className="p-2">Rate</th><th className="p-2">Eligible amount</th><th className="p-2">Commission</th><th className="p-2">Status</th></tr></thead><tbody>{rows.map(x=><tr key={x.id} className="border-b border-line"><td className="p-2">{day(x.created_at)}</td><td className="p-2">{x.order_id.slice(0,8)}</td><td className="p-2">{x.order_sequence===1?"First order":"Repeat order"}</td><td className="p-2">{(Number(x.rate)*100).toFixed(0)}%</td><td className="p-2">{money(Number(x.basis_kobo))}</td><td className="p-2 font-medium">{money(Number(x.amount_kobo))}</td><td className="p-2 capitalize">{x.status}</td></tr>)}{!rows.length&&<tr><td colSpan={7} className="p-4 text-ink-soft">No eligible paid orders yet.</td></tr>}</tbody></table></section>
 <section className="card overflow-x-auto p-4"><h2 className="font-semibold">Payout history</h2><table className="mt-3 w-full text-left text-sm"><thead><tr className="border-b border-line text-ink-soft"><th className="p-2">Period</th><th className="p-2">You receive</th><th className="p-2">Status</th><th className="p-2">Reference</th><th className="p-2">Paid on</th></tr></thead><tbody>{(payouts??[]).map(p=><tr key={p.id} className="border-b border-line"><td className="p-2">{day(p.period_start)} – {day(p.period_end)}</td><td className="p-2 font-medium">{money(Number(p.amount_kobo))}{Number(p.running_costs_kobo)>0&&<span className="block text-xs font-normal text-ink-mute">{money(Number(p.gross_kobo))} less {money(Number(p.running_costs_kobo))} running costs</span>}</td><td className="p-2 capitalize">{p.status}</td><td className="p-2">{p.payment_reference||"—"}</td><td className="p-2">{p.paid_at?day(p.paid_at):"—"}</td></tr>)}{!(payouts??[]).length&&<tr><td colSpan={5} className="p-4 text-ink-soft">No payouts recorded yet.</td></tr>}</tbody></table></section></div>;
}
