import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { flattenPointGroups, groupPointBets } from "./pointGroups";
import { draftFromCustom } from "./parseStrategy";
import { writeCustom } from "./sessionPersist";
import { migrateCustom, pointBetsInDisplayOrder } from "./strategyEngine";
import type { CustomStrategy, Die, Roll, StartBet, TableRules, Total } from "./types";

const table: TableRules = {
  min: 10,
  fieldTwo: 2,
  fieldTwelve: 3,
  odds: "3-4-5x",
  vigUpFront: false,
};

function roll(total: Total, a: Die | null = null, b: Die | null = null): Roll {
  return { a, b, total, at: 1, shooter: 1 };
}

function bet(partial: Omit<StartBet, "id" | "workingComeout" | "odds" | "units"> & Partial<StartBet>): StartBet {
  return {
    id: partial.kind + String(partial.number ?? "") + (partial.onPoints ?? []).join(""),
    workingComeout: false,
    odds: false,
    units: 1,
    ...partial,
  };
}

function plan(partial: Partial<CustomStrategy> & Pick<CustomStrategy, "id" | "name">): CustomStrategy {
  return {
    createdAt: 1,
    instructions: [],
    comeout: [],
    point: [],
    rules: [],
    ...partial,
  };
}

function play(custom: CustomStrategy, rolls: Roll[], buyIn?: number) {
  return replayTable({
    strategyId: custom.id,
    table,
    rolls,
    customs: [custom],
    buyIn,
  });
}

test("Press before Put up Place 8 leaves Place 8 at the put-up amount", () => {
  const custom = plan({
    id: "custom-press-then-put",
    name: "Press then put",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-first",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 8 },
        note: "",
      },
      {
        id: "put-second",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "putUp", target: "place", number: 8, dollars: 12 },
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(5), roll(6)]);
  assert.equal(played.bets.place[6], 12);
  assert.equal(played.bets.place[8], 12);
});

test("Put up Place 8 before Press raises the new Place 8", () => {
  const custom = plan({
    id: "custom-put-then-press",
    name: "Put then press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "put-first",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "putUp", target: "place", number: 8, dollars: 12 },
        note: "",
      },
      {
        id: "press-second",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 8 },
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(5), roll(6)]);
  assert.equal(played.bets.place[8], 24);
});

test("two rules on the same roll run in listed order", () => {
  const pressThenPut = plan({
    id: "custom-order-press-put",
    name: "Press then put",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 5, dollars: 10 })],
    rules: [
      {
        id: "press",
        step: 3,
        when: { kind: "hit", numbers: [5] },
        action: { kind: "press", target: "place", number: 5, pressAmount: 5 },
        note: "",
      },
      {
        id: "up",
        step: 3,
        when: { kind: "hit", numbers: [5] },
        action: { kind: "putUp", target: "place", number: 5, dollars: 30 },
        note: "",
      },
    ],
  });
  assert.equal(play(pressThenPut, [roll(4), roll(5)]).bets.place[5], 30);

  const putThenPress = plan({
    ...pressThenPut,
    id: "custom-order-put-press",
    rules: [...pressThenPut.rules].reverse(),
  });
  assert.equal(play(putThenPress, [roll(4), roll(5)]).bets.place[5], 35);
});

test("saved rule and point-bet order survive save, reload, edit, and hydrate", () => {
  const point = [
    bet({ kind: "place", phase: "point", number: 8, dollars: 12, onPoints: [4] }),
    bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
    bet({ kind: "place", phase: "point", number: 5, dollars: 10, onPoints: [4] }),
  ];
  const rules = [
    {
      id: "second-on-screen-first-in-array-check",
      when: { kind: "hit" as const, numbers: [6] },
      action: { kind: "press" as const, target: "place" as const, number: 6, pressAmount: 5 },
      note: "",
    },
    {
      id: "put-8",
      when: { kind: "hit" as const, numbers: [6] },
      action: { kind: "putUp" as const, target: "place" as const, number: 8, dollars: 12 },
      note: "",
    },
  ];
  const saved = writeCustom(
    [],
    {
      name: "Order save",
      instructions: ["order"],
      comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
      point,
      rules,
    },
    undefined,
    44,
    "custom-order-save",
  );
  assert.deepEqual(
    saved.saved.rules.map((rule) => rule.id),
    ["second-on-screen-first-in-array-check", "put-8"],
  );
  assert.deepEqual(
    migrateCustom(saved.saved).rules.map((rule) => rule.id),
    ["second-on-screen-first-in-array-check", "put-8"],
  );
  assert.deepEqual(
    draftFromCustom(saved.saved).rules.map((rule) => rule.id),
    ["second-on-screen-first-in-array-check", "put-8"],
  );

  const display = pointBetsInDisplayOrder(saved.saved.point);
  assert.deepEqual(
    display.map((item) => [item.number, item.onPoints ?? null]),
    [
      [6, null],
      [8, [4]],
      [5, [4]],
    ],
  );
  assert.deepEqual(
    flattenPointGroups(groupPointBets(saved.saved.point)).map((item) => item.number),
    [6, 8, 5],
  );

  const edited = writeCustom(
    saved.customs,
    {
      name: "Order save",
      instructions: ["order"],
      comeout: saved.saved.comeout,
      point: saved.saved.point,
      rules: [...saved.saved.rules].reverse(),
    },
    saved.saved.id,
  );
  assert.deepEqual(
    edited.saved.rules.map((rule) => rule.id),
    ["put-8", "second-on-screen-first-in-array-check"],
  );
});

test("line odds go up after the line bet and before a come-out Come bet", () => {
  const custom = plan({
    id: "custom-odds-before-come",
    name: "Odds before come",
    comeout: [
      bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 30 }),
      bet({ kind: "come", phase: "comeout", dollars: 10, odds: false }),
    ],
  });
  const played = play(custom, [roll(5)], 45);
  assert.equal(played.bets.pass, 10);
  assert.equal(played.bets.passOdds, 30);
  assert.equal(played.bets.come, 5);
});

test("a cash-capped Place start lands on a table unit or stays off", () => {
  const custom = plan({
    id: "custom-place-unit-cap",
    name: "Place unit cap",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 30 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 30, onPoints: [5] }),
    ],
  });
  const played = play(custom, [roll(5)], 24);
  assert.equal(played.bets.pass, 10);
  assert.equal(played.bets.place[6], 12);
  assert.equal(played.bets.place[8] ?? 0, 0);
});

test("affordable Place, Buy, and Lay starts keep the entered amount", () => {
  const custom = plan({
    id: "custom-exact-starts",
    name: "Exact starts",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 10 }),
      bet({ kind: "buy", phase: "point", number: 4, dollars: 15 }),
      bet({ kind: "lay", phase: "point", number: 8, dollars: 24 }),
    ],
  });
  const played = play(custom, [roll(5)], 1000);
  assert.equal(played.bets.place[6], 10);
  assert.equal(played.bets.buy?.[4], 15);
  assert.equal(played.bets.lay?.[8], 24);
});

test("PR 21 live Lay 8 stays $24 and making the point is pnl -10", () => {
  const custom = plan({
    id: "custom-live-lay-8",
    name: "Live lay 8",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "lay", phase: "point", number: 8, dollars: 24 })],
  });
  const onPoint = play(custom, [roll(6)], 300);
  assert.equal(onPoint.bets.lay?.[8], 24);
  const made = play(custom, [roll(6), roll(6)], 300);
  assert.equal(made.pnl, -10);
});
