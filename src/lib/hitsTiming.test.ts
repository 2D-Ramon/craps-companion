import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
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
    id: partial.kind + String(partial.number ?? ""),
    workingComeout: false,
    odds: false,
    units: 1,
    ...partial,
  };
}

const ALL_EXCEPT_7 = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
const PLACES = [5, 6, 8, 9] as const;

function ownerPlan(hitsMode?: "total" | "each", hitsCountOnly?: "bet" | "any"): CustomStrategy {
  return {
    id: "custom-owner-hits-press",
    name: "Owner hits press",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [],
    rules: [
      {
        id: "put-places",
        when: { kind: "pointSet" },
        action: { kind: "putUp", target: "place", number: 5, numbers: [5, 6, 8, 9], dollars: 12 },
        note: "",
      },
      {
        id: "press-after-4",
        when: {
          kind: "hitsCount",
          numbers: ALL_EXCEPT_7,
          hits: 4,
          ...(hitsMode ? { hitsMode } : {}),
          ...(hitsCountOnly ? { hitsCountOnly } : {}),
        },
        action: {
          kind: "press",
          target: "place",
          number: 5,
          numbers: [...PLACES],
          pressAmount: 5,
        },
        note: "",
      },
    ],
  };
}

function play(custom: CustomStrategy, totals: Total[]) {
  return replayTable({
    strategyId: custom.id,
    table,
    rolls: totals.map((t) => roll(t)),
    customs: [custom],
  });
}

test("owner total hits-4 press fires once on the 4th counted hit, then resets", () => {
  const custom = ownerPlan("total", "any");
  const third = play(custom, [4, 5, 6, 8]);
  assert.equal(third.bets.place[6], 12);
  assert.equal(third.bets.place[5], 12);

  const fourth = play(custom, [4, 5, 6, 8, 9]);
  assert.equal(fourth.bets.place[5], 15);
  assert.equal(fourth.bets.place[6], 18);
  assert.equal(fourth.bets.place[8], 18);
  assert.equal(fourth.bets.place[9], 15);

  const fifth = play(custom, [4, 5, 6, 8, 9, 5]);
  assert.equal(fifth.bets.place[6], 18);

  const eighth = play(custom, [4, 5, 6, 8, 9, 5, 6, 8, 9]);
  assert.equal(eighth.bets.place[5], 20);
  assert.equal(eighth.bets.place[6], 24);
});

test("owner total hits-4 press resets on seven-out", () => {
  const custom = ownerPlan("total", "any");
  const afterSeven = play(custom, [4, 5, 6, 8, 9, 7, 10, 5, 6, 8]);
  assert.equal(afterSeven.bets.place[6], 12);
  const fourth = play(custom, [4, 5, 6, 8, 9, 7, 10, 5, 6, 8, 9]);
  assert.equal(fourth.bets.place[6], 18);
});

test("owner each hits-4 press fires per number and does not re-fire on the next hit", () => {
  const custom = ownerPlan("each", "any");
  const mixed = play(custom, [4, 5, 6, 8, 5, 6, 8, 5, 6, 8]);
  assert.equal(mixed.bets.place[6], 12);

  const fiveFour = play(custom, [4, 5, 5, 5, 5]);
  assert.equal(fiveFour.bets.place[6], 18);

  const fiveFive = play(custom, [4, 5, 5, 5, 5, 5]);
  assert.equal(fiveFive.bets.place[6], 18);

  const sixAlso = play(custom, [4, 5, 5, 5, 5, 6, 6, 6, 6]);
  assert.equal(sixAlso.bets.place[6], 24);
});

test("default hits modes match total and bet-only counting", () => {
  const custom = ownerPlan();
  const craps = play(custom, [4, 2, 3, 11, 12]);
  assert.equal(craps.bets.place[6], 12);
  const fourth = play(custom, [4, 2, 3, 11, 5, 6, 8, 9]);
  assert.equal(fourth.bets.place[6], 18);
  const fifth = play(custom, [4, 2, 3, 11, 5, 6, 8, 9, 5]);
  assert.equal(fifth.bets.place[6], 18);
});
