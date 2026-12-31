import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { parseStrategyText } from "./parseStrategy";
import { draftFromCustom } from "./parseStrategy";
import { buyVig } from "./payouts";
import {
  EMPTY_PRESS_AMOUNT_SAVE_ERROR,
  EMPTY_PRESS_NUMBER_SAVE_ERROR,
  pressAmountBoxes,
  pressAmountMissing,
  rulesSaveError,
} from "./ruleActions";
import { writeCustom } from "./sessionPersist";
import {
  migrateCustom,
  ruleLine,
  snapPressedTotal,
} from "./strategyEngine";
import type { CustomStrategy, Die, Roll, StartBet, StrategyRule, TableRules, Total } from "./types";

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

test("Press $5 adds $5 to Place 5/9 and snaps Place 6/8 to a $6 multiple", () => {
  assert.equal(snapPressedTotal({ target: "place", box: 5 }, 10, 15, table), 15);
  assert.equal(snapPressedTotal({ target: "place", box: 9 }, 10, 15, table), 15);
  assert.equal(snapPressedTotal({ target: "place", box: 4 }, 10, 15, table), 15);
  assert.equal(snapPressedTotal({ target: "place", box: 10 }, 10, 15, table), 15);
  assert.equal(snapPressedTotal({ target: "place", box: 6 }, 12, 17, table), 18);
  assert.equal(snapPressedTotal({ target: "place", box: 8 }, 12, 17, table), 18);
  assert.equal(snapPressedTotal({ target: "place", box: 6 }, 12, 18, table), 18);
  assert.equal(snapPressedTotal({ target: "place", box: 5 }, 15, 22, table), 25);

  const custom = plan({
    id: "custom-press-amount-place",
    name: "Press amount place",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 4, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 5, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 10, dollars: 10 }),
    ],
    rules: [
      {
        id: "press-5",
        when: { kind: "hit", numbers: [6] },
        action: {
          kind: "press",
          target: "place",
          number: 4,
          numbers: [4, 5, 6, 8, 9, 10],
          pressAmount: 5,
        },
        note: "",
      },
    ],
  });
  const pressed = play(custom, [roll(5), roll(6)]);
  assert.equal(pressed.bets.place[4], 15);
  assert.equal(pressed.bets.place[5], 15);
  assert.equal(pressed.bets.place[6], 18);
  assert.equal(pressed.bets.place[8], 18);
  assert.equal(pressed.bets.place[9], 15);
  assert.equal(pressed.bets.place[10], 15);
});

test("Press $5 on a buy respects the buy minimum and up-front vig", () => {
  const custom = plan({
    id: "custom-press-amount-buy",
    name: "Press buy",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "buy", phase: "point", number: 4, dollars: 20 })],
    rules: [
      {
        id: "press-buy",
        when: { kind: "hit", numbers: [4] },
        action: { kind: "press", target: "buy", number: 4, pressAmount: 5 },
        note: "",
      },
    ],
  });
  const onWin = play(custom, [roll(5), roll(4)]);
  assert.equal(onWin.bets.buy?.[4], 25);

  const vigTable: TableRules = { ...table, buyVigUpFront: true, vigUpFront: true };
  const vigPlay = replayTable({
    strategyId: custom.id,
    table: vigTable,
    rolls: [roll(5), roll(4)],
    customs: [custom],
    buyIn: 200,
  });
  assert.equal(vigPlay.bets.buy?.[4], 25);
  assert.equal(buyVig(25) - buyVig(20), 1);
});

test("amount press stops at the remaining bankroll", () => {
  const custom = plan({
    id: "custom-press-amount-bank",
    name: "Press bank",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-bank",
        when: { kind: "roll", numbers: [2] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 12 },
        note: "",
      },
    ],
  });
  const short = play(custom, [roll(5), roll(2)], 24);
  assert.equal(short.bets.place[6], 12);
});

test("old Press rules without an amount still full-press by one table unit", () => {
  const custom = plan({
    id: "custom-press-legacy-full",
    name: "Legacy full press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "full",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, numbers: [6, 8] },
        note: "",
      },
    ],
  });
  const pressed = play(custom, [roll(5), roll(6)]);
  assert.equal(pressed.bets.place[6], 24);
  assert.equal(pressed.bets.place[8], 24);
  assert.equal(migrateCustom(custom).rules[0]?.action.pressAmount, undefined);
  assert.equal(ruleLine(custom.rules[0]!), "If 6 hits → Press Place 6 and 8");
});

