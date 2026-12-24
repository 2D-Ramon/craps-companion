import assert from "node:assert/strict";
import test from "node:test";
import {
  ALL_HOPS,
  PRACTICE_STORAGE_KEY,
  applyPracticeLeave,
  betsOnTable,
  clearAllHops,
  clonePracticeBets,
  defaultPractice,
  emptyPracticeBets,
  hopKeyFromDice,
  hopWins,
  hopsTotal,
  parsePracticeSave,
  placeHopBet,
  removeHopBet,
  repeatPracticeBets,
  resetPracticeSession,
  settlePractice,
  takeAllPracticeBetsDown,
} from "./practice";
import type { Die, HopKey, PracticeBets, PracticeState } from "./types";

function withHops(hops: Partial<Record<HopKey, number>>, over: Partial<PracticeState> = {}): PracticeState {
  const base = defaultPractice();
  return {
    ...base,
    ...over,
    bets: {
      ...emptyPracticeBets(),
      ...(over.bets || {}),
      hops: { ...emptyPracticeBets().hops, ...hops },
    },
  };
}

test("hop keys are order-independent and cover the listed pairs", () => {
  assert.equal(hopKeyFromDice(3, 4), "3-4");
  assert.equal(hopKeyFromDice(4, 3), "3-4");
  assert.equal(hopKeyFromDice(2, 2), "2-2");
  assert.equal(hopKeyFromDice(1, 1), null);
  assert.equal(hopWins("3-4", 3, 4), true);
  assert.equal(hopWins("3-4", 4, 3), true);
  assert.equal(hopWins("3-4", 2, 5), false);
  assert.equal(ALL_HOPS.length, 17);
});

test("placing, removing, and clearing hops updates bank and Working total", () => {
  let state = defaultPractice();
  const placed = placeHopBet(state, "3-4", 5);
  assert.equal(placed.ok, true);
  state = placed.state;
  assert.equal(state.bets.hops?.["3-4"], 5);
  assert.equal(state.bank, 295);
  assert.equal(hopsTotal(state.bets), 5);
  assert.equal(betsOnTable(state.bets), 5);

  const stacked = placeHopBet(state, "3-4", 10);
  assert.equal(stacked.ok, true);
  state = stacked.state;
  assert.equal(state.bets.hops?.["3-4"], 15);
  assert.equal(betsOnTable(state.bets), 15);

  const hard = placeHopBet(state, "2-2", 5);
  assert.equal(hard.ok, true);
  state = hard.state;
  assert.equal(betsOnTable(state.bets), 20);

  const removed = removeHopBet(state, "3-4", 5);
  assert.equal(removed.ok, true);
  state = removed.state;
  assert.equal(state.bets.hops?.["3-4"], 10);
  assert.equal(state.bank, 285);

  const cleared = clearAllHops(state);
  assert.equal(cleared.ok, true);
  state = cleared.state;
  assert.equal(hopsTotal(state.bets), 0);
  assert.equal(betsOnTable(state.bets), 0);
  assert.equal(state.bank, 300);
});

test("undo snapshot restore and repeat put hops back on the table", () => {
  const start = defaultPractice();
  const placed = placeHopBet(start, "1-6", 5);
  assert.equal(placed.ok, true);
  const undo = {
    bank: start.bank,
    bets: clonePracticeBets(start.bets),
  };
  assert.equal(hopsTotal(placed.state.bets), 5);
  const restored: PracticeState = { ...placed.state, bank: undo.bank, bets: clonePracticeBets(undo.bets) };
  assert.equal(hopsTotal(restored.bets), 0);
  assert.equal(restored.bank, 300);

  const afterRoll: PracticeState = {
    ...placed.state,
    lastRepeat: clonePracticeBets(placed.state.bets),
    bets: emptyPracticeBets(),
    bank: placed.state.bank,
  };
  const repeated = repeatPracticeBets(afterRoll);
  assert.equal(repeated.bets.hops?.["1-6"], 5);
  assert.equal(betsOnTable(repeated.bets), 5);
  assert.equal(repeated.msg, "Repeated last bets.");
});

test("Down / Clear takes hop bets down with the rest of the layout", () => {
  const state = withHops({ "4-6": 10, "5-5": 5 }, { bets: { ...emptyPracticeBets(), pass: 5, hops: { "4-6": 10, "5-5": 5 } } });
  state.bank = 280;
  assert.equal(betsOnTable(state.bets), 20);
  const down = takeAllPracticeBetsDown(state);
  assert.equal(betsOnTable(down.bets), 0);
  assert.equal(hopsTotal(down.bets), 0);
  assert.equal(down.bank, 300);
});

