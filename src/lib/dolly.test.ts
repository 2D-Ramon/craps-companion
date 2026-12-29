import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { emptyBets, maxOddsAmount, settle } from "./payouts";
import { parsePersist, savePersist, SESSION_STORAGE_KEY } from "./sessionPersist";
import {
  STRATEGIES,
  STRATEGY_BLURB,
  STRATEGY_LABEL,
  seedBets,
  tableStrategyFromQuery,
} from "./strategies";
import type { Roll, Session, TableRules, Total } from "./types";

const table: TableRules = {
  min: 10,
  fieldTwo: 2,
  fieldTwelve: 3,
  odds: "3-4-5x",
  vigUpFront: false,
};

function roll(total: Total): Roll {
  return { a: null, b: null, total, at: 1, shooter: 1 };
}

function play(rolls: Roll[]) {
  return replayTable({
    strategyId: "three-point-dolly",
    table,
    rolls,
  });
}

test("3 Point Dolly sits next to Three Point Molly in Templates", () => {
  const molly = STRATEGIES.indexOf("three-point-molly");
  const dolly = STRATEGIES.indexOf("three-point-dolly");
  assert.equal(dolly, molly + 1);
  assert.equal(STRATEGY_LABEL["three-point-dolly"], "3 Point Dolly");
  assert.equal(
    STRATEGY_BLURB["three-point-dolly"],
    "Don't Pass plus two don't come bets, full lay odds on each. Keep three points working.",
  );
  assert.equal(STRATEGY_LABEL["three-point-molly"], "Three Point Molly");
  assert.equal(
    STRATEGY_BLURB["three-point-molly"],
    "Pass line plus two come bets, full odds on each. Keep three points working.",
  );
  assert.equal(tableStrategyFromQuery("three-point-dolly"), "three-point-dolly");
});

test("Dolly come-out puts up Don't Pass, then Don't Come with lay odds until three points work", () => {
  const comeout = seedBets("three-point-dolly", table, null, false);
  assert.equal(comeout.dont, 10);
  assert.equal(comeout.pass, 0);
  assert.equal(comeout.dc ?? 0, 0);

  const point = play([roll(6)]);
  assert.equal(point.puck.on && point.puck.point, 6);
  assert.equal(point.bets.dont, 10);
  assert.equal(point.bets.dontOdds, maxOddsAmount(10, 6, table, true));
  assert.equal(point.bets.dc, 10);
  assert.equal(point.bets.pass, 0);
  assert.equal(point.bets.come ?? 0, 0);

  const traveled = play([roll(6), roll(8)]);
  assert.equal(traveled.bets.dcOn?.[8], 10);
  assert.equal(traveled.bets.dcOddsOn?.[8], maxOddsAmount(10, 8, table, true));
  assert.equal(traveled.bets.dc, 10);
  assert.equal(traveled.bets.dont, 10);

  const three = play([roll(6), roll(8), roll(9)]);
  assert.equal(three.bets.dont, 10);
  assert.equal(three.bets.dcOn?.[8], 10);
  assert.equal(three.bets.dcOn?.[9], 10);
  assert.equal(three.bets.dc ?? 0, 0);
  assert.equal(three.bets.dcOddsOn?.[8], maxOddsAmount(10, 8, table, true));
  assert.equal(three.bets.dcOddsOn?.[9], maxOddsAmount(10, 9, table, true));
});

test("Don't Come pays, loses, pushes, and takes lay odds the Don't Pass way", () => {
  const bets = emptyBets();
  bets.dc = 10;
  assert.equal(settle(bets, { on: true, point: 6 }, roll(3), table).delta, 10);
  assert.equal(settle(bets, { on: true, point: 6 }, roll(11), table).delta, -10);
  const push = settle(bets, { on: true, point: 6 }, roll(12), table);
  assert.equal(push.delta, 0);
  assert.equal(push.bets.dc, 10);

  const onEight = emptyBets();
  onEight.dcOn = { 8: 10 };
  onEight.dcOddsOn = { 8: 60 };
  const seven = settle(onEight, { on: true, point: 6 }, roll(7), table);
  // Flat $10 plus lay odds $60 at 5:6 pays $50. Total +$60.
  assert.equal(seven.delta, 60);
  const hit = settle(onEight, { on: true, point: 6 }, roll(8), table);
  assert.equal(hit.delta, -70);
});

test("a Dolly session saves, reloads, and rebuilds after an edit", () => {
  const started = play([roll(6), roll(8)]);
  const session: Session = {
    id: "dolly-live",
    casino: "River Spirit",
    startedAt: 1,
    endedAt: null,
    buyIn: 300,
    unit: 10,
    winGoal: null,
    lossLimit: null,
    table,
    strategyId: "three-point-dolly",
    puck: started.puck,
    startPuck: { on: false },
    rolls: started.rolls,
    shooter: started.shooter,
    pnl: started.pnl,
    shooterPnl: started.shooterPnl,
    bankroll: 300 + started.pnl,
    bets: started.bets,
    goalHitAt: null,
    lossHitAt: null,
    notes: "",
  };

  const storage = {
    mem: new Map<string, string>(),
    setItem(key: string, value: string) {
      this.mem.set(key, value);
    },
    getItem(key: string) {
      return this.mem.get(key) ?? null;
    },
  };
  savePersist(storage, {
    sessions: [session],
    activeId: session.id,
    customStrategies: [],
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(loaded.sessions[0]?.strategyId, "three-point-dolly");
  assert.equal(loaded.sessions[0]?.bets.dont, 10);
  assert.equal(loaded.sessions[0]?.bets.dcOn?.[8], 10);
  assert.equal(loaded.sessions[0]?.bets.dcOddsOn?.[8], maxOddsAmount(10, 8, table, true));

  const edited = play([roll(6), roll(9)]);
  assert.equal(edited.bets.dcOn?.[9], 10);
  assert.equal(edited.bets.dcOn?.[8] ?? 0, 0);
  const rebuilt = replayTable({
    strategyId: loaded.sessions[0]!.strategyId,
    table: loaded.sessions[0]!.table,
    rolls: [roll(6), roll(9)],
  });
  assert.equal(rebuilt.bets.dcOn?.[9], 10);
  assert.equal(rebuilt.bets.dc, 10);
});