test("a new blank Press amount fails the save guard, and a filled amount round-trips", () => {
  const blank: StrategyRule = {
    id: "blank-press",
    when: { kind: "hitsCount", numbers: [6, 8], hits: 4 },
    action: { kind: "press", target: "place", number: 6, numbers: [6, 8], pressAmount: 0 },
    note: "",
  };
  assert.equal(pressAmountMissing(blank.action), true);
  assert.equal(rulesSaveError([blank]), EMPTY_PRESS_NUMBER_SAVE_ERROR);

  const blankField: StrategyRule = {
    id: "blank-field-press",
    when: { kind: "hit", numbers: [6] },
    action: { kind: "press", target: "field", pressAmount: 0 },
    note: "",
  };
  assert.equal(rulesSaveError([blankField]), EMPTY_PRESS_AMOUNT_SAVE_ERROR);

  const filled: StrategyRule = {
    ...blank,
    action: { ...blank.action, pressAmount: 5 },
  };
  assert.equal(rulesSaveError([filled]), null);
  assert.equal(ruleLine(filled), "If any of 6, 8 hits 4 times total → Press $5 (Place 6 and 8)");

  const saved = writeCustom(
    [],
    {
      name: "Press amount save",
      instructions: [],
      comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
      point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
      rules: [filled],
    },
    undefined,
    21,
    "custom-press-amount-save",
  );
  assert.equal(saved.saved.rules[0]?.action.pressAmount, 5);
  assert.equal(migrateCustom(saved.saved).rules[0]?.action.pressAmount, 5);
  assert.equal(draftFromCustom(saved.saved).rules[0]?.action.pressAmount, 5);

  const edited = writeCustom(
    saved.customs,
    {
      name: "Press amount save",
      instructions: [],
      comeout: saved.saved.comeout,
      point: saved.saved.point,
      rules: [{ ...saved.saved.rules[0]!, action: { ...saved.saved.rules[0]!.action, pressAmount: 6 } }],
    },
    saved.saved.id,
  );
  assert.equal(edited.saved.rules[0]?.action.pressAmount, 6);
});

test("parser maps press-by amounts onto hits rules and leaves a bare press as a full press", () => {
  const a = parseStrategyText("Place 6 and 8, press $5 after 4 hits");
  assert.equal(a.rules[0]?.when.kind, "hitsCount");
  assert.equal(a.rules[0]?.when.hits, 4);
  assert.equal(a.rules[0]?.action.kind, "press");
  assert.equal(a.rules[0]?.action.pressAmount, 5);
  assert.equal(a.unparsed.length, 0);

  const b = parseStrategyText("Place 6 and 8, after 4 hits press $5");
  assert.equal(b.rules[0]?.when.hits, 4);
  assert.equal(b.rules[0]?.action.pressAmount, 5);

  const c = parseStrategyText("Place 5, 6, 8, 9, press by $5 after 4 hits on my numbers");
  assert.equal(c.rules[0]?.when.kind, "hitsCount");
  assert.equal(c.rules[0]?.when.hits, 4);
  assert.equal(c.rules[0]?.when.hitsCountOnly, "bet");
  assert.equal(c.rules[0]?.action.pressAmount, 5);

  const d = parseStrategyText("Place 6 and 8, press $6 on 6 and 8 after 4 hits");
  assert.equal(d.rules[0]?.when.hits, 4);
  assert.equal(d.rules[0]?.action.pressAmount, 6);
  assert.deepEqual(d.rules[0]?.action.numbers, [6, 8]);

  const bare = parseStrategyText("Place 6 and 8, press both after two hits");
  assert.equal(bare.rules[0]?.action.pressAmount, undefined);
  assert.equal(bare.rules[0]?.action.kind, "press");
});

test("press and take down on the same hit become two Dos", () => {
  const parsed = parseStrategyText("If 6 hits, press $5 and take down 8");
  assert.equal(parsed.rules.length, 1);
  assert.equal(parsed.rules[0]?.when.kind, "hit");
  assert.deepEqual(parsed.rules[0]?.when.numbers, [6]);
  const actions = parsed.rules[0]?.actions ?? [parsed.rules[0]!.action];
  assert.equal(actions.length, 2);
  assert.equal(actions[0]?.kind, "press");
  assert.equal(actions[0]?.pressAmount, 5);
  assert.equal(actions[0]?.target, "place");
  assert.equal(actions[0]?.number, 6);
  assert.equal(actions[1]?.kind, "takeDown");
  assert.equal(actions[1]?.target, "place");
  assert.equal(actions[1]?.number, 8);
  assert.equal(parsed.unparsed.length, 0);
});

