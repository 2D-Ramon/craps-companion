import assert from "node:assert/strict";
import test from "node:test";
import { correctSessionPuck, lastRollNet, netFromMarks, rebuildSession, replayTable } from "./lastRoll";
import { emptyBets, settle, upFrontVigCharge, workingAmount } from "./payouts";
import { parsePersist, savePersist, SESSION_STORAGE_KEY } from "./sessionPersist";
import { betsAfterRoll, lookupCustom, seedBets } from "./strategies";
import type { CustomStrategy, Puck, Roll, Session, TableRules, Total } from "./types";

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

/** Place 6 and 8 at $12. Point is set by the first roll; place bets are off on the come-out. */
const point = roll(4);

function pressPlan(): CustomStrategy {
  return {
    id: "custom-press",
    name: "Press the 6",
    createdAt: 1,
    instructions: [],
    comeout: [
      {
        id: "pass",
        kind: "pass",
        phase: "comeout",
        workingComeout: false,
        odds: true,
        units: 1,
      },
    ],
    point: [
      {
        id: "p6",
        kind: "place",
        number: 6,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
      },
    ],
    rules: [
      {
        id: "r1",
        when: { kind: "hit", number: 6 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  };
}

test("a place 6 win is +$14, and a press after that win is not part of the net", () => {
  const placed = emptyBets();
  placed.place = { 6: 12 };
  const hit = settle(placed, { on: true, point: 5 }, roll(6), table);
  assert.equal(hit.delta, 14);
  assert.equal(netFromMarks(hit.marks), 14);
  assert.equal(hit.bets.place[6], 12);

  assert.equal(lastRollNet("place-68", table, [point, roll(6)]), 14);

  const custom = pressPlan();
  assert.equal(lastRollNet(custom.id, table, [roll(5), roll(6)], [custom]), 14);
});

test("a seven-out is the sum of the bets lost on that roll", () => {
  const up = emptyBets();
  up.place = { 6: 12, 8: 12 };
  const out = settle(up, { on: true, point: 4 }, roll(7), table);
  assert.equal(out.delta, -24);
  assert.equal(netFromMarks(out.marks), -24);
  assert.equal(out.bets.place[6] ?? 0, 0);
  assert.equal(out.bets.place[8] ?? 0, 0);

  // The seven loses the $24. Chips are not put back on the come-out, and that is not a win.
  assert.equal(lastRollNet("place-68", table, [point, roll(7)]), -24);
});

test("a roll that settles nothing is $0, and no rolls yet is a dash", () => {
  assert.equal(lastRollNet("place-68", table, []), null);
  assert.equal(lastRollNet("place-68", table, [point]), 0);

  const quiet = emptyBets();
  quiet.place = { 6: 12, 8: 12 };
  const eleven = settle(quiet, { on: true, point: 4 }, roll(11), table);
  assert.equal(eleven.delta, 0);
  assert.equal(netFromMarks(eleven.marks), 0);
  assert.equal(lastRollNet("place-68", table, [point, roll(11)]), 0);
});

test("undo and edit-last-roll restore the prior last-roll net", () => {
  const before = [point, roll(11)];
  assert.equal(lastRollNet("place-68", table, before), 0);

  const won = [...before, roll(6)];
  assert.equal(lastRollNet("place-68", table, won), 14);
  assert.equal(lastRollNet("place-68", table, won.slice(0, -1)), 0);

  const seven = [...before, roll(7)];
  assert.equal(lastRollNet("place-68", table, seven), -24);
  assert.equal(lastRollNet("place-68", table, [...before, roll(6)]), 14);
});

test("odds and a come bet that only travels are not a win or a loss", () => {
  assert.equal(lastRollNet("three-point-molly", table, [roll(6)]), 0);
  assert.equal(lastRollNet("three-point-molly", table, [roll(6), roll(8)]), 0);

  const traveling = emptyBets();
  traveling.come = 10;
  const moved = settle(traveling, { on: true, point: 6 }, roll(8), table);
  assert.equal(moved.delta, 0);
  assert.equal(netFromMarks(moved.marks), 0);
  assert.equal(moved.marks.some((m) => m.effect === "moved"), true);
  assert.equal(moved.marks.some((m) => m.effect === "lost"), false);

  // Come 9 flat $10 plus 4x odds $40 pays 3:2 ($60). Net +$70. The travel was not a loss.
  assert.equal(lastRollNet("three-point-molly", table, [roll(6), roll(8), roll(9), roll(9)]), 70);
});

const pointOn = (point: 4 | 5 | 6 | 8 | 9 | 10): Puck => ({ on: true, point });

/** Pass with odds, point bets, and a press on the 6. Point bets stay off on the come-out. */
function pressMix(): CustomStrategy {
  const bet = (
    id: string,
    kind: CustomStrategy["comeout"][number]["kind"],
    phase: "comeout" | "point",
    number?: 4 | 5 | 6 | 8 | 9 | 10,
    odds = false,
  ): CustomStrategy["comeout"][number] => ({
    id,
    kind,
    phase,
    workingComeout: false,
    odds,
    units: 1,
    number,
  });
  return {
    id: "custom-qa",
    name: "Press mix",
    createdAt: 1,
    instructions: [],
    comeout: [bet("pass", "pass", "comeout", undefined, true)],
    point: [
      bet("p6", "place", "point", 6),
      bet("p8", "place", "point", 8),
      bet("b5", "buy", "point", 5),
      bet("l10", "lay", "point", 10),
      bet("field", "field", "point"),
    ],
    rules: [
      {
        id: "r1",
        when: { kind: "hit", number: 6 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  };
}

test("place 6 and 8 opened on a point pays the 6", () => {
  const start = pointOn(4);
  const bets = seedBets("place-68", table, null, true);
  const hit = settle(bets, start, roll(6), table);
  assert.equal(hit.delta, 14);
  assert.equal(lastRollNet("place-68", table, [roll(6)], [], { startPuck: start }), hit.delta);
  assert.equal(lastRollNet("place-68", table, [roll(6)]), 0);
});

test("don't pass opened on a point wins the seven-out", () => {
  const start = pointOn(5);
  const bets = seedBets("dont-pass", table, null, false);
  assert.equal(bets.dont, 10);
  assert.equal(bets.dontOdds, 0);
  const out = settle(bets, start, roll(7), table);
  assert.equal(out.delta, 10);
  assert.equal(lastRollNet("dont-pass", table, [roll(7)], [], { startPuck: start }), out.delta);
  assert.equal(lastRollNet("dont-pass", table, [roll(7)]), -10);
});

test("a press plan opened on a point loses the pass and the place bets", () => {
  const custom = pressMix();
  const start = pointOn(5);
  const comeout = seedBets(custom.id, table, custom, false);
  assert.equal(comeout.pass, 10);
  assert.equal(comeout.place[6] ?? 0, 0);
  assert.equal(comeout.field, 0);
  const opened = seedBets(custom.id, table, custom, true);
  assert.equal(opened.pass, 10);
  assert.ok((opened.place[6] ?? 0) > 0);
  assert.ok(opened.field > 0);
  const out = settle(opened, start, roll(7), table);
  assert.equal(out.marks.some((m) => m.spot === "pass" && m.effect === "lost"), true);
  assert.equal(out.marks.some((m) => m.spot === "place:6" && m.effect === "lost"), true);
  assert.equal(
    lastRollNet(custom.id, table, [roll(7)], [custom], { startPuck: start }),
    out.delta,
  );
  assert.equal(lastRollNet(custom.id, table, [roll(7)], [custom]), 10);
});

test("undo and edit keep a session that started with the point on", () => {
  const start = pointOn(4);
  const origin = { startPuck: start };
  const sixThenNine = [roll(6), roll(9)];
  const played = replayTable({ strategyId: "place-68", table, rolls: sixThenNine, ...origin });
  assert.equal(played.lastNet, 0);
  assert.deepEqual(played.puck, start);

  const undone = replayTable({
    strategyId: "place-68",
    table,
    rolls: sixThenNine.slice(0, -1),
    ...origin,
  });
  assert.equal(undone.lastNet, 14);
  assert.deepEqual(undone.puck, start);
  const asComeout = replayTable({ strategyId: "place-68", table, rolls: [roll(6)] });
  assert.equal(asComeout.puck.on && asComeout.puck.point, 6);

  const edited = replayTable({
    strategyId: "place-68",
    table,
    rolls: [roll(11), roll(7)],
    ...origin,
  });
  assert.equal(edited.lastNet, -24);
  assert.deepEqual(edited.puck, { on: false });
  const prior = replayTable({ strategyId: "place-68", table, rolls: [roll(11)], ...origin });
  assert.equal(prior.lastNet, 0);
  assert.deepEqual(prior.puck, start);
});

test("a manual puck correction is part of the replay", () => {
  const off = lastRollNet("place-68", table, [roll(4), roll(6)], [], {
    puckMarks: [{ atRoll: 1, puck: { on: false } }],
  });
  assert.equal(off, 0);
  assert.equal(lastRollNet("place-68", table, [roll(4), roll(6)]), 14);

  const afterUndo = replayTable({
    strategyId: "place-68",
    table,
    rolls: [roll(4)],
    puckMarks: [{ atRoll: 1, puck: { on: false } }],
  });
  assert.equal(afterUndo.lastNet, 0);
  assert.deepEqual(afterUndo.puck, { on: false });
});

function buyLayUpFront(): CustomStrategy {
  return {
    id: "custom-buy-lay-vig",
    name: "Buy 4 lay 10",
    createdAt: 1,
    instructions: [],
    comeout: [],
    point: [
      {
        id: "buy4",
        kind: "buy",
        number: 4,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
        dollars: 20,
      },
      {
        id: "lay10",
        kind: "lay",
        number: 10,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
        dollars: 20,
      },
    ],
    rules: [],
  };
}

/** Same incremental settle path the live table uses for a tapped total. */
function liveRoll(session: Session, total: Total, customs: CustomStrategy[]): Session {
  const full: Roll = { a: null, b: null, total, at: 1, shooter: session.shooter };
  const custom = lookupCustom(session.strategyId, customs);
  const settled = settle(session.bets, session.puck, full, session.table, !custom);
  const { delta, call } = settled;
  let shooter = session.shooter;
  let shooterPnl = session.shooterPnl + delta;
  const cash = custom
    ? Math.max(0, session.buyIn + session.pnl + delta - workingAmount(settled.bets))
    : undefined;
  const stepped = betsAfterRoll(
    session.strategyId,
    settled.bets,
    session.table,
    session.puck,
    call,
    full,
    session.hitCounts ?? {},
    custom,
    cash,
    session.bets,
  );
  const bets = stepped.bets;
  const placedVig = upFrontVigCharge(settled.bets, bets, session.table);
  let hitCounts = stepped.hits;
  shooterPnl -= placedVig;
  let lastShooter = session.lastShooter;
  let lastShooterPnl = session.lastShooterPnl;
  if (call.sevenOut) {
    lastShooter = session.shooter;
    lastShooterPnl = shooterPnl;
    shooter += 1;
    shooterPnl = 0;
    hitCounts = {};
  }
  const pnl = session.pnl + delta - placedVig;
  return {
    ...session,
    rolls: [...session.rolls, full],
    puck: call.puck,
    bets,
    pnl,
    shooterPnl,
    bankroll: session.buyIn + pnl,
    shooter,
    hitCounts,
    lastShooter,
    lastShooterPnl,
  };
}

test("repeated set-the-puck corrections at one roll keep live, undo, reload, and History P/L aligned", () => {
  const custom = buyLayUpFront();
  const tableUpFront: TableRules = {
    min: 10,
    fieldTwo: 2,
    fieldTwelve: 3,
    odds: "3-4-5x",
    vigUpFront: true,
    buyVigUpFront: true,
    layVigUpFront: true,
  };
  const startPuck = { on: false } as const;
  let live: Session = {
    id: "vig-puck",
    casino: "Test",
    startedAt: 1,
    endedAt: null,
    buyIn: 300,
    unit: 10,
    winGoal: null,
    lossLimit: null,
    table: tableUpFront,
    strategyId: custom.id,
    puck: startPuck,
    startPuck,
    rolls: [],
    shooter: 1,
    pnl: 0,
    shooterPnl: 0,
    bankroll: 300,
    bets: seedBets(custom.id, tableUpFront, custom, false),
    goalHitAt: null,
    lossHitAt: null,
    notes: "",
  };

  live = liveRoll(live, 5, [custom]);
  live = correctSessionPuck(live, false, undefined, [custom]);
  live = correctSessionPuck(live, true, 8, [custom]);
  live = liveRoll(live, 6, [custom]);

  const livePnl = live.pnl;
  const undone = rebuildSession(live, live.rolls.slice(0, -1), [custom]);
  const storage = {
    raw: null as string | null,
    setItem(_key: string, value: string) {
      this.raw = value;
    },
    getItem(key: string) {
      return key === SESSION_STORAGE_KEY ? this.raw : null;
    },
  };
  savePersist(storage, { sessions: [undone], activeId: undone.id, customStrategies: [custom] });
  const reloaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY)).sessions[0];
  const historyStoredPnl = reloaded?.pnl;
  const canonical = rebuildSession(undone, undone.rolls, [custom]);

  assert.equal(live.puckMarks?.filter((m) => m.atRoll === 1).length, 1);
  assert.deepEqual(live.puckMarks?.find((m) => m.atRoll === 1)?.puck, { on: true, point: 8 });
  // Buy $20 + lay $20 up front is $2 once. A second correction must not charge again.
  assert.equal(canonical.pnl, -2);
  assert.equal(livePnl, undone.pnl);
  assert.equal(undone.pnl, reloaded?.pnl);
  assert.equal(reloaded?.pnl, historyStoredPnl);
  assert.equal(historyStoredPnl, canonical.pnl);
  assert.equal(livePnl, -2);
});
