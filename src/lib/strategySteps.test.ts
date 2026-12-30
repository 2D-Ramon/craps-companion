import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { draftFromCustom, parseInstructions, parseStrategyText } from "./parseStrategy";
import { workingAmount } from "./payouts";
import { writeCustom } from "./sessionPersist";
import { migrateCustom, ruleStepOf } from "./strategyEngine";
import type { CustomStrategy, Die, Roll, StartBet, TableRules, Total } from "./types";

const table: TableRules = {
  min: 10,
  fieldTwo: 2,
  fieldTwelve: 3,
  odds: "3-4-5x",
  vigUpFront: false,
};

const tudyTable: TableRules = { ...table, min: 15 };

function roll(total: Total, a: Die | null = null, b: Die | null = null): Roll {
  return { a, b, total, at: 1, shooter: 1 };
}

function bet(partial: Omit<StartBet, "id" | "workingComeout" | "odds" | "units"> & Partial<StartBet>): StartBet {
  return {
    id: partial.kind + String(partial.number ?? "") + (partial.step ?? ""),
    workingComeout: false,
    odds: false,
    units: 1,
    ...partial,
  };
}

function play(custom: CustomStrategy, totals: Total[], buyIn = 2000, tableRules: TableRules = table) {
  return replayTable({
    strategyId: custom.id,
    table: tableRules,
    rolls: totals.map((t) => roll(t)),
    customs: [custom],
    buyIn,
  });
}

function tudyPlan(step4Hits?: number): CustomStrategy {
  return {
    id: step4Hits ? "custom-tudy-hits" : "custom-tudy-hit",
    name: "Tudy steps",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 5, dollars: 15 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 18 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 18 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 15 }),
    ],
    rules: [
      {
        id: "regress-4",
        step: 3,
        when: { kind: "hitsCount", numbers: [5, 6, 8, 9], hits: 4, hitsMode: "total", hitsCountOnly: "any" },
        action: { kind: "regress", target: "place", number: 5, numbers: [5, 6, 8, 9] },
        note: "",
      },
      step4Hits
        ? {
            id: "press-after",
            step: 4,
            when: {
              kind: "hitsCount",
              numbers: [5, 6, 8, 9],
              hits: step4Hits,
              hitsMode: "total",
              hitsCountOnly: "any",
            },
            action: {
              kind: "press",
              target: "place",
              number: 5,
              numbers: [5, 6, 8, 9],
              pressAmount: 5,
            },
            note: "",
          }
        : {
            id: "press-hit",
            step: 4,
            when: { kind: "hit", numbers: [5, 6, 8, 9] },
            action: {
              kind: "press",
              target: "place",
              number: 5,
              numbers: [5, 6, 8, 9],
              pressAmount: 5,
            },
            note: "",
          },
    ],
  };
}

test("Tudy Step 4 does not fire on hits 1-4; Step 3 regresses on hit 4; Step 4 starts after", () => {
  const custom = tudyPlan();
  const set = play(custom, [4], 2000, tudyTable);
  assert.equal(set.bets.place[5], 15);
  assert.equal(set.bets.place[6], 18);
  assert.equal(set.hits.activeStep, 3);

  const hit1 = play(custom, [4, 5], 2000, tudyTable);
  assert.equal(hit1.bets.place[5], 15);
  const hit2 = play(custom, [4, 5, 6], 2000, tudyTable);
  assert.equal(hit2.bets.place[6], 18);
  const hit3 = play(custom, [4, 5, 6, 8], 2000, tudyTable);
  assert.equal(hit3.bets.place[8], 18);
  const hit4 = play(custom, [4, 5, 6, 8, 9], 2000, tudyTable);
  assert.equal(hit4.bets.place[5], 15);
  assert.equal(hit4.bets.place[6], 18);
  assert.equal(hit4.bets.place[8], 18);
  assert.equal(hit4.bets.place[9], 15);
  assert.equal(hit4.hits.activeStep, 4);
  assert.equal(hit4.hits.activeStep, 4);

  const after = play(custom, [4, 5, 6, 8, 9, 5], 2000, tudyTable);
  assert.equal(after.bets.place[5], 20);
  assert.equal(after.hits.activeStep, 4);
});

