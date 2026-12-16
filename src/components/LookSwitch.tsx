"use client";

import { useSyncExternalStore } from "react";
import { applyLook, readLook, subscribeLook, type Look } from "@/lib/look";

const OPTIONS: { id: Look; label: string }[] = [
  { id: "pit-boss", label: "Pit Boss" },
  { id: "midnight", label: "Midnight Arena" },
];

export function LookSwitch() {
  const look = useSyncExternalStore(subscribeLook, readLook, () => "pit-boss" as const);

  return (
    <div className="look-switch" role="group" aria-label="Look">
      <p className="look-switch-kicker">Look</p>
      <div className="look-switch-row">
        {OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={look === opt.id}
            onClick={() => applyLook(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