test("odds take-down wording never becomes a Place take-down", () => {
  for (const phrase of [
    "Pass line $10. If 6 hits, press $5 and take down odds",
    "Pass line $10. If 6 hits, press $5 and take the odds down",
  ]) {
    const parsed = parseStrategyText(phrase);
    const rule = parsed.rules.find((item) => item.when.kind === "hit");
    const actions = rule?.actions ?? (rule ? [rule.action] : []);
    assert.equal(actions[0]?.kind, "press", phrase);
    assert.equal(actions[0]?.pressAmount, 5, phrase);
    const second = actions[1];
    assert.ok(second, phrase);
    assert.equal(second?.kind, "pointOdds", phrase);
    assert.equal(second?.oddsAdjust, "set", phrase);
    assert.deepEqual(second?.amountsByPair, { "4/10": 0, "5/9": 0, "6/8": 0 }, phrase);
    assert.notEqual(second?.target, "place", phrase);
  }
});

test("multi-Do parser keeps literal and named targets", () => {
  const press8 = parseStrategyText("If 6 hits, press 8");
  assert.equal(press8.rules[0]?.action.kind, "press");
  assert.equal(press8.rules[0]?.action.number, 8);

  const down8 = parseStrategyText("If 9 hits, take down 8");
  assert.equal(down8.rules[0]?.action.kind, "takeDown");
  assert.equal(down8.rules[0]?.action.number, 8);

  const come = parseStrategyText("If 6 hits, press $5 and take down the come bet");
  const comeDos = come.rules[0]?.actions ?? [];
  assert.equal(comeDos[0]?.kind, "press");
  assert.equal(comeDos[0]?.target, "come");
  assert.equal(comeDos[0]?.pressAmount, 5);
  assert.equal(comeDos[1]?.kind, "takeDown");
  assert.equal(comeDos[1]?.target, "come");

  const field = parseStrategyText("If 6 hits, press $5 and take down the field");
  assert.equal(field.rules[0]?.actions?.[0]?.target, "field");
  assert.equal(field.rules[0]?.actions?.[1]?.target, "field");

  const hard = parseStrategyText("If 6 hits, press $5 and take down hard 6");
  assert.equal(hard.rules[0]?.actions?.[0]?.target, "hard");
  assert.equal(hard.rules[0]?.actions?.[0]?.number, 6);
  assert.equal(hard.rules[0]?.actions?.[1]?.target, "hard");
  assert.equal(hard.rules[0]?.actions?.[1]?.number, 6);

  const collect = parseStrategyText("If 6 hits, press $5 and collect");
  assert.equal(collect.rules[0]?.action.kind, "press");
  assert.equal(collect.rules[0]?.action.pressAmount, 5);
  assert.ok(collect.unparsed.some((bit) => /collect/i.test(bit)));

  const collectFirst = parseStrategyText("If 6 hits, collect and press $5");
  assert.equal(collectFirst.rules[0]?.action.kind, "press");
  assert.equal(collectFirst.rules[0]?.action.pressAmount, 5);
  assert.ok(collectFirst.unparsed.some((bit) => /collect/i.test(bit)));

  const removeOdds = parseStrategyText("If 6 hits, press $5 and remove odds");
  const removeDos = removeOdds.rules[0]?.actions ?? [removeOdds.rules[0]!.action];
  assert.equal(removeDos[0]?.kind, "press");
  assert.equal(removeDos[0]?.pressAmount, 5);
  assert.equal(removeDos[1]?.kind, "pointOdds");
  assert.equal(removeDos[1]?.oddsAdjust, "set");
  assert.equal(removeDos[1]?.amountsByPair?.["4/10"], 0);
  assert.equal(removeDos[1]?.amountsByPair?.["5/9"], 0);
  assert.equal(removeDos[1]?.amountsByPair?.["6/8"], 0);

  const removeFirst = parseStrategyText("If 6 hits, remove odds and press $5");
  const removeFirstDos = removeFirst.rules[0]?.actions ?? [];
  assert.equal(removeFirstDos[0]?.kind, "pointOdds");
  assert.equal(removeFirstDos[1]?.kind, "press");
  assert.equal(removeFirstDos[1]?.pressAmount, 5);

  const takeOdds = parseStrategyText("If 6 hits, press $5 and take odds");
  assert.equal(takeOdds.rules.length, 1);
  assert.equal(takeOdds.rules[0]?.action.kind, "press");
  assert.equal(takeOdds.rules[0]?.action.pressAmount, 5);
  assert.ok(takeOdds.unparsed.some((bit) => /take odds/i.test(bit)));

  const takeOddsFirst = parseStrategyText("If 6 hits, take odds and press $5");
  assert.equal(takeOddsFirst.rules[0]?.action.kind, "press");
  assert.equal(takeOddsFirst.rules[0]?.action.pressAmount, 5);
  assert.ok(takeOddsFirst.unparsed.some((bit) => /take odds/i.test(bit)));

  const comeFirst = parseStrategyText("If 6 hits, take down the come bet and press $5");
  assert.equal(comeFirst.rules[0]?.actions?.[0]?.kind, "takeDown");
  assert.equal(comeFirst.rules[0]?.actions?.[0]?.target, "come");
  assert.equal(comeFirst.rules[0]?.actions?.[1]?.kind, "press");
  assert.equal(comeFirst.rules[0]?.actions?.[1]?.target, "come");
  assert.equal(comeFirst.rules[0]?.actions?.[1]?.pressAmount, 5);

  const both = parseStrategyText("If 6 hits, press 6 and 8");
  assert.deepEqual(both.rules[0]?.action.numbers, [6, 8]);

  const swap = parseStrategyText("If 6 hits, take down 8 and put up $10 on 9");
  assert.equal(swap.rules[0]?.actions?.[0]?.kind, "takeDown");
  assert.equal(swap.rules[0]?.actions?.[0]?.number, 8);
  assert.equal(swap.rules[0]?.actions?.[1]?.kind, "putUp");
  assert.equal(swap.rules[0]?.actions?.[1]?.number, 9);
  assert.equal(swap.rules[0]?.actions?.[1]?.dollars, 10);
});

