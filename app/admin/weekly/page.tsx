import { redirect } from "next/navigation";

// The weekly team bonus was retired on 14 Dec 2026 (salaries now follow the cycle result). See Profit and salaries.
export default function WeeklyPage() {
  redirect("/admin/cycles");
}