test("Tudy Step 4 after 3 hits starts counting only after Step 3 completes", () => {
  const custom = tudyPlan(3);
  const hit4 = play(custom, [4, 5, 6, 8, 9], 2000, tudyTable);
  assert.equal(hit4.bets.place[6], 18);
  const twoMore = play(custom, [4, 5, 6, 8, 9, 5, 6], 2000, tudyTable);
  assert.equal(twoMore.bets.place[6], 18);
  const third = play(custom, [4, 5, 6, 8, 9, 5, 6, 8], 2000, tudyTable);
  assert.equal(third.bets.place[5], 20);
  assert.equal(third.bets.place[6], 24);
});

test("final step stays active and keeps firing until seven-out", () => {
  const custom = tudyPlan();
  const first = play(custom, [4, 5, 6, 8, 9, 5], 2000, tudyTable);
  assert.equal(first.bets.place[5], 20);
  const second = play(custom, [4, 5, 6, 8, 9, 5, 6], 2000, tudyTable);
  assert.equal(second.bets.place[6], 30);
  assert.equal(second.hits.activeStep, 4);
});

test("seven-out clears hits and step progress and the next shooter restarts at Step 1", () => {
  const custom = tudyPlan();
  const out = play(custom, [4, 5, 6, 8, 9, 7], 2000, tudyTable);
  assert.equal(out.puck.on, false);
  assert.deepEqual(out.hits, {});
  const nextPoint = play(custom, [4, 5, 6, 8, 9, 7, 10], 2000, tudyTable);
  assert.equal(nextPoint.bets.place[6], 18);
  assert.equal(nextPoint.hits.activeStep, 3);
  const again = play(custom, [4, 5, 6, 8, 9, 7, 10, 5, 6, 8, 9], 2000, tudyTable);
  assert.equal(again.bets.place[6], 18);
  const press = play(custom, [4, 5, 6, 8, 9, 7, 10, 5, 6, 8, 9, 5], 2000, tudyTable);
  assert.equal(press.bets.place[5], 20);
});

test("Don't Come from Step 2 lands on 5 and stays live after point 6 is made", () => {
  const custom: CustomStrategy = {
    id: "custom-dc-continue",
    name: "Don't Come continue",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "dc", phase: "point", dollars: 10, odds: false })],
    rules: [
      {
        id: "later",
        step: 3,
        when: { kind: "hit", numbers: [8] },
        action: { kind: "press", target: "pass", pressAmount: 5 },
        note: "",
      },
    ],
  };
  const traveled = play(custom, [6, 5]);
  assert.equal(traveled.bets.dcOn?.[5], 10);
  const made = play(custom, [6, 5, 6]);
  assert.equal(made.puck.on, false);
  assert.equal(made.bets.dcOn?.[5], 10);
  assert.ok((made.hits.activeStep ?? 0) >= 3);
  const comeout = play(custom, [6, 5, 6, 11]);
  assert.equal(comeout.puck.on, false);
  assert.equal(comeout.bets.dcOn?.[5], 10);
  assert.ok((comeout.hits.activeStep ?? 0) >= 3);
});

test("two rules in Step 3 run top to bottom with bankroll handoff, and Step 4 waits", () => {
  const custom: CustomStrategy = {
    id: "custom-same-step-order",
    name: "Same step order",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-first",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 6 },
        note: "",
      },
      {
        id: "put-second",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "putUp", target: "place", number: 6, dollars: 30 },
        note: "",
      },
      {
        id: "press-later",
        step: 4,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 6 },
        note: "",
      },
    ],
  };
  const sameRoll = play(custom, [5, 6]);
  assert.equal(sameRoll.bets.place[6], 30);
  assert.equal(sameRoll.hits.activeStep, 4);
  const next = play(custom, [5, 6, 6]);
  assert.equal(next.bets.place[6], 36);
});