test("Don't Pass remove-odds keeps the press and takes Don't Pass odds down", () => {
  const parsed = parseStrategyText("Don't pass $10 with lay odds. Place 6 and 8. If 6 hits, press $5 and remove odds");
  const rule = parsed.rules.find((item) => item.when.kind === "hit");
  const actions = rule?.actions ?? (rule ? [rule.action] : []);
  assert.equal(actions[0]?.kind, "press");
  assert.equal(actions[0]?.target, "place");
  assert.equal(actions[0]?.number, 6);
  assert.equal(actions[0]?.pressAmount, 5);
  assert.equal(actions[1]?.kind, "pointOdds");
  assert.equal(actions[1]?.lineSide, "dontPass");
  assert.equal(actions[1]?.oddsAdjust, "set");
  assert.equal(actions[1]?.amountsByPair?.["4/10"], 0);
  assert.equal(actions[1]?.amountsByPair?.["5/9"], 0);
  assert.equal(actions[1]?.amountsByPair?.["6/8"], 0);
});

test("take down the come odds stays unparsed and keeps the press", () => {
  const parsed = parseStrategyText("If 6 hits, press $5 and take down the come odds");
  assert.equal(parsed.rules.length, 1);
  assert.equal(parsed.rules[0]?.action.kind, "press");
  assert.equal(parsed.rules[0]?.action.target, "come");
  assert.equal(parsed.rules[0]?.action.pressAmount, 5);
  assert.equal(parsed.rules[0]?.actions, undefined);
  assert.ok(parsed.unparsed.some((bit) => /take down the come odds/i.test(bit)));
  assert.equal(
    (parsed.rules[0]?.actions ?? [parsed.rules[0]!.action]).some((action) => action.kind === "takeDown"),
    false,
  );
});

test("Place 6, press $5 keeps main's Place 6 $5 and unparsed phrase", () => {
  const parsed = parseStrategyText("Place 6, press $5");
  assert.equal(parsed.point.find((b) => b.kind === "place" && b.number === 6)?.dollars, 5);
  assert.equal(parsed.rules.length, 0);
  assert.deepEqual(parsed.unparsed, ["place 6, press $5"]);
});

test("per-number Press uses 6/8 $6, 5/9 $5, and 4/10 $5 with table-unit snap", () => {
  const custom = plan({
    id: "custom-press-numbers",
    name: "Press numbers",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 4, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 5, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 10, dollars: 10 }),
    ],
    rules: [
      {
        id: "press-nums",
        when: { kind: "hit", numbers: [6] },
        action: {
          kind: "press",
          target: "place",
          number: 4,
          numbers: [4, 5, 6, 8, 9, 10],
          pressAmountsByNumber: { 4: 5, 5: 5, 6: 6, 8: 6, 9: 5, 10: 5 },
        },
        note: "",
      },
    ],
  });
  const pressed = play(custom, [roll(5), roll(6)]);
  assert.equal(pressed.bets.place[4], 15);
  assert.equal(pressed.bets.place[5], 15);
  assert.equal(pressed.bets.place[6], 18);
  assert.equal(pressed.bets.place[8], 18);
  assert.equal(pressed.bets.place[9], 15);
  assert.equal(pressed.bets.place[10], 15);
  assert.equal(
    ruleLine(custom.rules[0]!),
    "If 6 hits → Press (4 $5, 5 $5, 6 $6, 8 $6, 9 $5, 10 $5)",
  );
});

