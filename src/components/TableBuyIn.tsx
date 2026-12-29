"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LiveTable } from "@/components/LiveTable";
import { StrategyPicker } from "@/components/StrategyPicker";
import { liveTableFieldPays, tableRulesWithVigs } from "@/lib/payouts";
import { strategyLabel, tableStrategyFromQuery } from "@/lib/strategies";
import { useStore } from "@/lib/store";
import type { Goal, GoalKind, StrategyId } from "@/lib/types";

function VigChoice({
  label,
  upFront,
  onChange,
}: {
  label: string;
  upFront: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="table-vig-row">
      <p className="table-vig-label">
        {label} <span className="text-gold">5%</span>
      </p>
      <div className="table-vig-choices" role="group" aria-label={`${label} 5%`}>
        <button
          type="button"
          aria-pressed={!upFront}
          onClick={() => onChange(false)}
          className={`pit-btn ${!upFront ? "pit-btn-gold" : ""}`}
        >
          On win
        </button>
        <button
          type="button"
          aria-pressed={upFront}
          onClick={() => onChange(true)}
          className={`pit-btn ${upFront ? "pit-btn-gold" : ""}`}
        >
          Up front
        </button>
      </div>
    </div>
  );
}

function MoneyInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))}
        className="pit-input mt-1"
      />
    </label>
  );
}

