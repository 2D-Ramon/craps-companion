import assert from "node:assert/strict";
import test from "node:test";
import { emptyBets } from "./payouts";
import {
  SESSION_STORAGE_KEY,
  applyDeleteChoice,
  canDeleteSession,
  deleteSession,
  savePersist,
  sessionDeleteLabel,
  type Persist,
} from "./sessionPersist";
import {
  computeStats,
  historyTotals,
  sessionForStats,
  statsFromSessions,
} from "./stats";
import type { CustomStrategy, Roll, Session, Total } from "./types";

function roll(total: Total, shooter = 1): Roll {
  return { a: null, b: null, total, at: 1, shooter };
}

function session(over: Partial<Session> & Pick<Session, "id">): Session {
  return {
    casino: "River Spirit",
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_003_600_000,
    buyIn: 300,
    unit: 15,
    winGoal: null,
    lossLimit: null,
    table: { min: 15, fieldTwo: 2, fieldTwelve: 3, odds: "3-4-5x", vigUpFront: false },
    strategyId: "place-68",
    puck: { on: false },
    rolls: [],
    shooter: 1,
    pnl: 0,
    shooterPnl: 0,
    bankroll: 300,
    bets: emptyBets(),
    goalHitAt: null,
    lossHitAt: null,
    notes: "",
    ...over,
  };
}

const custom: CustomStrategy = {
  id: "custom-press",
  name: "Press the 6",
  createdAt: 1,
  instructions: [],
  comeout: [],
  point: [],
  rules: [],
};

function sample(): Persist {
  const place = session({
    id: "place",
    strategyId: "place-68",
    pnl: 40,
    rolls: [roll(6), roll(6), roll(7), roll(8)],
  });
  const dont = session({
    id: "dont",
    casino: "Downstream",
    strategyId: "dont-pass",
    pnl: -15,
    rolls: [roll(7), roll(2)],
  });
  return {
    sessions: [place, dont],
    activeId: null,
    customStrategies: [custom],
  };
}

function memoryStorage() {
  const mem = new Map<string, string>();
  return {
    mem,
    setItem(key: string, value: string) {
      mem.set(key, value);
    },
    getItem(key: string) {
      return mem.get(key) ?? null;
    },
  };
}

test("store deleteSession removes the session from persistent storage", () => {
  const data = sample();
  const next = deleteSession(data, "place");
  assert.notEqual(next, data);
  assert.deepEqual(
    data.sessions.map((s) => s.id),
    ["place", "dont"],
  );
  assert.deepEqual(
    next.sessions.map((s) => s.id),
    ["dont"],
  );
  assert.equal(next.activeId, null);
  assert.equal(next.customStrategies, data.customStrategies);

  const storage = memoryStorage();
  savePersist(storage, next);
  const saved = JSON.parse(storage.getItem(SESSION_STORAGE_KEY) ?? "{}") as Persist;
  assert.equal(
    saved.sessions.some((s) => s.id === "place"),
    false,
  );
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].id, "dont");
  assert.equal(saved.customStrategies[0].id, "custom-press");

  const missing = deleteSession(next, "nope");
  assert.equal(missing, next);
});

test("totals and stats recompute after a delete", () => {
  const data = sample();
  const beforeTotals = historyTotals(data.sessions);
  const beforeStats = statsFromSessions(data.sessions);
  const beforeShown = sessionForStats(null, data.sessions);
  assert.ok(beforeShown);
  const beforeBoard = computeStats(beforeShown.rolls);

  assert.equal(beforeTotals.sessions, 2);
  assert.equal(beforeTotals.rolls, 6);
  assert.equal(beforeTotals.pnl, 25);
  assert.equal(beforeTotals.byStrategy.length, 2);
  assert.equal(beforeStats.n, 6);
  assert.equal(beforeStats.totals[7].count, 2);
  assert.equal(beforeStats.totals[6].count, 2);
  assert.equal(beforeBoard.n, 4);

  const next = deleteSession(data, "place");
  const afterTotals = historyTotals(next.sessions);
  const afterStats = statsFromSessions(next.sessions);
  const afterShown = sessionForStats(null, next.sessions);
  assert.ok(afterShown);
  const afterBoard = computeStats(afterShown.rolls);

  assert.equal(afterTotals.sessions, 1);
  assert.equal(afterTotals.rolls, 2);
  assert.equal(afterTotals.pnl, -15);
  assert.deepEqual(
    afterTotals.byStrategy.map((row) => row.strategyId),
    ["dont-pass"],
  );
  assert.equal(afterTotals.byStrategy[0].pnl, -15);
  assert.equal(afterTotals.byStrategy[0].sessions, 1);
  assert.equal(afterStats.n, 2);
  assert.equal(afterStats.totals[7].count, 1);
  assert.equal(afterStats.totals[6].count, 0);
  assert.equal(afterStats.totals[2].count, 1);
  assert.equal(afterShown.id, "dont");
  assert.equal(afterBoard.n, 2);
  assert.equal(afterBoard.n, beforeBoard.n - 2);
});