test("per-number Press still stops at the remaining bankroll", () => {
  const custom = plan({
    id: "custom-press-numbers-bank",
    name: "Press numbers bank",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-bank-num",
        when: { kind: "roll", numbers: [2] },
        action: {
          kind: "press",
          target: "place",
          number: 6,
          pressAmountsByNumber: { 6: 12 },
        },
        note: "",
      },
    ],
  });
  const short = play(custom, [roll(5), roll(2)], 24);
  assert.equal(short.bets.place[6], 12);
});

test("Press amount boxes show only the selected numbers, or every box for this and all", () => {
  assert.deepEqual(
    pressAmountBoxes({ kind: "press", target: "place", number: 6, numbers: [6, 8] }),
    [6, 8],
  );
  assert.deepEqual(
    pressAmountBoxes({ kind: "press", target: "place", number: 5, numbers: [5, 6, 8, 9] }),
    [5, 6, 8, 9],
  );
  assert.deepEqual(pressAmountBoxes({ kind: "press", target: "this" }), [4, 5, 6, 8, 9, 10]);
  assert.deepEqual(pressAmountBoxes({ kind: "press", target: "all" }), [4, 5, 6, 8, 9, 10]);
  assert.deepEqual(pressAmountBoxes({ kind: "press", target: "field" }), []);
  assert.deepEqual(pressAmountBoxes({ kind: "press", target: "hard", number: 6 }), []);
});

test("a blank shown Press number box blocks save, and filled per-number amounts round-trip", () => {
  const blank: StrategyRule = {
    id: "blank-press-numbers",
    when: { kind: "hit", numbers: [5, 6, 8, 9] },
    action: {
      kind: "press",
      target: "place",
      number: 5,
      numbers: [5, 6, 8, 9],
      pressAmountsByNumber: { 5: 5, 6: 6, 8: 6 },
    },
    note: "",
  };
  assert.equal(pressAmountMissing(blank.action), true);
  assert.equal(rulesSaveError([blank]), EMPTY_PRESS_NUMBER_SAVE_ERROR);

  const filled: StrategyRule = {
    ...blank,
    action: {
      ...blank.action,
      pressAmountsByNumber: { 5: 5, 6: 6, 8: 6, 9: 5 },
      pressTimes: 2,
    },
  };
  assert.equal(rulesSaveError([filled]), null);
  assert.equal(ruleLine(filled), "If 5 or 6 or 8 or 9 hits → Press (5 $5, 6 $6, 8 $6, 9 $5) · 2 times");

  const saved = writeCustom(
    [],
    {
      name: "Press numbers save",
      instructions: [],
      comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
      point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
      rules: [filled],
    },
    undefined,
    22,
    "custom-press-numbers-save",
  );
  assert.deepEqual(saved.saved.rules[0]?.action.pressAmountsByNumber, { 5: 5, 6: 6, 8: 6, 9: 5 });
  assert.equal(saved.saved.rules[0]?.action.pressTimes, 2);
  assert.deepEqual(migrateCustom(saved.saved).rules[0]?.action.pressAmountsByNumber, {
    5: 5,
    6: 6,
    8: 6,
    9: 5,
  });
  assert.equal(draftFromCustom(saved.saved).rules[0]?.action.pressTimes, 2);

  const edited = writeCustom(
    saved.customs,
    {
      name: "Press numbers save",
      instructions: [],
      comeout: saved.saved.comeout,
      point: saved.saved.point,
      rules: [
        {
          ...saved.saved.rules[0]!,
          action: {
            ...saved.saved.rules[0]!.action,
            pressAmountsByNumber: { 5: 5, 6: 12, 8: 12, 9: 5 },
            pressTimes: 3,
          },
        },
      ],
    },
    saved.saved.id,
  );
  assert.equal(edited.saved.rules[0]?.action.pressAmountsByNumber?.[6], 12);
  assert.equal(edited.saved.rules[0]?.action.pressTimes, 3);
  assert.equal(migrateCustom(edited.saved).rules[0]?.action.pressTimes, 3);
});

test("legacy single pressAmount still fills every shown number and keeps the old summary", () => {
  const custom = plan({
    id: "custom-press-legacy-amount",
    name: "Legacy press amount",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "legacy-amount",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, numbers: [6, 8], pressAmount: 5 },
        note: "",
      },
    ],
  });
  const pressed = play(custom, [roll(5), roll(6)]);
  assert.equal(pressed.bets.place[6], 18);
  assert.equal(pressed.bets.place[8], 18);
  const migrated = migrateCustom(custom).rules[0]!.action;
  assert.equal(migrated.pressAmount, 5);
  assert.equal(migrated.pressAmountsByNumber, undefined);
  assert.equal(ruleLine(custom.rules[0]!), "If 6 hits → Press $5 (Place 6 and 8)");
});