export function TableBuyIn() {
  const { active, start, customStrategies } = useStore();
  const searchParams = useSearchParams();
  const queryStrategy = tableStrategyFromQuery(
    searchParams.get("strategy"),
    customStrategies.map((c) => c.id),
  );
  const [casino, setCasino] = useState("River Spirit / Tulsa");
  const [buyIn, setBuyIn] = useState("300");
  const [min, setMin] = useState("10");
  const [strategyId, setStrategyId] = useState<StrategyId>(queryStrategy);
  const [seenQueryStrategy, setSeenQueryStrategy] = useState<StrategyId | null>(
    active ? null : queryStrategy,
  );
  const [winKind, setWinKind] = useState<GoalKind | "none">("dollars");
  const [winVal, setWinVal] = useState("200");
  const [lossKind, setLossKind] = useState<GoalKind | "none">("dollars");
  const [lossVal, setLossVal] = useState("150");
  const [puckOn, setPuckOn] = useState(false);
  const [point, setPoint] = useState<4 | 5 | 6 | 8 | 9 | 10>(4);
  const [fieldBothDouble, setFieldBothDouble] = useState(false);
  const [buyVigUpFront, setBuyVigUpFront] = useState(false);
  const [layVigUpFront, setLayVigUpFront] = useState(false);
  const [err, setErr] = useState("");
  const [editingStrategy, setEditingStrategy] = useState(false);

  if (!active && queryStrategy !== seenQueryStrategy) {
    setSeenQueryStrategy(queryStrategy);
    setStrategyId(queryStrategy);
  }

  const goal = (kind: GoalKind | "none", value: string): Goal | null =>
    kind === "none" ? null : { kind, value: Number(value) };

  function go() {
    const buy = Number(buyIn);
    const tableMin = Number(min);
    if (!(buy > 0) || !(tableMin > 0)) {
      setErr("Enter a buy-in and table min.");
      return;
    }
    if (winKind !== "none" && !(Number(winVal) > 0)) {
      setErr("Enter a win goal amount.");
      return;
    }
    if (lossKind !== "none" && !(Number(lossVal) > 0)) {
      setErr("Enter a loss limit amount.");
      return;
    }
    try {
      const id = start({
        casino,
        buyIn: buy,
        unit: tableMin,
        winGoal: goal(winKind, winVal),
        lossLimit: goal(lossKind, lossVal),
        table: tableRulesWithVigs(
          {
            min: tableMin,
            ...liveTableFieldPays(fieldBothDouble),
            odds: "3-4-5x",
          },
          buyVigUpFront,
          layVigUpFront,
        ),
        strategyId,
        puckOn,
        point,
      });
      if (!id) setErr("Start did not create a session.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Start failed.");
    }
  }

  if (active) return <LiveTable />;

  const stratName = strategyLabel(strategyId, customStrategies);

  return (
    <div className="table-buyin space-y-5">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-3xl text-gold tracking-wide">Buy in</h1>
        <p className="text-sm text-muted mt-1">
          Set the table and the system you will follow. Then step off the rail, tap the roll, glance,
          go back.
        </p>
      </div>

      <ol className="pit-card grid grid-cols-3 gap-2 p-3 text-center text-[11px] text-muted">
        <li>
          <span className="block text-gold font-semibold">1. Table</span>
          Buy-in and min
        </li>
        <li>
          <span className="block text-gold font-semibold">2. Strategy</span>
          What you are betting
        </li>
        <li>
          <span className="block text-gold font-semibold">3. Tap</span>
          Dice, then glance
        </li>
      </ol>

      <label className="block text-sm">
        Casino
        <input
          value={casino}
          onChange={(e) => setCasino(e.target.value)}
          className="pit-input mt-1"
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <MoneyInput label="Buy-in $" value={buyIn} onChange={setBuyIn} />
        <MoneyInput label="Table min $" value={min} onChange={setMin} />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm">
          Win goal
          <select
            value={winKind}
            onChange={(e) => setWinKind(e.target.value as GoalKind | "none")}
            className="pit-select mt-1"
          >
            <option value="none">None</option>
            <option value="dollars">Dollars</option>
            <option value="percent">% of buy-in</option>
            <option value="units">Units</option>
            <option value="minutes">Minutes</option>
          </select>
          {winKind !== "none" && (
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={winVal}
              onChange={(e) => setWinVal(e.target.value.replace(/[^0-9.]/g, ""))}
              className="pit-input mt-2"
            />
          )}
        </label>
        <label className="block text-sm">
          Loss limit
          <select
            value={lossKind}
            onChange={(e) => setLossKind(e.target.value as GoalKind | "none")}
            className="pit-select mt-1"
          >
            <option value="none">None</option>
            <option value="dollars">Dollars</option>
            <option value="percent">% of buy-in</option>
            <option value="units">Units</option>
          </select>
          {lossKind !== "none" && (
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={lossVal}
              onChange={(e) => setLossVal(e.target.value.replace(/[^0-9.]/g, ""))}
              className="pit-input mt-2"
            />
          )}
        </label>
      </div>

      <div className="pit-card table-vigs p-3 space-y-3">
        <div>
          <p className="text-sm font-semibold">Table Vigs</p>
          <p className="text-sm text-muted mt-1">
            Standard commission is <span className="text-gold font-semibold">5%</span>. Buy vig is 5%
            of the wager. Lay vig is 5% of the amount you win.
          </p>
        </div>
        <VigChoice label="Buy vig" upFront={buyVigUpFront} onChange={setBuyVigUpFront} />
        <VigChoice label="Lay vig" upFront={layVigUpFront} onChange={setLayVigUpFront} />
      </div>

      <div className="pit-card p-3 space-y-2">
        <p className="text-sm font-semibold">Field pays</p>
        <p className="text-sm text-muted">
          {fieldBothDouble
            ? "1x on 3, 4, 9, 10, 11 · 2x on 2 · 2x on 12"
            : "1x on 3, 4, 9, 10, 11 · 2x on 2 · 3x on 12"}
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={fieldBothDouble}
            onChange={(e) => setFieldBothDouble(e.target.checked)}
          />
          2 pays 2x and 12 pays 2x
        </label>
      </div>

      <div className="pit-card p-3 space-y-2">
        <p className="text-sm font-semibold">First roll — is the puck on?</p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPuckOn(false)}
            className={`flex-1 pit-btn ${!puckOn ? "pit-btn-gold" : ""}`}
          >
            Come out
          </button>
          <button
            type="button"
            onClick={() => setPuckOn(true)}
            className={`flex-1 pit-btn ${puckOn ? "pit-btn-gold" : ""}`}
          >
            Point on
          </button>
        </div>
        {puckOn && (
          <div className="grid grid-cols-6 gap-1">
            {([4, 5, 6, 8, 9, 10] as const).map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setPoint(n)}
                className={`h-10 rounded-md ${point === n ? "pit-btn-gold" : "pit-btn"}`}
              >
                {n}
              </button>
            ))}
          </div>
        )}
      </div>

      <StrategyPicker
        value={strategyId}
        onChange={setStrategyId}
        tableMin={Number(min) || 10}
        onEditingChange={setEditingStrategy}
      />

      {err && (
        <p className="rounded-lg bg-danger/20 border border-danger px-3 py-2 text-sm">{err}</p>
      )}

      {editingStrategy ? null : (
        <div className="sticky bottom-[4.6rem] z-[15] -mx-1 pt-2">
          <button
            type="button"
            onClick={() => go()}
            className="w-full h-16 rounded-xl pit-btn-gold text-lg shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          >
            Start session
            <span className="block text-xs font-semibold opacity-80">{stratName}</span>
          </button>
        </div>
      )}
    </div>
  );
}
