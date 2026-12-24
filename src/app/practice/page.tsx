"use client";

import { PracticeTable } from "@/components/PracticeTable";

export default function PracticePage() {
  return (
    <div className="practice-page h-full min-h-0">
      <div className="practice-landscape">
        <PracticeTable />
      </div>
    </div>
  );
}
