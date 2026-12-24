import { Suspense } from "react";
import { TableBuyIn } from "@/components/TableBuyIn";

export default function TablePage() {
  return (
    <Suspense
      fallback={
        <div className="table-buyin space-y-5">
          <h1 className="font-[family-name:var(--font-display)] text-3xl text-gold tracking-wide">
            Buy in
          </h1>
          <p className="text-sm text-muted">Loading table…</p>
        </div>
      }
    >
      <TableBuyIn />
    </Suspense>
  );
}
