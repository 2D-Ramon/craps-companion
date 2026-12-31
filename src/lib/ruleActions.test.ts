import assert from "node:assert/strict";
import test from "node:test";
import { draftFromCustom } from "./parseStrategy";
import { migrateCustom, ruleLine } from "./strategyEngine";
import {
  EMPTY_NUMBERS_SAVE_ERROR,
  EMPTY_PUT_UP_SAVE_ERROR,
  actionFromPutUpBets,
  addPutUpBet,
  numberedTargetMissingNumbers,
  putUpBetsFromAction,
  putUpMissingBets,
  removePutUpBet,
  ruleActions,
  rulesSaveError,
  setActionTarget,
  switchActionKind,
  toggleActionNumber,
  updatePutUpBet,
  withRuleActions,
} from "./ruleActions";
import type { CustomStrategy, StrategyAction, StrategyRule } from "./types";

function rule(action: StrategyAction, id = "r1"): StrategyRule {
  return { id, when: { kind: "pointOn" }, action, note: "" };
}

test("legacy single-bet putUp expands to one card and round-trips", () => {
  const action: StrategyAction = { kind: "putUp", target: "place", number: 6, dollars: 12 };
  assert.deepEqual(putUpBetsFromAction(action), [{ target: "place", number: 6, dollars: 12 }]);
  assert.deepEqual(actionFromPutUpBets(putUpBetsFromAction(action)), action);
  const custom: CustomStrategy = {
    id: "custom-legacy-putup",
    name: "Legacy put up",
    createdAt: 1,
    instructions: [],
    comeout: [],
    point: [],
    rules: [rule(action)],
  };
  const draft = draftFromCustom(custom);
  assert.equal(draft.rules[0]?.action.target, "place");
  assert.equal(draft.rules[0]?.action.number, 6);
  assert.equal(draft.rules[0]?.action.dollars, 12);
  assert.equal(draft.rules[0]?.action.bets, undefined);
});

test("legacy putUp numbers expand to one card per box", () => {
  const action: StrategyAction = {
    kind: "putUp",
    target: "place",
    number: 6,
    numbers: [6, 8],
    dollars: 12,
  };
  assert.deepEqual(putUpBetsFromAction(action), [
    { target: "place", number: 6, dollars: 12 },
    { target: "place", number: 8, dollars: 12 },
  ]);
  const packed = actionFromPutUpBets(putUpBetsFromAction(action));
  assert.equal(packed.target, "place");
  assert.deepEqual(packed.numbers, [6, 8]);
  assert.equal(packed.dollars, 12);
  assert.equal(packed.bets, undefined);
});

test("addPutUpBet blocks duplicate slots and keeps mixed amounts on bets", () => {
  let action: StrategyAction = { kind: "putUp", target: "place", bets: [] };
  action = addPutUpBet(action, { target: "place", number: 6, dollars: 12 });
  action = addPutUpBet(action, { kind: "place", number: 6, dollars: 99 });
  action = addPutUpBet(action, { target: "place", number: 8, dollars: 18 });
  action = addPutUpBet(action, { target: "field", dollars: 10 });
  assert.equal(putUpBetsFromAction(action).length, 3);
  assert.equal(action.bets?.length, 3);
  action = updatePutUpBet(action, 0, { dollars: 15 });
  assert.equal(putUpBetsFromAction(action)[0]?.dollars, 15);
  action = removePutUpBet(action, 2);
  assert.deepEqual(
    putUpBetsFromAction(action).map((bet) => [bet.target, bet.number, bet.dollars]),
    [
      ["place", 6, 15],
      ["place", 8, 18],
    ],
  );
});

test("0-bet putUp and 0-number targets fail the save guards", () => {
  assert.equal(putUpMissingBets({ kind: "putUp", target: "place", bets: [] }), true);
  assert.equal(putUpMissingBets({ kind: "putUp", target: "place", number: 6 }), false);
  assert.equal(numberedTargetMissingNumbers({ kind: "press", target: "place" }), true);
  assert.equal(numberedTargetMissingNumbers({ kind: "press", target: "place", number: 6 }), false);
  assert.equal(numberedTargetMissingNumbers({ kind: "takeDown", target: "field" }), false);
  assert.equal(
    rulesSaveError([rule({ kind: "putUp", target: "place", bets: [] })]),
    EMPTY_PUT_UP_SAVE_ERROR,
  );
  assert.equal(
    rulesSaveError([rule({ kind: "press", target: "buy" })]),
    EMPTY_NUMBERS_SAVE_ERROR,
  );
  assert.equal(rulesSaveError([rule({ kind: "press", target: "place", numbers: [5, 6, 8] })]), null);
});

