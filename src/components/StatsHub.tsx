"use client";

import { Suspense, useId, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { HistoryBoard } from "@/components/HistoryBoard";
import { StatsBoard } from "@/components/StatsBoard";
import { statsTabFromQuery, statsTabHref, type StatsTabId } from "@/lib/nav";

const TABS: { id: StatsTabId; label: string }[] = [
  { id: "stats", label: "Stats" },
  { id: "history", label: "History" },
];

export function StatsHub({ initialTab }: { initialTab: StatsTabId }) {
  return (
    <Suspense fallback={<StatsHubView tab={initialTab} />}>
      <StatsHubFromQuery fallback={initialTab} />
    </Suspense>
  );
}

function StatsHubFromQuery({ fallback }: { fallback: StatsTabId }) {
  const searchParams = useSearchParams();
  const tab = statsTabFromQuery(searchParams.get("tab") ?? fallback);
  return <StatsHubView tab={tab} />;
}

function StatsHubView({ tab }: { tab: StatsTabId }) {
  const tablistId = useId();
  const router = useRouter();
  const refs = useRef<Partial<Record<StatsTabId, HTMLButtonElement | null>>>({});
  const [picked, setPicked] = useState<StatsTabId | null>(null);
  const [seen, setSeen] = useState(tab);
  if (tab !== seen) {
    setSeen(tab);
    setPicked(null);
  }
  const shown = picked ?? tab;

  function select(next: StatsTabId, focus = false) {
    setPicked(next);
    router.replace(statsTabHref(next), { scroll: false });
    if (focus) queueMicrotask(() => refs.current[next]?.focus());
  }

  function move(from: StatsTabId, dir: -1 | 1) {
    const i = TABS.findIndex((item) => item.id === from);
    const next = TABS[(i + dir + TABS.length) % TABS.length];
    if (next) select(next.id, true);
  }

  return (
    <div className="stats-hub">
      <div className="learn-tabs stats-tabs" role="tablist" aria-label="Stats sections" id={tablistId}>
        {TABS.map((item) => {
          const selected = shown === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${tablistId}-${item.id}`}
              aria-selected={selected}
              aria-controls={`${tablistId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              className={selected ? "learn-tab is-on" : "learn-tab"}
              ref={(node) => {
                refs.current[item.id] = node;
              }}
              onClick={() => select(item.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                  event.preventDefault();
                  move(item.id, 1);
                } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                  event.preventDefault();
                  move(item.id, -1);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  select("stats", true);
                } else if (event.key === "End") {
                  event.preventDefault();
                  select("history", true);
                }
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${tablistId}-panel-${shown}`} aria-labelledby={`${tablistId}-${shown}`}>
        {shown === "history" ? <HistoryBoard /> : <StatsBoard />}
      </div>
    </div>
  );
}