test("If a bet loses fires for Field, Hardway, and Don't Come", () => {
  const fieldPlan: CustomStrategy = {
    id: "custom-field-lose",
    name: "Field lose",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "field", phase: "point", dollars: 10 })],
    rules: [
      {
        id: "field-lost",
        step: 3,
        when: { kind: "lose" },
        action: { kind: "putUp", target: "field", dollars: 20 },
        note: "",
      },
    ],
  };
  const fieldLost = play(fieldPlan, [4, 6]);
  assert.equal(fieldLost.bets.field, 20);

  const hardPlan: CustomStrategy = {
    id: "custom-hard-lose",
    name: "Hard lose",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "hard", phase: "point", number: 6, dollars: 5 })],
    rules: [
      {
        id: "hard-lost",
        step: 3,
        when: { kind: "lose", numbers: [6] },
        action: { kind: "putUp", target: "hard", number: 6, dollars: 10 },
        note: "",
      },
    ],
  };
  const hardLost = replayTable({
    strategyId: hardPlan.id,
    table,
    rolls: [roll(5), roll(6, 2, 4)],
    customs: [hardPlan],
    buyIn: 2000,
  });
  assert.equal(hardLost.bets.hard?.[6], 10);

  const dcPlan: CustomStrategy = {
    id: "custom-dc-lose",
    name: "DC lose",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "dc", phase: "point", dollars: 10, odds: false })],
    rules: [
      {
        id: "dc-lost",
        step: 3,
        when: { kind: "lose", numbers: [5] },
        action: { kind: "putUp", target: "dc", dollars: 15 },
        note: "",
      },
    ],
  };
  const dcLost = play(dcPlan, [6, 5, 5]);
  assert.equal(dcLost.bets.dc, 15);
});

test("legacy saved strategies without step numbers migrate into Step 1/2/3/4 and round-trip", () => {
  const legacy: CustomStrategy = {
    id: "custom-legacy-steps",
    name: "Legacy steps",
    createdAt: 1,
    instructions: ["Pass $10", "Place 6", "If 6 hits press", "If 8 hits take down"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "comeout-rule",
        when: { kind: "comeout" },
        action: { kind: "press", target: "pass" },
        note: "",
      },
      {
        id: "point-set-rule",
        when: { kind: "pointSet" },
        action: { kind: "putUp", target: "place", number: 8, dollars: 12 },
        note: "",
      },
      {
        id: "hit-6",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
      {
        id: "hit-8",
        when: { kind: "hit", numbers: [8] },
        action: { kind: "takeDown", target: "place", number: 8 },
        note: "",
      },
    ],
  };
  const migrated = migrateCustom(legacy);
  assert.equal(ruleStepOf(migrated.rules[0]!), 1);
  assert.equal(ruleStepOf(migrated.rules[1]!), 2);
  assert.equal(ruleStepOf(migrated.rules[2]!), 3);
  assert.equal(ruleStepOf(migrated.rules[3]!), 3);

  const saved = writeCustom([], migrated, undefined, 9, "custom-legacy-steps");
  assert.deepEqual(
    saved.saved.rules.map((rule) => rule.step),
    [1, 2, 3, 3],
  );
  const reloaded = migrateCustom(saved.saved);
  assert.deepEqual(
    reloaded.rules.map((rule) => rule.step),
    [1, 2, 3, 3],
  );
  const draft = draftFromCustom(saved.saved);
  assert.deepEqual(
    draft.rules.map((rule) => rule.step),
    [1, 2, 3, 3],
  );
  const edited = writeCustom(
    saved.customs,
    {
      ...saved.saved,
      rules: saved.saved.rules.map((rule) =>
        rule.id === "hit-6" ? { ...rule, action: { ...rule.action, pressAmount: 5 } } : rule,
      ),
    },
    saved.saved.id,
  );
  assert.equal(edited.saved.rules.find((rule) => rule.id === "hit-6")?.action.pressAmount, 5);
  assert.equal(edited.saved.rules.find((rule) => rule.id === "hit-6")?.step, 3);

  const parsed = parseInstructions([
    "On come out, pass line $10. When the point is on, place $12 on the 6. If 6 hits, press. If 8 hits, take down 8.",
  ]);
  const parsedMigrated = migrateCustom({
    id: "custom-parsed-steps",
    name: parsed.name,
    createdAt: 1,
    instructions: parsed.instructions,
    comeout: parsed.comeout,
    point: parsed.point,
    rules: parsed.rules,
  });
  assert.ok(parsedMigrated.rules.every((rule) => (rule.step ?? 0) >= 1));
  assert.equal(parsedMigrated.comeout.some((b) => b.kind === "pass"), true);
});