test("switching Do and tapping Place 5, 6, 8 keeps multi-number targets", () => {
  const pressed = switchActionKind({ kind: "putUp", target: "place", number: 6, dollars: 12 }, "press");
  assert.equal(pressed.kind, "press");
  assert.equal(pressed.target, "place");
  assert.equal(pressed.number, 6);
  let action = setActionTarget({ kind: "press", target: "this" }, "place");
  assert.equal(numberedTargetMissingNumbers(action), true);
  action = toggleActionNumber(action, 5);
  action = toggleActionNumber(action, 6);
  action = toggleActionNumber(action, 8);
  assert.deepEqual(action.numbers, [5, 6, 8]);
  action = toggleActionNumber(action, 5);
  action = toggleActionNumber(action, 6);
  action = toggleActionNumber(action, 8);
  assert.equal(numberedTargetMissingNumbers(action), true);
});

test("switching Press from All bets or Number that hit back to Place keeps the earlier numbers", () => {
  let action: StrategyAction = {
    kind: "press",
    target: "place",
    number: 5,
    numbers: [5, 6, 8, 9],
    pressAmountsByNumber: { 5: 5, 6: 6, 8: 6, 9: 5 },
  };
  action = setActionTarget(action, "all");
  assert.equal(action.target, "all");
  assert.deepEqual(action.numbers, [5, 6, 8, 9]);
  action = setActionTarget(action, "place");
  assert.equal(action.target, "place");
  assert.deepEqual(action.numbers, [5, 6, 8, 9]);
  assert.equal(action.pressAmountsByNumber?.[6], 6);
  action = setActionTarget(action, "this");
  action = setActionTarget(action, "buy");
  assert.deepEqual(action.numbers, [5, 6, 8, 9]);
});

test("ruleLine and migrateCustom keep mixed multi-bet putUp", () => {
  const action: StrategyAction = {
    kind: "putUp",
    target: "place",
    number: 6,
    dollars: 12,
    bets: [
      { target: "place", number: 6, dollars: 12 },
      { target: "field", dollars: 10 },
      { kind: "come" },
    ],
  };
  assert.equal(
    ruleLine(rule(action)),
    "While the point is on → Put up Place 6 $12, Field $10, Come",
  );
  const migrated = migrateCustom({
    id: "custom-mixed",
    name: "Mixed",
    createdAt: 1,
    instructions: [],
    comeout: [],
    point: [],
    rules: [rule(action)],
  });
  assert.equal(migrated.rules[0]?.action.bets?.length, 3);
  assert.equal(migrated.rules[0]?.action.bets?.[2]?.target, "come");
});

test("ruleActions and withRuleActions keep action synced to the first Do", () => {
  const single = rule({ kind: "press", target: "place", number: 6 });
  assert.deepEqual(ruleActions(single), [single.action]);
  assert.equal(single.actions, undefined);

  const multi = withRuleActions(single, [
    { kind: "takeDown", target: "place", number: 6 },
    { kind: "putUp", target: "place", number: 8, dollars: 12 },
  ]);
  assert.equal(multi.action.kind, "takeDown");
  assert.equal(multi.actions?.length, 2);
  assert.equal(ruleActions(multi)[1]?.kind, "putUp");

  const collapsed = withRuleActions(multi, [{ kind: "press", target: "place", number: 6 }]);
  assert.equal(collapsed.action.kind, "press");
  assert.equal(collapsed.actions, undefined);
});

test("save guards catch an empty Put up or missing numbers on Do 2", () => {
  const emptySecond = withRuleActions(rule({ kind: "takeDown", target: "place", number: 6 }), [
    { kind: "takeDown", target: "place", number: 6 },
    { kind: "putUp", target: "place", bets: [] },
  ]);
  assert.equal(rulesSaveError([emptySecond]), EMPTY_PUT_UP_SAVE_ERROR);

  const missingNumbers = withRuleActions(rule({ kind: "takeDown", target: "place", number: 6 }), [
    { kind: "takeDown", target: "place", number: 6 },
    { kind: "press", target: "buy" },
  ]);
  assert.equal(rulesSaveError([missingNumbers]), EMPTY_NUMBERS_SAVE_ERROR);
});

test("migrateCustom and draftFromCustom keep multi-Do rules", () => {
  const custom: CustomStrategy = {
    id: "custom-multi-do",
    name: "Multi Do",
    createdAt: 1,
    instructions: [],
    comeout: [],
    point: [],
    rules: [
      withRuleActions(rule({ kind: "press", target: "place", number: 6 }), [
        { kind: "takeDown", target: "place", number: 6 },
        { kind: "putUp", target: "place", number: 8, dollars: 12 },
      ]),
    ],
  };
  const migrated = migrateCustom(custom);
  assert.equal(migrated.rules[0]?.action.kind, "takeDown");
  assert.equal(migrated.rules[0]?.actions?.length, 2);
  assert.equal(migrated.rules[0]?.actions?.[1]?.dollars, 12);
  const draft = draftFromCustom(custom);
  assert.equal(draft.rules[0]?.actions?.[1]?.kind, "putUp");
  assert.equal(
    ruleLine(draft.rules[0]!),
    "While the point is on → Take down Place 6 + Put up Place 8 $12",
  );
});