test("easy hops pay 15:1 on either dice order and then come down", () => {
  const start = withHops({ "3-4": 5 });
  start.bank = 295;
  const winA = settlePractice(start, 3, 4, 7);
  assert.equal(winA.bets.hops?.["3-4"], 0);
  assert.equal(winA.lastDelta, 75);
  assert.equal(winA.bank, 295 + 75 + 5);

  const winB = settlePractice(start, 4, 3, 7);
  assert.equal(winB.lastDelta, 75);
  assert.equal(winB.bank, winA.bank);

  const lose = settlePractice(start, 2, 5, 7);
  assert.equal(lose.bets.hops?.["3-4"], 0);
  assert.equal(lose.lastDelta, -5);
  assert.equal(lose.bank, 295);
});

test("hard hops pay 30:1 and losing rolls clear one-roll hops", () => {
  const start = withHops({ "4-4": 5, "1-3": 5 });
  start.bank = 290;
  const hardWin = settlePractice(start, 4, 4, 8);
  assert.equal(hardWin.lastDelta, 150 - 5);
  assert.equal(hardWin.bank, 290 + 150 + 5);
  assert.equal(hopsTotal(hardWin.bets), 0);

  const miss = settlePractice(start, 6, 6, 12);
  assert.equal(miss.lastDelta, -10);
  assert.equal(miss.bank, 290);
  assert.equal(hopsTotal(miss.bets), 0);
});

test("P/L stays accurate when a hop wins beside a losing field bet", () => {
  const start = withHops(
    { "2-6": 5 },
    { bets: { ...emptyPracticeBets(), field: 5, hops: { "2-6": 5 } } },
  );
  start.bank = 290;
  const rolled = settlePractice(start, 6, 2, 8);
  // Field 8 loses $5. Easy hop 2-6 wins 15:1 = $75.
  assert.equal(rolled.lastDelta, 70);
  assert.equal(rolled.bank, 290 + 75 + 5);
  assert.equal(rolled.bets.field, 0);
  assert.equal(hopsTotal(rolled.bets), 0);
});

test("saved Practice sessions without hops still load", () => {
  const legacyBets = emptyPracticeBets() as PracticeBets & { hops?: unknown };
  delete legacyBets.hops;
  const raw = JSON.stringify({
    ...defaultPractice(),
    bank: 240,
    bets: { ...legacyBets, pass: 10 },
  });
  const loaded = parsePracticeSave(raw);
  assert.equal(loaded.bank, 240);
  assert.equal(loaded.bets.pass, 10);
  assert.equal(hopsTotal(loaded.bets), 0);
  assert.equal(loaded.bets.hops?.["3-4"], 0);
  assert.equal(PRACTICE_STORAGE_KEY, "craps.practice.v2");

  const missing = parsePracticeSave(null);
  assert.equal(missing.bank, 300);
  const broken = parsePracticeSave("{nope");
  assert.equal(broken.bank, 300);
});

test("Leave dialog helpers preserve or reset the Practice session", () => {
  const live = withHops({ "3-4": 5 }, { bank: 250, paused: false });
  live.bets.pass = 10;
  const saved = applyPracticeLeave(live, "save-exit");
  assert.equal(saved.goHome, true);
  assert.equal(saved.exitFullscreen, true);
  assert.equal(saved.reset, false);
  assert.equal(saved.state.bank, 250);
  assert.equal(saved.state.bets.pass, 10);
  assert.equal(saved.state.bets.hops?.["3-4"], 5);

  const ended = applyPracticeLeave(live, "end");
  assert.equal(ended.goHome, false);
  assert.equal(ended.reset, true);
  assert.equal(ended.state.bank, live.buyIn);
  assert.equal(ended.state.bets.pass, 0);
  assert.equal(hopsTotal(ended.state.bets), 0);
  assert.equal(ended.state.msg, "New game.");

  const cancelled = applyPracticeLeave(live, "cancel");
  assert.equal(cancelled.goHome, false);
  assert.equal(cancelled.reset, false);
  assert.equal(cancelled.state, live);

  const reset = resetPracticeSession(live);
  assert.equal(reset.buyIn, live.buyIn);
  assert.equal(reset.tableMin, live.tableMin);
  assert.equal(reset.chip, live.chip);
});

test("hop placement refuses a short bank", () => {
  const broke = { ...defaultPractice(), bank: 2, chip: 5 };
  const result = placeHopBet(broke, "1-3", 5);
  assert.equal(result.ok, false);
  assert.match(result.ok ? "" : result.error, /bank/);
});

test("every listed hop pair can be keyed from dice", () => {
  const pairs: [Die, Die, HopKey][] = [
    [1, 3, "1-3"],
    [4, 1, "1-4"],
    [2, 2, "2-2"],
    [5, 5, "5-5"],
    [6, 4, "4-6"],
  ];
  for (const [a, b, key] of pairs) {
    assert.equal(hopKeyFromDice(a, b), key);
  }
});