test("Press how many times stops after N presses, including the repeating final step", () => {
  const custom = plan({
    id: "custom-press-times",
    name: "Press times",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-twice",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: {
          kind: "press",
          target: "place",
          number: 6,
          pressAmount: 6,
          pressTimes: 2,
        },
        note: "",
      },
    ],
  });
  const first = play(custom, [roll(5), roll(6)]);
  assert.equal(first.bets.place[6], 18);
  assert.equal(first.hits.pressCounts?.["press-twice#0"], 1);
  const second = play(custom, [roll(5), roll(6), roll(6)]);
  assert.equal(second.bets.place[6], 24);
  assert.equal(second.hits.pressCounts?.["press-twice#0"], 2);
  const third = play(custom, [roll(5), roll(6), roll(6), roll(6)]);
  assert.equal(third.bets.place[6], 24);
  assert.equal(third.hits.activeStep, 3);
});

test("seven-out resets the Press count, and a Step 1 reset does too", () => {
  const custom = plan({
    id: "custom-press-times-reset",
    name: "Press times reset",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "press-twice",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: {
          kind: "press",
          target: "place",
          number: 6,
          pressAmount: 6,
          pressTimes: 2,
        },
        note: "",
      },
    ],
  });
  const afterTwo = play(custom, [roll(5), roll(6), roll(6)]);
  assert.equal(afterTwo.bets.place[6], 24);
  const seven = play(custom, [roll(5), roll(6), roll(6), roll(7)]);
  assert.equal(seven.puck.on, false);
  assert.deepEqual(seven.hits, {});
  const next = play(custom, [roll(5), roll(6), roll(6), roll(7), roll(4), roll(6)]);
  assert.equal(next.bets.place[6], 18);
  assert.equal(next.hits.pressCounts?.["press-twice#0"], 1);

  const comeoutPress = plan({
    id: "custom-press-times-step1",
    name: "Press times step 1",
    comeout: [
      bet({ kind: "pass", phase: "comeout", dollars: 10 }),
      bet({ kind: "field", phase: "comeout", dollars: 10, workingComeout: true }),
    ],
    point: [],
    rules: [
      {
        id: "comeout-press",
        step: 1,
        when: { kind: "comeout" },
        action: { kind: "press", target: "field", pressAmount: 5, pressTimes: 1 },
        note: "",
      },
    ],
  });
  const firstCome = play(comeoutPress, [roll(11)]);
  assert.equal(firstCome.hits.activeStep, 1);
  assert.equal(firstCome.hits.pressCounts, undefined);
});

test("a non-final Press still fires and advances after the N-limit only blocks later presses", () => {
  const custom = plan({
    id: "custom-press-times-advance",
    name: "Press times advance",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "step3-press",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: {
          kind: "press",
          target: "place",
          number: 6,
          pressAmount: 6,
          pressTimes: 1,
        },
        note: "",
      },
      {
        id: "step4-press",
        step: 4,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 6 },
        note: "",
      },
    ],
  });
  const first = play(custom, [roll(5), roll(6)]);
  assert.equal(first.bets.place[6], 18);
  assert.equal(first.hits.activeStep, 4);
  const second = play(custom, [roll(5), roll(6), roll(6)]);
  assert.equal(second.bets.place[6], 24);
});

test("parser maps mixed per-number Press amounts and a times limit", () => {
  const mixed = parseStrategyText(
    "Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and $5 on 5 and 9, 2 times",
  );
  assert.equal(mixed.rules[0]?.when.kind, "hit");
  assert.deepEqual(mixed.rules[0]?.action.pressAmountsByNumber, { 5: 5, 6: 6, 8: 6, 9: 5 });
  assert.equal(mixed.rules[0]?.action.pressTimes, 2);
  assert.equal(mixed.rules[0]?.action.pressAmount, undefined);
  assert.equal(mixed.unparsed.length, 0);
  assert.equal(ruleLine(mixed.rules[0]!), "If 6 hits → Press (5 $5, 6 $6, 8 $6, 9 $5) · 2 times");

  const pairs = parseStrategyText("If 6 hits, press $6 on 6/8 and $5 on 5/9 twice");
  assert.deepEqual(pairs.rules[0]?.action.pressAmountsByNumber, { 5: 5, 6: 6, 8: 6, 9: 5 });
  assert.equal(pairs.rules[0]?.action.pressTimes, 2);
  assert.equal(pairs.unparsed.length, 0);

  const times = parseStrategyText("If 6 hits, press 2 times");
  assert.equal(times.rules[0]?.when.kind, "hit");
  assert.equal(times.rules[0]?.action.pressTimes, 2);
  assert.equal(times.rules[0]?.action.pressAmount, undefined);
  assert.equal(times.unparsed.length, 0);

  const leftover = parseStrategyText("If 6 hits, press $6 on 6 and 8 and $5 on 5 and 9 and collect");
  assert.deepEqual(leftover.rules[0]?.action.pressAmountsByNumber, { 5: 5, 6: 6, 8: 6, 9: 5 });
  assert.ok(leftover.unparsed.some((bit) => /collect/i.test(bit)));
});

