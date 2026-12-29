import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import {
  buyPays,
  buyVig,
  buyVigIsUpFront,
  emptyBets,
  fieldPays,
  layPays,
  layVig,
  layVigIsUpFront,
  liveTableFieldPays,
  settle,
  tableRulesWithVigs,
  upFrontVigCharge,
} from "./payouts";
import { simulateOnRolls } from "./strategies";
import type { CustomStrategy, Roll, TableRules, Total } from "./types";

const base = {
  min: 10,
  fieldTwo: 2 as const,
  fieldTwelve: 3 as const,
  odds: "3-4-5x" as const,
};

function table(over: Partial<TableRules> = {}): TableRules {
  return { ...base, vigUpFront: false, ...over };
}

function roll(total: Total): Roll {
  return { a: null, b: null, total, at: 1, shooter: 1 };
}

function buyLayPlan(): CustomStrategy {
  return {
    id: "custom-buy-lay",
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

test("buy vig on win subtracts 5% of the wager; up front pays true odds", () => {
  assert.equal(buyVig(20), 1);
  assert.equal(buyPays(4, 20, false), 39);
  assert.equal(buyPays(4, 20, true), 40);
  assert.equal(buyPays(6, 20, false), 23);
  assert.equal(buyPays(6, 20, true), 24);
});

test("lay vig on win subtracts 5% of the win; up front pays true odds", () => {
  assert.equal(layVig(10, 20), 1);
  assert.equal(layPays(10, 20, false), 9);
  assert.equal(layPays(10, 20, true), 10);
  assert.equal(layPays(6, 24, false), 19);
  assert.equal(layPays(6, 24, true), 20);
});

test("legacy vigUpFront fills both Buy and Lay when the new flags are missing", () => {
  const onWin = table({ vigUpFront: false });
  const upFront = table({ vigUpFront: true });
  assert.equal(buyVigIsUpFront(onWin), false);
  assert.equal(layVigIsUpFront(onWin), false);
  assert.equal(buyVigIsUpFront(upFront), true);
  assert.equal(layVigIsUpFront(upFront), true);

  const mixed = table({ vigUpFront: true, buyVigUpFront: false, layVigUpFront: true });
  assert.equal(buyVigIsUpFront(mixed), false);
  assert.equal(layVigIsUpFront(mixed), true);
});

test("tableRulesWithVigs writes independent flags and keeps vigUpFront populated", () => {
  const bothWin = tableRulesWithVigs(base, false, false);
  assert.equal(bothWin.buyVigUpFront, false);
  assert.equal(bothWin.layVigUpFront, false);
  assert.equal(bothWin.vigUpFront, false);

  const bothFront = tableRulesWithVigs(base, true, true);
  assert.equal(bothFront.vigUpFront, true);

  const mixed = tableRulesWithVigs(base, true, false);
  assert.equal(mixed.buyVigUpFront, true);
  assert.equal(mixed.layVigUpFront, false);
  assert.equal(mixed.vigUpFront, false);
});

test("settle uses Buy and Lay vig independently, including mixed tables", () => {
  const bets = emptyBets();
  bets.buy = { 4: 20 };
  bets.lay = { 10: 20 };

  const buyWinOn = settle(bets, { on: true, point: 6 }, roll(4), table({ buyVigUpFront: false, layVigUpFront: true }));
  assert.equal(buyWinOn.marks.find((m) => m.spot === "buy:4")?.win, 39);

  const buyWinFront = settle(bets, { on: true, point: 6 }, roll(4), table({ buyVigUpFront: true, layVigUpFront: false }));
  assert.equal(buyWinFront.marks.find((m) => m.spot === "buy:4")?.win, 40);

  const layWinOn = settle(bets, { on: true, point: 6 }, roll(7), table({ buyVigUpFront: true, layVigUpFront: false }));
  assert.equal(layWinOn.marks.find((m) => m.spot === "lay:10")?.win, 9);

  const layWinFront = settle(bets, { on: true, point: 6 }, roll(7), table({ buyVigUpFront: false, layVigUpFront: true }));
  assert.equal(layWinFront.marks.find((m) => m.spot === "lay:10")?.win, 10);
});

test("legacy settle still follows vigUpFront when the new flags are absent", () => {
  const bets = emptyBets();
  bets.buy = { 4: 20 };
  bets.lay = { 10: 20 };
  const legacyWin = settle(bets, { on: true, point: 6 }, roll(4), table({ vigUpFront: false }));
  assert.equal(legacyWin.marks.find((m) => m.spot === "buy:4")?.win, 39);
  const legacyFront = settle(bets, { on: true, point: 6 }, roll(4), table({ vigUpFront: true }));
  assert.equal(legacyFront.marks.find((m) => m.spot === "buy:4")?.win, 40);
  const layLegacy = settle(bets, { on: true, point: 6 }, roll(7), table({ vigUpFront: true }));
  assert.equal(layLegacy.marks.find((m) => m.spot === "lay:10")?.win, 10);
});

test("up-front vig is charged when a buy or lay goes up, and mixed tables charge only that side", () => {
  const empty = emptyBets();
  const up = emptyBets();
  up.buy = { 4: 20 };
  up.lay = { 10: 20 };

  assert.equal(upFrontVigCharge(empty, up, table({ buyVigUpFront: false, layVigUpFront: false })), 0);
  assert.equal(upFrontVigCharge(empty, up, table({ buyVigUpFront: true, layVigUpFront: false })), 1);
  assert.equal(upFrontVigCharge(empty, up, table({ buyVigUpFront: false, layVigUpFront: true })), 1);
  assert.equal(upFrontVigCharge(empty, up, table({ buyVigUpFront: true, layVigUpFront: true })), 2);
  assert.equal(upFrontVigCharge(empty, up, table({ vigUpFront: true })), 2);
  assert.equal(upFrontVigCharge(up, empty, table({ vigUpFront: true })), 0);
});

test("replay and History honor mixed Buy/Lay vigs and legacy vigUpFront", () => {
  const custom = buyLayPlan();
  const rolls = [roll(6), roll(4)];

  const buyWinLayFront = table({ buyVigUpFront: false, layVigUpFront: true, vigUpFront: false });
  const mixedA = replayTable({
    strategyId: custom.id,
    table: buyWinLayFront,
    rolls,
    customs: [custom],
  });
  // Point 6: lay 10 goes up, $1 lay vig. Buy 4 hits and pays $39 on win.
  assert.equal(mixedA.pnl, 38);
  assert.equal(simulateOnRolls(custom.id, buyWinLayFront, rolls, custom).pnl, 38);

  const buyFrontLayWin = table({ buyVigUpFront: true, layVigUpFront: false, vigUpFront: false });
  const mixedB = replayTable({
    strategyId: custom.id,
    table: buyFrontLayWin,
    rolls,
    customs: [custom],
  });
  // Point 6: buy 4 goes up, $1 buy vig. Buy 4 hits and pays $40 true odds.
  assert.equal(mixedB.pnl, 39);
  assert.equal(simulateOnRolls(custom.id, buyFrontLayWin, rolls, custom).pnl, 39);

  const legacyFront = table({ vigUpFront: true });
  const oldSave = replayTable({
    strategyId: custom.id,
    table: legacyFront,
    rolls,
    customs: [custom],
  });
  // Both vigs up front: $1 buy + $1 lay, then buy pays $40.
  assert.equal(oldSave.pnl, 38);
  assert.equal(simulateOnRolls(custom.id, legacyFront, rolls, custom).pnl, 38);

  const legacyWin = table({ vigUpFront: false });
  const oldWin = replayTable({
    strategyId: custom.id,
    table: legacyWin,
    rolls,
    customs: [custom],
  });
  assert.equal(oldWin.pnl, 39);
  assert.equal(simulateOnRolls(custom.id, legacyWin, rolls, custom).pnl, 39);
});

test("unchecked Field pays keep 2x on 2 and 3x on 12", () => {
  const unchecked = table(liveTableFieldPays(false));
  assert.equal(unchecked.fieldTwo, 2);
  assert.equal(unchecked.fieldTwelve, 3);
  assert.equal(fieldPays(2, 10, unchecked), 20);
  assert.equal(fieldPays(12, 10, unchecked), 30);
  assert.equal(fieldPays(3, 10, unchecked), 10);

  const bets = emptyBets();
  bets.field = 10;
  assert.equal(settle(bets, { on: false }, roll(2), unchecked).delta, 20);
  assert.equal(settle(bets, { on: false }, roll(12), unchecked).delta, 30);
});

test("checked Field pays 2x on 2 and 2x on 12", () => {
  const checked = table(liveTableFieldPays(true));
  assert.equal(checked.fieldTwo, 2);
  assert.equal(checked.fieldTwelve, 2);
  assert.equal(fieldPays(2, 10, checked), 20);
  assert.equal(fieldPays(12, 10, checked), 20);
  assert.equal(fieldPays(11, 10, checked), 10);

  const bets = emptyBets();
  bets.field = 10;
  assert.equal(settle(bets, { on: false }, roll(2), checked).delta, 20);
  assert.equal(settle(bets, { on: false }, roll(12), checked).delta, 20);
});

test("saved high-field 3x/4x and standard 2x/3x still pay from stored multipliers", () => {
  const high = table({ fieldTwo: 3, fieldTwelve: 4 });
  const standard = table({ fieldTwo: 2, fieldTwelve: 3 });
  assert.equal(fieldPays(2, 10, high), 30);
  assert.equal(fieldPays(12, 10, high), 40);
  assert.equal(fieldPays(2, 10, standard), 20);
  assert.equal(fieldPays(12, 10, standard), 30);
});
