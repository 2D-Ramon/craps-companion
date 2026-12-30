import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { parseStrategyText } from "./parseStrategy";
import { draftFromCustom } from "./parseStrategy";
import { buyVig } from "./payouts";
import {
  EMPTY_PRESS_AMOUNT_SAVE_ERROR,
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
  assert.equal(rulesSaveError([blank]), EMPTY_PRESS_AMOUNT_SAVE_ERROR);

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