function parsedActions(text: string) {
  const parsed = parseStrategyText(text);
  const rule = parsed.rules[0];
  return { parsed, actions: rule ? (rule.actions ?? [rule.action]) : [] };
}

test("a Press followed by another Do keeps the later Do and its dollars", () => {
  const put = parsedActions("Place 6 and 8. If 6 hits, press $5 and put up $12 on 9");
  assert.equal(put.actions[0]?.kind, "press");
  assert.equal(put.actions[0]?.number, 6);
  assert.equal(put.actions[0]?.pressAmount, 5);
  assert.equal(put.actions[1]?.kind, "putUp");
  assert.equal(put.actions[1]?.number, 9);
  assert.equal(put.actions[1]?.dollars, 12);
  assert.ok(put.parsed.point.some((b) => b.kind === "place" && b.number === 9));
  assert.deepEqual(put.parsed.unparsed, []);

  const downPut = parsedActions("Place 6 and 8. If 6 hits, press $5 and take down 8 and put up $10 on 5");
  assert.equal(downPut.actions[1]?.kind, "takeDown");
  assert.equal(downPut.actions[1]?.number, 8);
  assert.equal(downPut.actions[2]?.kind, "putUp");
  assert.equal(downPut.actions[2]?.number, 5);
  assert.equal(downPut.actions[2]?.dollars, 10);
  assert.deepEqual(downPut.parsed.unparsed, []);

  const putDown = parsedActions("Place 6 and 8. If 6 hits, press $5 and put up $12 on 9 and take down 8");
  assert.equal(putDown.actions[1]?.kind, "putUp");
  assert.equal(putDown.actions[1]?.number, 9);
  assert.equal(putDown.actions[1]?.dollars, 12);
  assert.equal(putDown.actions[2]?.kind, "takeDown");
  assert.equal(putDown.actions[2]?.number, 8);
  assert.deepEqual(putDown.parsed.unparsed, []);

  const onSix = parsedActions("Place 6 and 8. If 6 hits, press $5 on 6 and put up $12 on 9");
  assert.equal(onSix.actions[0]?.pressAmount, 5);
  assert.equal(onSix.actions[1]?.number, 9);
  assert.equal(onSix.actions[1]?.dollars, 12);
  assert.deepEqual(onSix.parsed.unparsed, []);

  const twice = parsedActions("Place 6 and 8. If 6 hits, press $5 twice and put up $12 on 9");
  assert.equal(twice.actions[0]?.pressAmount, 5);
  assert.equal(twice.actions[0]?.pressTimes, 2);
  assert.equal(twice.actions[1]?.kind, "putUp");
  assert.equal(twice.actions[1]?.number, 9);
  assert.equal(twice.actions[1]?.dollars, 12);
  assert.equal(twice.actions[1]?.pressTimes, undefined);
  assert.deepEqual(twice.parsed.unparsed, []);

  const bare = parsedActions("Place 6 and 8. If 6 hits, press and put up $12 on 9");
  assert.equal(bare.actions[0]?.kind, "press");
  assert.equal(bare.actions[0]?.pressAmount, undefined);
  assert.equal(bare.actions[1]?.kind, "putUp");
  assert.equal(bare.actions[1]?.dollars, 12);
  assert.deepEqual(bare.parsed.unparsed, []);

  const mixedDown = parsedActions("Place 6 and 8. If 6 hits, press $6 on 6 and $5 on 9 and take down 8");
  assert.deepEqual(mixedDown.actions[0]?.pressAmountsByNumber, { 6: 6, 9: 5 });
  assert.deepEqual(mixedDown.actions[0]?.numbers, [6, 9]);
  assert.ok(mixedDown.parsed.point.some((b) => b.kind === "place" && b.number === 9));
  assert.equal(mixedDown.actions[1]?.kind, "takeDown");
  assert.equal(mixedDown.actions[1]?.number, 8);
  assert.deepEqual(mixedDown.parsed.unparsed, []);

  const putFirst = parsedActions("Place 6 and 8. If 6 hits, put up $12 on 9 and press $5");
  assert.equal(putFirst.actions[0]?.kind, "putUp");
  assert.equal(putFirst.actions[0]?.dollars, 12);
  assert.equal(putFirst.actions[1]?.pressAmount, 5);
  assert.deepEqual(putFirst.parsed.unparsed, []);

  const thenPut = parsedActions("Place 6 and 8. If 6 hits, press $5, then put up $12 on 9");
  assert.equal(thenPut.actions[0]?.pressAmount, 5);
  assert.deepEqual(thenPut.parsed.unparsed, ["put up 9"]);
});

