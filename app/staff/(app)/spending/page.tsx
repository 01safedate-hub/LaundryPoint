import { redirect } from "next/navigation";

// Replaced by Company money (every expense with its receipt, plus profit or loss for the cycle).
export default function SpendingPage() {
  redirect("/staff/company");
}