test("cancel leaves sessions and totals unchanged", () => {
  const data = sample();
  const next = applyDeleteChoice(data, "place", "cancel");
  assert.equal(next, data);
  assert.equal(JSON.stringify(next), JSON.stringify(data));
  assert.deepEqual(historyTotals(next.sessions), historyTotals(data.sessions));
  assert.equal(statsFromSessions(next.sessions).n, statsFromSessions(data.sessions).n);

  const confirmed = applyDeleteChoice(data, "dont", "delete");
  assert.deepEqual(
    confirmed.sessions.map((s) => s.id),
    ["place"],
  );
  assert.equal(historyTotals(confirmed.sessions).pnl, 40);
});

test("deleting the last session clears history", () => {
  const only = session({
    id: "only",
    strategyId: "iron-cross",
    pnl: 12,
    rolls: [roll(4), roll(7)],
  });
  const data: Persist = { sessions: [only], activeId: null, customStrategies: [custom] };
  assert.equal(sessionForStats(null, data.sessions)?.id, "only");

  const next = deleteSession(data, "only");
  assert.deepEqual(next.sessions, []);
  assert.equal(next.activeId, null);
  assert.equal(next.customStrategies, data.customStrategies);
  assert.equal(sessionForStats(null, next.sessions), null);

  const totals = historyTotals(next.sessions);
  assert.equal(totals.sessions, 0);
  assert.equal(totals.rolls, 0);
  assert.equal(totals.pnl, 0);
  assert.deepEqual(totals.byStrategy, []);

  const stats = statsFromSessions(next.sessions);
  assert.equal(stats.n, 0);
  assert.equal(stats.totals[7].count, 0);
  assert.equal(stats.sevenOuts, 0);

  const storage = memoryStorage();
  savePersist(storage, next);
  const saved = JSON.parse(storage.getItem(SESSION_STORAGE_KEY) ?? "{}") as Persist;
  assert.deepEqual(saved.sessions, []);
});

test("deleting the active session clears it without dropping the others", () => {
  const live = session({ id: "live", endedAt: null, pnl: 5, rolls: [roll(11)] });
  const done = session({ id: "done", pnl: 8, rolls: [roll(6)] });
  const data: Persist = { sessions: [live, done], activeId: "live", customStrategies: [] };
  assert.equal(canDeleteSession("live", { id: "live" }), false);
  assert.equal(canDeleteSession("done", { id: "live" }), true);

  const next = deleteSession(data, "live");
  assert.equal(next.activeId, null);
  assert.deepEqual(
    next.sessions.map((s) => s.id),
    ["done"],
  );
  assert.equal(sessionForStats(null, next.sessions)?.id, "done");
  assert.equal(historyTotals(next.sessions).pnl, 8);
});

test("corrupt or old saved data does not crash delete, totals, or the label", () => {
  const junk = {
    sessions: [
      null,
      { id: "keep", pnl: 5, strategyId: "track", rolls: [roll(7)] },
      { id: "bad", rolls: "nope", pnl: "x" },
      { nope: true },
    ],
    activeId: "ghost",
    customStrategies: [],
  } as unknown as Persist;

  assert.doesNotThrow(() => deleteSession(junk, "keep"));
  const next = deleteSession(junk, "keep");
  assert.equal(next.activeId, "ghost");
  assert.equal(
    next.sessions.some((s) => s && (s as Session).id === "keep"),
    false,
  );
  assert.doesNotThrow(() => historyTotals(next.sessions));
  assert.doesNotThrow(() => statsFromSessions(next.sessions));
  assert.equal(historyTotals(next.sessions).pnl, 0);
  assert.equal(statsFromSessions(next.sessions).n, 0);

  assert.doesNotThrow(() => deleteSession(null as unknown as Persist, "x"));
  assert.equal(deleteSession({ sessions: "nope" } as unknown as Persist, "x").sessions, "nope");
  assert.doesNotThrow(() => historyTotals(null));
  assert.doesNotThrow(() => statsFromSessions([{ rolls: [{ total: 99 }, null, { total: "7" }] }]));
  assert.equal(statsFromSessions([{ rolls: [{ total: 99 }, { total: 7, a: null, b: null, at: 1, shooter: 1 }] }]).n, 1);

  const label = sessionDeleteLabel(
    { startedAt: Number.NaN, pnl: Number.NaN, strategyId: "place-68" },
    [],
  );
  assert.match(label, /Unknown date/);
  assert.match(label, /Place 6 & 8/);
  assert.match(label, /—/);
  assert.equal(canDeleteSession("", null), false);
  assert.equal(canDeleteSession("done", null), true);
});