test("parser keeps every named Press number and carries the last amount forward", () => {
  const carry = parseStrategyText("Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and on 5 and 9, 2 times");
  assert.deepEqual(carry.rules[0]?.action.numbers, [5, 6, 8, 9]);
  assert.equal(carry.rules[0]?.action.pressAmount, 6);
  assert.equal(carry.rules[0]?.action.pressTimes, 2);
  assert.equal(carry.unparsed.length, 0);

  const same = parseStrategyText("Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and $6 on 5 and 9");
  assert.deepEqual(same.rules[0]?.action.numbers, [5, 6, 8, 9]);
  assert.equal(same.rules[0]?.action.pressAmount, 6);
  assert.equal(same.unparsed.length, 0);

  const mixed = parseStrategyText("Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and $5 on 5 and $6 on 9");
  assert.deepEqual(mixed.rules[0]?.action.pressAmountsByNumber, { 5: 5, 6: 6, 8: 6, 9: 6 });
  assert.equal(mixed.unparsed.length, 0);

  const hit = parseStrategyText("If 6 hits, press the number that hit $6 on 6 and $5 on 9");
  assert.equal(hit.rules[0]?.action.target, "this");
  assert.deepEqual(hit.rules[0]?.action.pressAmountsByNumber, { 6: 6, 9: 5 });
  assert.equal(hit.unparsed.length, 0);

  const all = parseStrategyText("If 6 hits, press all bets $6 on 6 and $5 on 9");
  assert.equal(all.rules[0]?.action.target, "all");
  assert.deepEqual(all.rules[0]?.action.pressAmountsByNumber, { 6: 6, 9: 5 });
  assert.equal(all.unparsed.length, 0);
});

test("All bets hard ways use Other bets, while Come and Don't Come points use their number box", () => {
  const custom = plan({
    id: "custom-press-other-hard",
    name: "Press other hard",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 5, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 10 }),
      bet({ kind: "hard", phase: "point", number: 4, dollars: 10 }),
      bet({ kind: "hard", phase: "point", number: 6, dollars: 10 }),
      bet({ kind: "hard", phase: "point", number: 10, dollars: 10 }),
    ],
    rules: [
      {
        id: "press-all",
        step: 3,
        when: { kind: "hit", numbers: [9] },
        action: {
          kind: "press",
          target: "all",
          pressAmountsByNumber: { 5: 5, 6: 6, 8: 6, 9: 5 },
          pressAmount: 3,
        },
        note: "",
      },
    ],
  });
  const after = play(custom, [roll(5), roll(9)]);
  assert.equal(after.bets.place[5], 15);
  assert.equal(after.bets.place[9], 15);
  assert.equal(after.bets.hard?.[4], 13);
  assert.equal(after.bets.hard?.[6], 13);
  assert.equal(after.bets.hard?.[10], 13);
  assert.equal(after.bets.pass, 13);
});

test("a Press that raises nothing does not use up a time", () => {
  const custom = plan({
    id: "custom-press-noop-time",
    name: "Press noop time",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [],
    rules: [
      {
        id: "press-missing",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6, pressAmount: 6, pressTimes: 1 },
        note: "",
      },
      {
        id: "put-later",
        step: 4,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
        note: "",
      },
    ],
  });
  const missed = play(custom, [roll(5), roll(6)]);
  assert.equal(missed.bets.place[6] ?? 0, 0);
  assert.equal(missed.hits.pressCounts?.["press-missing#0"], undefined);
  assert.equal(missed.hits.activeStep, 4);
});

test("Place 5 $15 plus $7 snaps up to $25", () => {
  assert.equal(snapPressedTotal({ target: "place", box: 5 }, 15, 22, table), 25);
  const custom = plan({
    id: "custom-press-ceil",
    name: "Press ceil",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 5, dollars: 15 })],
    rules: [
      {
        id: "press-7",
        when: { kind: "hit", numbers: [5] },
        action: { kind: "press", target: "place", number: 5, pressAmount: 7 },
        note: "",
      },
    ],
  });
  const pressed = play(custom, [roll(4), roll(5)]);
  assert.equal(pressed.bets.place[5], 25);
});