test("made point keeps Step 3 hit counts so the 4th hit still regresses", () => {
  const custom: CustomStrategy = {
    id: "custom-made-point-hits",
    name: "Made point hits",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 5, dollars: 15 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 18 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 18 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 15 }),
    ],
    rules: [
      {
        id: "regress-4",
        step: 3,
        when: { kind: "hitsCount", numbers: [5, 6, 8, 9], hits: 4, hitsMode: "total", hitsCountOnly: "any" },
        action: { kind: "regress", target: "place", number: 5, numbers: [5, 6, 8, 9] },
        note: "",
      },
      {
        id: "press-later",
        step: 4,
        when: { kind: "hit", numbers: [5, 6, 8, 9] },
        action: { kind: "press", target: "place", number: 5, numbers: [5, 6, 8, 9], pressAmount: 5 },
        note: "",
      },
    ],
  };
  const beforeFourth = play(custom, [6, 5, 8, 6, 4], 2000, tudyTable);
  assert.equal(beforeFourth.puck.on && beforeFourth.puck.point, 4);
  assert.equal(beforeFourth.hits.activeStep, 3);
  const fourth = play(custom, [6, 5, 8, 6, 4, 9], 2000, tudyTable);
  assert.equal(fourth.bets.place[5], 15);
  assert.equal(fourth.bets.place[6], 18);
  assert.equal(fourth.bets.place[8], 18);
  assert.equal(fourth.bets.place[9], 15);
  assert.equal(fourth.hits.activeStep, 4);
});

test("parsed place 6 and 8 press rules stay together in Step 3 and both fire", () => {
  const parsed = parseStrategyText("Place 6 and 8. If 6 hits, press $5. If 8 hits, press $5.");
  const custom = migrateCustom({
    id: "custom-parsed-both-press",
    name: parsed.name,
    createdAt: 1,
    instructions: parsed.instructions,
    comeout: parsed.comeout,
    point: parsed.point,
    rules: parsed.rules,
  });
  assert.equal(custom.rules.length, 2);
  assert.deepEqual(
    custom.rules.map((rule) => rule.step),
    [3, 3],
  );
  const six = play(custom, [5, 6]);
  assert.equal(six.bets.place[6], 18);
  const eight = play(custom, [5, 8]);
  assert.equal(eight.bets.place[8], 18);
});

test("Step 3 roll rule waits until the roll after the point is set", () => {
  const custom: CustomStrategy = {
    id: "custom-step3-waits",
    name: "Step 3 waits",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "roll-6",
        step: 3,
        when: { kind: "roll", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 6 },
        note: "",
      },
    ],
  };
  const set = play(custom, [6]);
  assert.equal(set.puck.on && set.puck.point, 6);
  assert.equal(set.bets.place[6], 12);
  const pointFive = play(custom, [5]);
  assert.equal(pointFive.bets.place[6], 12);
  const nextSix = play(custom, [5, 6]);
  assert.equal(nextSix.bets.place[6], 18);
});

test("Don't Come lay odds spend the pocket so Step 3 cannot put up Place 8", () => {
  const custom: CustomStrategy = {
    id: "custom-dc-odds-pocket",
    name: "DC odds pocket",
    createdAt: 1,
    instructions: [],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "dc", phase: "point", dollars: 10, odds: true })],
    rules: [
      {
        id: "put-8",
        step: 3,
        when: { kind: "roll", numbers: [5] },
        action: { kind: "putUp", target: "place", number: 8, dollars: 30 },
        note: "",
      },
    ],
  };
  const point = play(custom, [6], 80);
  assert.equal(point.bets.pass, 10);
  assert.equal(point.bets.dc, 10);
  assert.equal(workingAmount(point.bets), 20);

  const traveled = play(custom, [6, 5], 80);
  assert.equal(traveled.bets.dcOn?.[5], 10);
  assert.equal(traveled.bets.dcOddsOn?.[5], 60);
  assert.equal(traveled.bets.place[8] ?? 0, 0);
  assert.ok(workingAmount(traveled.bets) <= 80);
});
