"use client";

import { GlancePercents } from "@/components/GlancePercents";
import { RollStrip } from "@/components/RollStrip";
import { money, pct } from "@/lib/format";
import { strategyLabel } from "@/lib/strategies";
import { computeStats, historyTotals, sessionForStats, usableRolls } from "@/lib/stats";
import { useStore } from "@/lib/store";

export default function StatsPage() {
  const { active, sessions, customStrategies } = useStore();
  const session = sessionForStats(active, sessions);
  const totals = historyTotals(sessions);
  const rolls = session ? usableRolls(session.rolls) : [];
  if (!session || !rolls.length) {
    return (
      <div className="empty-help">
        <h1 className="font-[family-name:var(--font-display)] text-2xl text-gold">Stats</h1>
        <p className="text-muted mt-3">Log a few rolls on Table and this board fills in.</p>
        <a href="/" className="inline-block mt-4">
          Go to Table
        </a>
      </div>
    );
  }
  const s = computeStats(rolls);
  const strategy =
    typeof session.strategyId === "string"
      ? strategyLabel(session.strategyId, customStrategies)
      : "Unknown strategy";
  const avg =
    s.rollsPerShooter.length > 0
      ? (s.rollsPerShooter.reduce((a, b) => a + b, 0) / s.rollsPerShooter.length).toFixed(1)
      : "—";

  return (
    <div className="space-y-5">
      <h1 className="font-[family-name:var(--font-display)] text-2xl text-gold">Stats</h1>
      <p className="text-sm text-muted">
        {session.casino || "Table"} · {strategy} · {rolls.length} rolls · {s.sevenOuts} seven-outs ·{" "}
        {s.pointsMade} points made · {avg} rolls/shooter
      </p>

      <section>
        <h2 className="text-sm font-semibold mb-2">All sessions</h2>
        <div className="flex justify-between gap-2 text-sm bg-black/25 rounded-lg px-3 py-2">
          <span>
            Overall <span className="text-muted">· {totals.sessions}</span>
          </span>
          <span className={totals.pnl >= 0 ? "text-win" : "text-danger"}>{money(totals.pnl, true)}</span>
        </div>
        <div className="space-y-1 mt-1">
          {totals.byStrategy.map((row) => (
            <div
              key={row.strategyId}
              className="flex justify-between gap-2 text-sm bg-black/25 rounded-lg px-3 py-2"
            >
              <span className="truncate">
                {row.strategyId === "unknown"
                  ? "Unknown strategy"
                  : strategyLabel(row.strategyId, customStrategies)}
              </span>
              <span className={`shrink-0 ${row.pnl >= 0 ? "text-win" : "text-danger"}`}>
                {row.sessions} · {money(row.pnl, true)}
              </span>
            </div>
          ))}
        </div>
      </section>

      <GlancePercents rolls={rolls} windowSize={90} />

      <div>
        <p className="text-[11px] uppercase tracking-widest text-muted mb-2">Last 21</p>
        <RollStrip rolls={rolls} n={21} withPuck />
      </div>

      <section>
        <h2 className="text-sm font-semibold mb-2">Grouped pairs</h2>
        <div className="space-y-1">
          {s.groups.map((g) => (
            <div key={g.key} className="flex justify-between text-sm bg-black/25 rounded-lg px-3 py-2">
              <span>{g.key}</span>
              <span>
                {g.count} · {pct(g.pct)}{" "}
                <span className="text-muted">({pct(g.exp)})</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">Hard vs easy</h2>
        <div className="grid grid-cols-4 gap-2">
          {([4, 6, 8, 10] as const).map((n) => (
            <div key={n} className="bg-black/25 rounded-lg px-2 py-2 text-center text-sm">
              <div className="text-muted text-xs">{n}</div>
              <div>H {s.hard[n].hard}</div>
              <div>E {s.hard[n].easy}</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold mb-2">36 faces</h2>
        <p className="text-xs text-muted mb-2">
          {s.knownFaces} rolls with a known pair. Totals-only taps are left off this grid.
        </p>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px]">
          <div />
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={`h${n}`} className="text-muted">
              {n}
            </div>
          ))}
          {s.faces.map((row, i) => (
            <div key={`r${i}`} className="contents">
              <div className="text-muted self-center">{i + 1}</div>
              {row.map((c, j) => (
                <div key={`${i}-${j}`} className="h-8 rounded bg-black/30 flex items-center justify-center">
                  {c || ""}
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>

      {s.repeaters.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold mb-2">Repeaters</h2>
          <div className="flex flex-wrap gap-2">
            {s.repeaters.map((r) => (
              <span key={r.total} className="px-2 py-1 rounded-md bg-black/30 text-sm">
                {r.total} × {r.max}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
