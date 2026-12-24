import { redirect } from "next/navigation";

export default function HistoryPage() {
  redirect("/stats?tab=history");
}
