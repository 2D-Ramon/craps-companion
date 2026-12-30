import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { parseStrategyText } from "./parseStrategy";
import { hardPays, hardRollResult, maxOddsAmount, passOddsPays, dontOddsPays, settle, workingAmount } from "./payouts";
import { draftFromCustom } from "./parseStrategy";
import { betsAfterRoll, seedBets } from "./strategies";
import {
  LEGACY_WHEN_OPTIONS,
  WHEN_OPTIONS,
  hitsModeHelper,
  migrateCustom,
  oddsStake,
  ruleLine,
  whenLabel,
} from "./strategyEngine";
import { writeCustom } from "./sessionPersist";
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

function pair(a: Die, b: Die): Roll {
  return roll((a + b) as Total, a, b);
}

function bet(partial: Omit<StartBet, "id" | "workingComeout" | "odds" | "units"> & Partial<StartBet>): StartBet {
  return {
    id: partial.kind + String(partial.number ?? ""),
    workingComeout: false,
    odds: partial.kind === "pass" || partial.kind === "dont" || partial.kind === "come",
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

function play(custom: CustomStrategy, rolls: Roll[], startOn = false) {
  return replayTable({
    strategyId: custom.id,
    table,
    rolls,
    customs: [custom],
    startPuck: startOn ? { on: true, point: 6 } : { on: false },
  });
}

test("a come bet waits for the point, travels, pays, and loses on seven-out", () => {
  const custom = plan({
    id: "custom-come",
    name: "Come with odds",
    instructions: ["come bet with odds"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: true })],
  });

  const comeout = seedBets(custom.id, table, custom, false);
  assert.equal(comeout.pass, 10);
  assert.equal(comeout.come, 0);

  const point = play(custom, [roll(6)]);
  assert.equal(point.puck.on && point.puck.point, 6);
  assert.equal(point.bets.passOdds, 50);
  assert.equal(point.bets.come, 10);
  assert.equal(point.bets.comeOn[6] ?? 0, 0);

  const traveled = play(custom, [roll(6), roll(8)]);
  assert.equal(traveled.bets.comeOn[8], 10);
  assert.equal(traveled.bets.comeOddsOn[8], 50);
  assert.equal(traveled.bets.come, 10);

  const craps = play(custom, [roll(6), roll(8), roll(2)]);
  assert.equal(craps.lastNet, -10);
  assert.equal(craps.bets.comeOn[8], 10);
  assert.equal(craps.bets.come, 10);

  const yo = play(custom, [roll(6), roll(8), roll(11)]);
  assert.equal(yo.lastNet, 10);
  assert.equal(yo.bets.come, 10);

  const paid = play(custom, [roll(6), roll(8), roll(8)]);
  assert.equal(paid.lastNet, 10 + 60);
  assert.equal(paid.bets.comeOn[8], 10);
  assert.equal(paid.bets.comeOddsOn[8], 50);
  assert.equal(paid.bets.come, 10);

  const seven = play(custom, [roll(6), roll(8), roll(7)]);
  assert.equal(seven.puck.on, false);
  assert.equal(seven.bets.come ?? 0, 0);
  assert.equal(seven.bets.comeOn[8] ?? 0, 0);
  assert.equal(seven.bets.pass, 10);
  assert.ok((seven.lastNet ?? 0) < 0);

  const undone = play(custom, [roll(6), roll(8)]);
  assert.equal(undone.bets.comeOn[8], 10);
  assert.equal(undone.bets.come, 10);
  assert.equal(undone.pnl, point.pnl + 0);
});

test("three point molly stops at two come points", () => {
  const custom = plan({
    id: "custom-molly",
    name: "Three Point Molly",
    instructions: ["Three point molly"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true })],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: true })],
  });
  const two = play(custom, [roll(6), roll(8), roll(9)]);
  assert.equal(two.bets.comeOn[8], 10);
  assert.equal(two.bets.comeOn[9], 10);
  assert.equal(two.bets.come, 0);
  assert.equal(two.bets.comeOddsOn[8], 50);
  assert.equal(two.bets.comeOddsOn[9], 40);
});

test("hard ways pay the hard roll, lose the easy roll, and ignore a bare total", () => {
  const custom = plan({
    id: "custom-hard",
    name: "Hard 8",
    instructions: ["hard 8 for $5"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "hard", phase: "point", number: 8, dollars: 5, odds: false })],
  });

  assert.equal(seedBets(custom.id, table, custom, false).hard?.[8] ?? 0, 0);
  assert.equal(seedBets(custom.id, table, custom, true).hard?.[8], 5);
  assert.equal(hardPays(8, 5), 45);
  assert.equal(hardPays(4, 5), 35);
  assert.equal(hardRollResult(roll(8), 8), "stay");
  assert.equal(hardRollResult(pair(4, 4), 8), "win");
  assert.equal(hardRollResult(pair(2, 6), 8), "lose");
  assert.equal(hardRollResult(pair(3, 4), 8), "lose");

  const up = play(custom, [roll(6)]);
  assert.equal(up.bets.hard?.[8], 5);

  const won = play(custom, [roll(6), pair(4, 4)]);
  assert.equal(won.lastNet, 45);
  assert.equal(won.bets.hard?.[8], 5);

  const easy = play(custom, [roll(6), pair(2, 6)]);
  assert.equal(easy.lastNet, -5);
  assert.equal(easy.bets.hard?.[8], 5);

  const bare = play(custom, [roll(6), roll(8)]);
  assert.equal(bare.bets.hard?.[8], 5);
  assert.equal(bare.lastNet, 0);

  const seven = play(custom, [roll(6), roll(7)]);
  assert.equal(seven.bets.hard?.[8] ?? 0, 0);
  assert.equal(seven.puck.on, false);

  const undone = play(custom, [roll(6)]);
  assert.equal(undone.bets.hard?.[8], 5);
  assert.equal(undone.pnl, up.pnl);
});

test("come-out leaves come, hard, and place bets off", () => {
  const custom = plan({
    id: "custom-off",
    name: "Off on come-out",
    comeout: [bet({ kind: "pass", phase: "comeout" })],
    point: [
      bet({ kind: "place", phase: "point", number: 6 }),
      bet({ kind: "come", phase: "point", dollars: 10 }),
      bet({ kind: "hard", phase: "point", number: 4, dollars: 5, odds: false }),
    ],
  });
  const open = play(custom, [roll(7)]);
  assert.equal(open.puck.on, false);
  assert.equal(open.bets.pass, 10);
  assert.equal(open.bets.place[6] ?? 0, 0);
  assert.equal(open.bets.come ?? 0, 0);
  assert.equal(open.bets.hard?.[4] ?? 0, 0);
  assert.equal(open.lastNet, 10);
});

test("a come-out roll that sets the point does not press bets that were off", () => {
  const parsed = parseStrategyText(
    "On come out, pass line $10. When the point is on, place $12 on the 6 and $12 on the 8. If 6 or 8 hits, press both.",
  );
  const custom = plan({
    id: "custom-comeout-press",
    name: parsed.name || "Press",
    instructions: parsed.instructions,
    comeout: parsed.comeout,
    point: parsed.point,
    rules: parsed.rules,
  });
  const set = play(custom, [pair(2, 4)]);
  assert.equal(set.puck.on && set.puck.point, 6);
  assert.equal(set.bets.place[6], 12);
  assert.equal(set.bets.place[8], 12);
  const next = play(custom, [pair(2, 4), pair(3, 5)]);
  assert.equal(next.lastNet, 14);
  assert.equal(next.bets.place[6], 24);
  assert.equal(next.bets.place[8], 24);
});

test("a field that is up on the come-out presses when a number hits, and place bets stay off", () => {
  const custom = plan({
    id: "custom-field-comeout",
    name: "Field come-out press",
    comeout: [bet({ kind: "field", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "press-field",
        when: { kind: "hit" },
        action: { kind: "press", target: "field" },
        note: "",
      },
    ],
  });
  const eleven = play(custom, [pair(5, 6)]);
  assert.equal(eleven.puck.on, false);
  assert.equal(eleven.bets.field, 10);
  assert.equal(eleven.bets.place[6] ?? 0, 0);
  const point = play(custom, [pair(5, 6), pair(1, 3)]);
  assert.equal(point.puck.on && point.puck.point, 4);
  assert.equal(point.bets.field, 20);
  assert.equal(point.bets.place[6], 12);
  assert.equal(point.bets.place[8], 12);
  const later = play(custom, [pair(5, 6), pair(1, 3), pair(4, 5)]);
  assert.equal(later.bets.field, 30);
  assert.equal(later.bets.place[6], 12);
  assert.equal(later.bets.place[8], 12);
});

test("an easy 6 loses a hard 6 and does not press it", () => {
  const custom = plan({
    id: "custom-hard-press",
    name: "Hard 6 press",
    instructions: ["hard 6"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "hard", phase: "point", number: 6, dollars: 5, odds: false })],
    rules: [
      {
        id: "press-hard",
        when: { kind: "hit", number: 6, numbers: [6] },
        action: { kind: "press", target: "hard", number: 6 },
        note: "",
      },
    ],
  });
  const hard = play(custom, [pair(2, 3), pair(3, 3)]);
  assert.equal(hard.puck.on && hard.puck.point, 5);
  assert.equal(hard.lastNet, 45);
  assert.equal(hard.bets.hard?.[6], 10);
  const easy = play(custom, [pair(2, 3), pair(3, 3), pair(2, 4)]);
  assert.equal(easy.lastNet, -10);
  assert.equal(easy.bets.hard?.[6], 5);
  const bare = play(custom, [pair(2, 3), roll(6)]);
  assert.equal(bare.bets.hard?.[6], 5);
  assert.equal(bare.lastNet, 0);
});

test("rule actions change the bet type they name", () => {
  function rule(partial: StrategyRule): StrategyRule {
    return partial;
  }
  const custom = plan({
    id: "custom-rules",
    name: "Actions",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "field", phase: "point", dollars: 10 }),
      bet({ kind: "buy", phase: "point", number: 4, units: 2 }),
      bet({ kind: "place", phase: "point", number: 6, units: 2 }),
      bet({ kind: "hard", phase: "point", number: 6, dollars: 5, odds: false }),
      bet({ kind: "come", phase: "point", dollars: 10, odds: false }),
    ],
    rules: [
      rule({
        id: "field",
        step: 3,
        when: { kind: "roll", numbers: [2] },
        action: { kind: "press", target: "field" },
        note: "",
      }),
      rule({
        id: "buy",
        step: 3,
        when: { kind: "hit", numbers: [4] },
        action: { kind: "regress", target: "buy", number: 4 },
        note: "",
      }),
      rule({
        id: "hard",
        step: 3,
        when: { kind: "roll", numbers: [11] },
        action: { kind: "powerPress", target: "hard", number: 6 },
        note: "",
      }),
      rule({
        id: "pass",
        step: 3,
        when: { kind: "pointMade" },
        action: { kind: "press", target: "pass" },
        note: "",
      }),
      rule({
        id: "down",
        step: 3,
        when: { kind: "hit", numbers: [9] },
        action: { kind: "takeDown", target: "come" },
        note: "",
      }),
      rule({
        id: "up",
        step: 3,
        when: { kind: "hit", numbers: [5] },
        action: { kind: "putUp", target: "place", number: 5 },
        note: "",
      }),
      rule({
        id: "less",
        step: 3,
        when: { kind: "hit", numbers: [6] },
        action: { kind: "decrease", target: "place", number: 6 },
        note: "",
      }),
    ],
  });

  const started = play(custom, [roll(8)]);
  assert.equal(started.puck.on && started.puck.point, 8);
  assert.equal(started.bets.field, 10);
  assert.equal(started.bets.buy?.[4], 20);
  assert.equal(started.bets.place[6], 24);
  assert.equal(started.bets.hard?.[6], 5);
  assert.equal(started.bets.come, 10);

  const pressedField = play(custom, [roll(8), roll(2)]);
  assert.equal(pressedField.bets.field, 20);

  const regressed = play(custom, [roll(8), roll(4)]);
  assert.equal(regressed.bets.buy?.[4], 10);

  const powered = play(custom, [roll(8), roll(11)]);
  assert.equal(powered.bets.hard?.[6], 15);

  const made = play(custom, [roll(8), roll(8)]);
  assert.equal(made.puck.on, false);
  assert.equal(made.bets.pass, 20);

  const down = play(custom, [roll(8), roll(9)]);
  assert.equal(down.bets.come ?? 0, 0);

  const put = play(custom, [roll(8), roll(5)]);
  assert.equal(put.bets.place[5], 10);

  const less = play(custom, [roll(9), roll(6)]);
  assert.equal(less.bets.place[6], 12);

  const resetPlan = plan({
    id: "custom-reset",
    name: "Reset",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6 })],
    rules: [
      {
        id: "r",
        when: { kind: "hit", numbers: [5] },
        action: { kind: "reset", target: "all" },
        note: "",
      },
    ],
  });
  let bets = seedBets(resetPlan.id, table, resetPlan, true);
  bets = { ...bets, place: { ...bets.place, 6: 36 } };
  const settled = settle(bets, { on: true, point: 4 }, roll(5), table, false);
  const stepped = betsAfterRoll(
    resetPlan.id,
    settled.bets,
    table,
    { on: true, point: 4 },
    settled.call,
    roll(5),
    {},
    resetPlan,
    undefined,
    bets,
  );
  assert.equal(stepped.bets.place[6], 12);
});

test("custom odds amounts place, pay true odds, count as working, and undo", () => {
  const custom = plan({
    id: "custom-odds-amt",
    name: "Custom odds",
    comeout: [
      bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 }),
    ],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: true, oddsDollars: 15 })],
  });

  const point = play(custom, [roll(6)]);
  assert.equal(point.bets.pass, 10);
  assert.equal(point.bets.passOdds, 20);
  assert.equal(workingAmount(point.bets), 10 + 20 + 10);

  const traveled = play(custom, [roll(6), roll(8)]);
  assert.equal(traveled.bets.comeOn[8], 10);
  assert.equal(traveled.bets.comeOddsOn[8], 15);
  assert.equal(workingAmount(traveled.bets), 10 + 20 + 10 + 15 + 10);

  const made = play(custom, [roll(6), roll(6)]);
  assert.equal(passOddsPays(6, 20), 24);
  assert.equal(made.lastNet, 10 + 24);
  assert.equal(made.bets.passOdds, 0);

  const comePaid = play(custom, [roll(6), roll(8), roll(8)]);
  assert.equal(comePaid.lastNet, 10 + passOddsPays(8, 15));

  const undone = play(custom, [roll(6)]);
  assert.equal(undone.bets.passOdds, 20);
  assert.equal(undone.bets.come, 10);
  assert.equal(undone.pnl, point.pnl);
});

test("don't pass custom odds use the chosen lay amount", () => {
  const custom = plan({
    id: "custom-dont-odds",
    name: "Don't custom odds",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: true, oddsDollars: 30 })],
  });
  const point = play(custom, [roll(6)]);
  assert.equal(point.bets.dont, 10);
  assert.equal(point.bets.dontOdds, 30);
  assert.equal(workingAmount(point.bets), 40);

  const seven = play(custom, [roll(6), roll(7)]);
  assert.equal(dontOddsPays(6, 30), 25);
  assert.equal(seven.lastNet, 10 + 25);

  const undone = play(custom, [roll(6)]);
  assert.equal(undone.bets.dontOdds, 30);
});

test("odds false places none, odds true without a dollar amount still takes max", () => {
  const none = plan({
    id: "custom-no-odds",
    name: "No odds",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: false })],
  });
  const point = play(none, [roll(6)]);
  assert.equal(point.bets.passOdds, 0);
  const traveled = play(none, [roll(6), roll(8)]);
  assert.equal(traveled.bets.comeOn[8], 10);
  assert.equal(traveled.bets.comeOddsOn[8] ?? 0, 0);

  const max = plan({
    id: "custom-max-odds",
    name: "Max odds",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true })],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: true })],
  });
  const maxPoint = play(max, [roll(6)]);
  assert.equal(maxPoint.bets.passOdds, 50);
  const maxCome = play(max, [roll(6), roll(8)]);
  assert.equal(maxCome.bets.comeOddsOn[8], 50);

  const builtin = replayTable({ strategyId: "pass-odds", table, rolls: [roll(6)] });
  assert.equal(builtin.bets.passOdds, 50);
});

test("custom odds cap at table max and remaining bankroll", () => {
  const over = plan({
    id: "custom-over-odds",
    name: "Over max",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 80 })],
  });
  const capped = play(over, [roll(6)]);
  assert.equal(capped.bets.passOdds, 50);

  const tight = plan({
    id: "custom-tight-odds",
    name: "Tight bank",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
  });
  const short = replayTable({
    strategyId: tight.id,
    table,
    rolls: [roll(6)],
    customs: [tight],
    buyIn: 25,
  });
  assert.equal(short.bets.pass, 10);
  assert.equal(short.bets.passOdds, 15);
  assert.equal(workingAmount(short.bets), 25);
});

test("by-point odds follow the matching pair and skip a blank pair", () => {
  const dont = plan({
    id: "custom-dont-by-point",
    name: "Don't by point",
    comeout: [
      bet({
        kind: "dont",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 40, "5/9": 30 },
      }),
    ],
  });
  const on4 = play(dont, [roll(4)]);
  assert.equal(on4.bets.dont, 10);
  assert.equal(on4.bets.dontOdds, 40);
  assert.equal(workingAmount(on4.bets), 50);

  const on5 = play(dont, [roll(5)]);
  assert.equal(on5.bets.dontOdds, 30);

  const on6 = play(dont, [roll(6)]);
  assert.equal(on6.bets.dontOdds, 0);
  assert.equal(workingAmount(on6.bets), 10);

  const pass = plan({
    id: "custom-pass-by-point",
    name: "Pass by point",
    comeout: [
      bet({
        kind: "pass",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 20, "5/9": 30 },
      }),
    ],
  });
  assert.equal(play(pass, [roll(10)]).bets.passOdds, 20);
  assert.equal(play(pass, [roll(9)]).bets.passOdds, 30);
  assert.equal(play(pass, [roll(8)]).bets.passOdds, 0);
});

test("don't pass by-point lay odds pay true 1:2, 2:3, and 5:6", () => {
  const custom = plan({
    id: "custom-dont-lay-pays",
    name: "Don't lay pays",
    comeout: [
      bet({
        kind: "dont",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 40, "5/9": 30, "6/8": 24 },
      }),
    ],
  });
  assert.equal(dontOddsPays(4, 40), 20);
  assert.equal(dontOddsPays(5, 30), 20);
  assert.equal(dontOddsPays(6, 24), 20);
  assert.equal(maxOddsAmount(10, 4, table, true), 60);
  assert.equal(maxOddsAmount(10, 4, table, false), 30);

  const seven4 = play(custom, [roll(4), roll(7)]);
  assert.equal(seven4.lastNet, 10 + 20);
  const seven5 = play(custom, [roll(5), roll(7)]);
  assert.equal(seven5.lastNet, 10 + 20);
  const seven6 = play(custom, [roll(6), roll(7)]);
  assert.equal(seven6.lastNet, 10 + 20);

  const made4 = play(custom, [roll(4), roll(4)]);
  assert.equal(made4.lastNet, -10 - 40);
});

test("traveled come odds use that come bet's own point pair", () => {
  const custom = plan({
    id: "custom-come-by-point",
    name: "Come by point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [
      bet({
        kind: "come",
        phase: "point",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 20, "6/8": 24 },
      }),
    ],
  });
  const traveled8 = play(custom, [roll(6), roll(8)]);
  assert.equal(traveled8.bets.comeOn[8], 10);
  assert.equal(traveled8.bets.comeOddsOn[8], 24);

  const traveled5 = play(custom, [roll(6), roll(5)]);
  assert.equal(traveled5.bets.comeOn[5], 10);
  assert.equal(traveled5.bets.comeOddsOn[5] ?? 0, 0);

  const traveled4 = play(custom, [roll(6), roll(4)]);
  assert.equal(traveled4.bets.comeOddsOn[4], 20);

  const paid = play(custom, [roll(6), roll(8), roll(8)]);
  assert.equal(paid.lastNet, 10 + passOddsPays(8, 24));
});

test("by-point odds cap at table max and remaining bankroll, and undo cleanly", () => {
  const over = plan({
    id: "custom-dont-over-by-point",
    name: "Don't over max",
    comeout: [
      bet({
        kind: "dont",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 80 },
      }),
    ],
  });
  assert.equal(play(over, [roll(4)]).bets.dontOdds, 60);

  const tight = plan({
    id: "custom-pass-tight-by-point",
    name: "Tight by point",
    comeout: [
      bet({
        kind: "pass",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 20 },
      }),
    ],
  });
  const short = replayTable({
    strategyId: tight.id,
    table,
    rolls: [roll(4)],
    customs: [tight],
    buyIn: 25,
  });
  assert.equal(short.bets.passOdds, 15);

  const undone = play(over, [roll(4)]);
  assert.equal(undone.bets.dontOdds, 60);
  const back = play(over, []);
  assert.equal(back.bets.dontOdds, 0);
  assert.equal(back.bets.dont, 10);
});

test("saved by-point odds reload for edit, and flat or boolean odds stay compatible", () => {
  const saved = plan({
    id: "custom-edit-by-point",
    name: "Edit by point",
    comeout: [
      bet({
        kind: "dont",
        phase: "comeout",
        dollars: 10,
        odds: true,
        oddsByPoint: { "4/10": 40, "5/9": 30 },
      }),
    ],
  });
  const draft = draftFromCustom(saved);
  assert.deepEqual(draft.comeout[0]?.oddsByPoint, { "4/10": 40, "5/9": 30 });
  const migrated = migrateCustom(saved);
  assert.deepEqual(migrated.comeout[0]?.oddsByPoint, { "4/10": 40, "5/9": 30 });

  assert.equal(
    oddsStake({ kind: "pass", odds: true, oddsDollars: 20 }, 10, 6, table),
    20,
  );
  assert.equal(oddsStake({ kind: "pass", odds: true }, 10, 6, table), 50);
  assert.equal(oddsStake({ kind: "pass", odds: false }, 10, 6, table), 0);
  assert.equal(
    oddsStake({ kind: "dont", odds: true, oddsByPoint: { "4/10": 40 } }, 10, 4, table),
    40,
  );
  assert.equal(
    oddsStake({ kind: "dont", odds: true, oddsByPoint: { "4/10": 40 } }, 10, 6, table),
    0,
  );
});

test("onPoints places a point bet only on the named points, and Any stays compatible", () => {
  const custom = plan({
    id: "custom-on-points",
    name: "Point filter",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true })],
    point: [
      bet({ kind: "place", phase: "point", number: 8, dollars: 12, onPoints: [6] }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "buy", phase: "point", number: 4, dollars: 25, onPoints: [4, 10] }),
      bet({ kind: "lay", phase: "point", number: 5, dollars: 20, onPoints: [8] }),
      bet({ kind: "field", phase: "point", dollars: 10, onPoints: [6] }),
      bet({ kind: "come", phase: "point", dollars: 10, odds: false, onPoints: [6] }),
      bet({ kind: "hard", phase: "point", number: 8, dollars: 5, odds: false, onPoints: [6] }),
    ],
  });

  const comeout = seedBets(custom.id, table, custom, false);
  assert.equal(comeout.place[8] ?? 0, 0);
  assert.equal(comeout.field, 0);
  assert.equal(comeout.come ?? 0, 0);

  const on6 = play(custom, [roll(6)]);
  assert.equal(on6.puck.on && on6.puck.point, 6);
  assert.equal(on6.bets.place[8], 12);
  assert.equal(on6.bets.place[6], 12);
  assert.equal(on6.bets.buy?.[4] ?? 0, 0);
  assert.equal(on6.bets.lay?.[5] ?? 0, 0);
  assert.equal(on6.bets.field, 10);
  assert.equal(on6.bets.come, 10);
  assert.equal(on6.bets.hard?.[8], 5);
  assert.equal(workingAmount(on6.bets), 10 + 50 + 12 + 12 + 10 + 10 + 5);

  const on8 = play(custom, [roll(8)]);
  assert.equal(on8.bets.place[8] ?? 0, 0);
  assert.equal(on8.bets.place[6], 12);
  assert.equal(on8.bets.lay?.[5], 20);
  assert.equal(on8.bets.field, 0);
  assert.equal(on8.bets.come ?? 0, 0);
  assert.equal(on8.bets.hard?.[8] ?? 0, 0);
  assert.equal(workingAmount(on8.bets), 10 + 50 + 12 + 20);

  const on4 = play(custom, [roll(4)]);
  assert.equal(on4.bets.buy?.[4], 25);
  assert.equal(on4.bets.place[8] ?? 0, 0);

  const opened = seedBets(custom.id, table, custom, true, 6);
  assert.equal(opened.place[8], 12);
  assert.equal(opened.field, 10);
  assert.equal(opened.come, 10);

  const paid = play(custom, [roll(6), roll(8)]);
  assert.equal(paid.lastNet, 4);
  assert.equal(paid.bets.place[8], 12);
  assert.equal(paid.bets.field, 10);

  const skipped = play(custom, [roll(5), roll(8)]);
  assert.equal(skipped.bets.place[8] ?? 0, 0);
  assert.equal(skipped.lastNet, 0);

  const undone = play(custom, [roll(6)]);
  assert.equal(undone.bets.place[8], 12);
  assert.equal(undone.bets.come, 10);
  assert.equal(undone.pnl, on6.pnl);

  const any = plan({
    id: "custom-any-point",
    name: "Any point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 8, dollars: 12 })],
  });
  assert.equal(play(any, [roll(5)]).bets.place[8], 12);
  const draft = draftFromCustom(custom);
  assert.deepEqual(draft.point.find((b) => b.kind === "place" && b.number === 8)?.onPoints, [6]);
  assert.equal(draft.point.find((b) => b.kind === "place" && b.number === 6)?.onPoints, undefined);
  assert.deepEqual(migrateCustom(custom).point.find((b) => b.number === 4)?.onPoints, [4, 10]);
});

test("onlyOnPoints fires a rule on a matching point and skips other points and the come-out", () => {
  const custom = plan({
    id: "custom-only-on-points",
    name: "Scoped press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 8, dollars: 12 })],
    rules: [
      {
        id: "press-8",
        when: { kind: "hit", numbers: [8], onlyOnPoints: [6] },
        action: { kind: "press", target: "place", number: 8 },
        note: "",
      },
    ],
  });

  const comeout = play(custom, [pair(5, 6)]);
  assert.equal(comeout.puck.on, false);
  assert.equal(comeout.bets.place[8] ?? 0, 0);

  const matched = play(custom, [roll(6), pair(3, 5)]);
  assert.equal(matched.bets.place[8], 24);
  assert.equal(matched.lastNet, 14);

  const skipped = play(custom, [roll(5), pair(3, 5)]);
  assert.equal(skipped.puck.on && skipped.puck.point, 5);
  assert.equal(skipped.bets.place[8], 12);

  const undone = play(custom, [roll(6)]);
  assert.equal(undone.bets.place[8], 12);
});

test("putUp uses explicit dollars or table min, and onlyOnPoints can put the bet up", () => {
  const named = plan({
    id: "custom-putup-dollars",
    name: "Put up named",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "up",
        when: { kind: "pointOn", onlyOnPoints: [4, 10] },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
        note: "",
      },
    ],
  });
  const on4 = play(named, [roll(4)]);
  assert.equal(on4.bets.place[6], 12);
  assert.equal(workingAmount(on4.bets), 10 + 30 + 12);

  const on5 = play(named, [roll(5)]);
  assert.equal(on5.bets.place[6] ?? 0, 0);

  const blank = plan({
    id: "custom-putup-min",
    name: "Put up min",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "up",
        when: { kind: "pointOn", onlyOnPoints: [5] },
        action: { kind: "putUp", target: "place", number: 9 },
        note: "",
      },
    ],
  });
  assert.equal(play(blank, [roll(5)]).bets.place[9], 10);
  assert.equal(play(blank, [roll(6)]).bets.place[9] ?? 0, 0);

  const tight = replayTable({
    strategyId: named.id,
    table,
    rolls: [roll(4)],
    customs: [named],
    buyIn: 45,
  });
  assert.equal(tight.bets.pass, 10);
  assert.equal(tight.bets.passOdds, 30);
  assert.equal(tight.bets.place[6], 5);
  assert.equal(workingAmount(tight.bets), 45);
});

test("ruleLine shows onlyOnPoints and putUp dollars", () => {
  assert.equal(
    ruleLine({
      id: "a",
      when: { kind: "hit", numbers: [8], onlyOnPoints: [6] },
      action: { kind: "press", target: "place", number: 8 },
      note: "",
    }),
    "If 8 hits while point is 6 → Press Place 8",
  );
  assert.equal(
    ruleLine({
      id: "b",
      when: { kind: "pointOn", onlyOnPoints: [4, 10] },
      action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
      note: "",
    }),
    "If point is 4 or 10 → Put up Place 6 $12",
  );
  assert.equal(
    ruleLine({
      id: "c",
      when: { kind: "pointOn" },
      action: { kind: "putUp", target: "hard", number: 8 },
      note: "",
    }),
    "While the point is on → Put up Hard 8",
  );
});

test("Three Point Molly still caps a later put-up by remaining bankroll", () => {
  const custom = plan({
    id: "custom-molly-putup-cap",
    name: "Three Point Molly",
    instructions: ["Three point molly"],
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true })],
    point: [bet({ kind: "come", phase: "point", dollars: 10, odds: true })],
    rules: [
      {
        id: "field-up",
        when: { kind: "roll", numbers: [8] },
        action: { kind: "putUp", target: "field", dollars: 40 },
        note: "",
      },
    ],
  });
  const before = replayTable({
    strategyId: custom.id,
    table,
    rolls: [roll(6), roll(4), roll(5)],
    customs: [custom],
    buyIn: 60,
  });
  assert.equal(before.bets.come, 0);
  assert.equal(before.bets.comeOn[4], 10);
  assert.equal(before.bets.comeOn[5], 10);

  const played = replayTable({
    strategyId: custom.id,
    table,
    rolls: [roll(6), roll(4), roll(5), roll(8)],
    customs: [custom],
    buyIn: 60,
  });
  const pocket = Math.max(0, 60 + played.pnl - workingAmount(before.bets));
  assert.equal(played.bets.come, 0);
  assert.equal(played.bets.comeOn[4], 10);
  assert.equal(played.bets.comeOn[5], 10);
  assert.ok((played.bets.field ?? 0) <= pocket);
  assert.ok((played.bets.field ?? 0) < 40);
  assert.equal(played.bets.field ?? 0, Math.min(40, pocket));
});

test("legacy single-bet putUp still places the named wager", () => {
  const custom = plan({
    id: "custom-putup-legacy",
    name: "Legacy put up",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "up",
        when: { kind: "pointOn" },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(8), roll(9)]);
  assert.equal(played.bets.place[6], 12);
});

test("multi-bet putUp places every listed bet with its own dollars", () => {
  const custom = plan({
    id: "custom-putup-multi",
    name: "Multi put up",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "up",
        when: { kind: "pointOn" },
        action: {
          kind: "putUp",
          target: "place",
          number: 6,
          dollars: 12,
          bets: [
            { target: "place", number: 6, dollars: 12 },
            { target: "place", number: 8, dollars: 18 },
            { target: "field", dollars: 15 },
            { kind: "come" },
          ],
        },
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(5), roll(9)]);
  assert.equal(played.bets.place[6], 12);
  assert.equal(played.bets.place[8], 18);
  assert.equal(played.bets.field, 15);
  assert.equal(played.bets.come, 10);
});

test("empty putUp bets array does not fall back to a leftover target", () => {
  const custom = plan({
    id: "custom-putup-empty",
    name: "Empty put up",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "up",
        when: { kind: "pointOn" },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12, bets: [] },
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(8)]);
  assert.equal(played.bets.place[6] ?? 0, 0);
});

test("multi-number press, take down, decrease, regress, and power press hit every listed box", () => {
  const custom = plan({
    id: "custom-multi-numbers",
    name: "Inside numbers",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 5, dollars: 10 }),
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
      bet({ kind: "buy", phase: "point", number: 4, dollars: 10 }),
      bet({ kind: "buy", phase: "point", number: 10, dollars: 10 }),
      bet({ kind: "lay", phase: "point", number: 9, dollars: 10 }),
      bet({ kind: "hard", phase: "point", number: 6, dollars: 5, odds: false }),
      bet({ kind: "hard", phase: "point", number: 8, dollars: 5, odds: false }),
    ],
    rules: [
      {
        id: "press",
        step: 3,
        when: { kind: "roll", numbers: [2] },
        action: { kind: "press", target: "place", number: 5, numbers: [5, 6, 8] },
        note: "",
      },
      {
        id: "power",
        step: 3,
        when: { kind: "roll", numbers: [3] },
        action: { kind: "powerPress", target: "hard", number: 6, numbers: [6, 8] },
        note: "",
      },
      {
        id: "less",
        step: 3,
        when: { kind: "roll", numbers: [11] },
        action: { kind: "decrease", target: "place", number: 6, numbers: [6, 8] },
        note: "",
      },
      {
        id: "min",
        step: 3,
        when: { kind: "roll", numbers: [12] },
        action: { kind: "regress", target: "buy", number: 4, numbers: [4, 10] },
        note: "",
      },
      {
        id: "down",
        step: 3,
        when: { kind: "roll", numbers: [9] },
        action: { kind: "takeDown", target: "place", number: 5, numbers: [5, 6] },
        note: "",
      },
    ],
  });

  const started = play(custom, [roll(8)]);
  assert.equal(started.bets.place[5], 10);
  assert.equal(started.bets.place[6], 12);
  assert.equal(started.bets.place[8], 12);

  const pressed = play(custom, [roll(8), roll(2)]);
  assert.equal(pressed.bets.place[5], 20);
  assert.equal(pressed.bets.place[6], 24);
  assert.equal(pressed.bets.place[8], 24);

  const powered = play(custom, [roll(8), roll(3)]);
  assert.equal(powered.bets.hard?.[6], 15);
  assert.equal(powered.bets.hard?.[8], 15);

  const less = play(custom, [roll(8), roll(2), roll(11)]);
  assert.equal(less.bets.place[6], 12);
  assert.equal(less.bets.place[8], 12);

  const bumped = play(custom, [roll(8), roll(3)]);
  assert.ok((bumped.bets.buy?.[4] ?? 0) >= 10);
  const regressed = play(custom, [roll(8), roll(12)]);
  assert.equal(regressed.bets.buy?.[4], 10);
  assert.equal(regressed.bets.buy?.[10], 10);

  const down = play(custom, [roll(8), roll(9)]);
  assert.equal(down.bets.place[5] ?? 0, 0);
  assert.equal(down.bets.place[6] ?? 0, 0);
  assert.equal(down.bets.place[8], 12);
});

test("legacy collect, off, and working stay no-ops even with several numbers", () => {
  const custom = plan({
    id: "custom-legacy-noop",
    name: "Legacy no-op",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "collect",
        step: 3,
        when: { kind: "roll", numbers: [2] },
        action: { kind: "sameBet", target: "place", number: 6, numbers: [6, 8] },
        note: "",
      },
      {
        id: "off",
        step: 3,
        when: { kind: "roll", numbers: [3] },
        action: { kind: "off", target: "place", number: 6, numbers: [6, 8] },
        note: "",
      },
      {
        id: "working",
        step: 3,
        when: { kind: "roll", numbers: [11] },
        action: { kind: "working", target: "place", number: 6, numbers: [6, 8] },
        note: "",
      },
    ],
  });
  const collected = play(custom, [roll(8), roll(2)]);
  assert.equal(collected.bets.place[6], 12);
  assert.equal(collected.bets.place[8], 12);
  const markedOff = play(custom, [roll(8), roll(3)]);
  assert.equal(markedOff.bets.place[6], 12);
  const markedWorking = play(custom, [roll(8), roll(11)]);
  assert.equal(markedWorking.bets.place[8], 12);
});

test("ruleLine lists mixed putUp bets and multi-number press targets", () => {
  assert.equal(
    ruleLine({
      id: "multi-up",
      when: { kind: "pointOn" },
      action: {
        kind: "putUp",
        target: "place",
        bets: [
          { target: "place", number: 6, dollars: 12 },
          { target: "place", number: 8, dollars: 18 },
        ],
      },
      note: "",
    }),
    "While the point is on → Put up Place 6 $12, Place 8 $18",
  );
  assert.equal(
    ruleLine({
      id: "multi-press",
      when: { kind: "hit", numbers: [6] },
      action: { kind: "press", target: "place", number: 5, numbers: [5, 6, 8] },
      note: "",
    }),
    "If 6 hits → Press Place 5 and 6 and 8",
  );
});

test("WHEN_OPTIONS hides come-out and point-phase triggers kept for saved rules", () => {
  const offered = WHEN_OPTIONS.map((o) => o.id);
  const legacy = LEGACY_WHEN_OPTIONS.map((o) => o.id);
  assert.deepEqual(offered, ["hit", "hitsCount", "lose", "roll", "sevenOut"]);
  assert.deepEqual(legacy, ["comeout", "pointSet", "pointOn", "pointMade"]);
  for (const id of legacy) {
    assert.equal(offered.includes(id), false);
  }
  assert.equal(WHEN_OPTIONS[0]?.label, "If a number hits");
  assert.equal(LEGACY_WHEN_OPTIONS.find((o) => o.id === "comeout")?.label, "On come out");
  assert.equal(LEGACY_WHEN_OPTIONS.find((o) => o.id === "pointSet")?.label, "When the point is set");
  assert.equal(LEGACY_WHEN_OPTIONS.find((o) => o.id === "pointOn")?.label, "While the point is on");
  assert.equal(LEGACY_WHEN_OPTIONS.find((o) => o.id === "pointMade")?.label, "When the point is made");
});

test("legacy when kinds still resolve labels and execute", () => {
  assert.equal(whenLabel({ kind: "comeout" }), "On come out");
  assert.equal(whenLabel({ kind: "pointSet" }), "When the point is set");
  assert.equal(whenLabel({ kind: "pointOn" }), "While the point is on");
  assert.equal(whenLabel({ kind: "pointMade" }), "When the point is made");

  const comeoutRule = plan({
    id: "custom-legacy-comeout",
    name: "Come-out press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "comeout",
        when: { kind: "comeout" },
        action: { kind: "press", target: "pass" },
        note: "",
      },
    ],
  });
  assert.equal(ruleLine(comeoutRule.rules[0]!), "On come out → Press Pass line");
  const comeoutPlayed = play(comeoutRule, [roll(6)]);
  assert.equal(comeoutPlayed.puck.on && comeoutPlayed.puck.point, 6);
  assert.equal(comeoutPlayed.bets.pass, 20);

  const pointSetRule = plan({
    id: "custom-legacy-point-set",
    name: "Point set press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "pointSet",
        when: { kind: "pointSet" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  assert.equal(ruleLine(pointSetRule.rules[0]!), "When the point is set → Press Place 6");
  const pointSetPlayed = play(pointSetRule, [roll(6)]);
  assert.equal(pointSetPlayed.puck.on && pointSetPlayed.puck.point, 6);
  assert.equal(pointSetPlayed.bets.place[6], 24);

  const pointOnRule = plan({
    id: "custom-legacy-point-on",
    name: "Point on put up",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "pointOn",
        when: { kind: "pointOn" },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
        note: "",
      },
    ],
  });
  assert.equal(ruleLine(pointOnRule.rules[0]!), "While the point is on → Put up Place 6 $12");
  const pointOnPlayed = play(pointOnRule, [roll(8), roll(9)]);
  assert.equal(pointOnPlayed.bets.place[6], 12);

  const pointMadeRule = plan({
    id: "custom-legacy-point-made",
    name: "Point made press",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
    rules: [
      {
        id: "pointMade",
        when: { kind: "pointMade" },
        action: { kind: "press", target: "pass" },
        note: "",
      },
    ],
  });
  assert.equal(ruleLine(pointMadeRule.rules[0]!), "When the point is made → Press Pass line");
  const pointMadePlayed = play(pointMadeRule, [roll(6), roll(6)]);
  assert.equal(pointMadePlayed.puck.on, false);
  assert.equal(pointMadePlayed.bets.pass, 20);
});

test("multi-Do rules run every action in order", () => {
  const custom = plan({
    id: "custom-multi-do-order",
    name: "Press then take down",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "order",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6 },
        actions: [
          { kind: "press", target: "place", number: 6 },
          { kind: "takeDown", target: "place", number: 6 },
        ],
        note: "",
      },
    ],
  });
  const played = play(custom, [roll(8), roll(6)]);
  assert.equal(played.bets.place[6] ?? 0, 0);
});

test("take down frees bankroll for the next Put up in the same rule", () => {
  const custom = plan({
    id: "custom-multi-do-bankroll",
    name: "Take down then put up",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "swap",
        when: { kind: "pointOn" },
        action: { kind: "takeDown", target: "place", number: 6 },
        actions: [
          { kind: "takeDown", target: "place", number: 6 },
          { kind: "putUp", target: "place", number: 8, dollars: 12 },
        ],
        note: "",
      },
    ],
  });
  const onlyPut = plan({
    ...custom,
    id: "custom-put-only",
    rules: [
      {
        id: "up",
        when: { kind: "pointOn" },
        action: { kind: "putUp", target: "place", number: 8, dollars: 12 },
        note: "",
      },
    ],
  });
  const capped = replayTable({
    strategyId: onlyPut.id,
    table,
    rolls: [roll(8), roll(9)],
    customs: [onlyPut],
    buyIn: 30,
  });
  assert.ok((capped.bets.place[8] ?? 0) < 12);

  const swapped = replayTable({
    strategyId: custom.id,
    table,
    rolls: [roll(8), roll(9)],
    customs: [custom],
    buyIn: 30,
  });
  assert.equal(swapped.bets.place[6] ?? 0, 0);
  assert.equal(swapped.bets.place[8], 12);
});

test("ruleLine joins multi-Do actions", () => {
  assert.equal(
    ruleLine({
      id: "multi-do-line",
      when: { kind: "hitsCount", numbers: [6], hits: 2 },
      action: { kind: "takeDown", target: "place", number: 6 },
      actions: [
        { kind: "takeDown", target: "place", number: 6 },
        { kind: "putUp", target: "place", number: 8, dollars: 12 },
      ],
      note: "",
    }),
    "If any of 6 hits twice total → Take down Place 6 + Put up Place 8 $12",
  );
});

/**
 * Missing hitsMode acts as total: shared count, fire once on the Nth hit, then reset.
 * Missing hitsCountOnly still counts only rolls a working bet covers.
 */
test("legacy hitsCount sums selected numbers and fires once on the Nth hit", () => {
  const custom = plan({
    id: "custom-hits-legacy",
    name: "Legacy hits",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "press-hits",
        when: { kind: "hitsCount", numbers: [6, 8], hits: 2 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });

  assert.equal(whenLabel(custom.rules[0]!.when), "If any of 6, 8 hits twice total");
  assert.equal(
    hitsModeHelper(custom.rules[0]!.when),
    "Any mix of 6, 8 counts toward 2 total hits",
  );

  const afterPoint = play(custom, [roll(5)]);
  assert.equal(afterPoint.puck.on && afterPoint.puck.point, 5);
  assert.equal(afterPoint.bets.place[6], 12);
  assert.equal(afterPoint.hits.activeStep, 3);
  assert.equal(afterPoint.hits[6] ?? 0, 0);
  assert.equal(afterPoint.hits[8] ?? 0, 0);

  const firstSix = play(custom, [roll(5), roll(6)]);
  assert.equal(firstSix.hits[6], 1);
  assert.equal(firstSix.bets.place[6], 12);

  const mixed = play(custom, [roll(5), roll(6), roll(8)]);
  assert.equal(mixed.hits[6], 1);
  assert.equal(mixed.hits[8], 1);
  assert.equal(mixed.bets.place[6], 24);

  const again = play(custom, [roll(5), roll(6), roll(8), roll(6)]);
  assert.equal(again.hits[6], 2);
  assert.equal(again.bets.place[6], 24);

  const secondCycle = play(custom, [roll(5), roll(6), roll(8), roll(6), roll(8)]);
  assert.equal(secondCycle.hits[8], 2);
  assert.equal(secondCycle.bets.place[6], 36);

  const seven = play(custom, [roll(5), roll(6), roll(8), roll(7)]);
  assert.equal(seven.puck.on, false);
  assert.deepEqual(seven.hits, {});

  const afterReset = play(custom, [roll(5), roll(6), roll(8), roll(7), roll(4), roll(6)]);
  assert.equal(afterReset.hits[6], 1);
  assert.equal(afterReset.bets.place[6], 12);
});

test("legacy hitsCount counts picked 2, 3, 11, and 12 while the point is on", () => {
  const custom = plan({
    id: "custom-hits-legacy-owner",
    name: "Owner numbers",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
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
        id: "press-any",
        when: { kind: "hitsCount", numbers: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12], hits: 4, hitsCountOnly: "any" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });

  assert.equal(
    whenLabel(custom.rules[0]!.when),
    "If any of 2, 3, 4, 5, 6, 8, 9, 10, 11, 12 hits 4 times total (any picked number)",
  );

  const comeoutYo = play(custom, [roll(11)]);
  assert.equal(comeoutYo.puck.on, false);
  assert.equal(comeoutYo.hits.pointHits?.[11], undefined);

  const craps = play(custom, [roll(5), roll(2), roll(3), roll(11), roll(12)]);
  assert.equal(craps.bets.place[6], 24);
  assert.equal((craps.hits as Record<number, number | undefined>)[2], undefined);
  assert.equal(craps.hits.pointHits?.[2], 1);
  assert.equal(craps.hits.pointHits?.[11], 1);

  const fifth = play(custom, [roll(5), roll(2), roll(3), roll(11), roll(12), roll(6)]);
  assert.equal(fifth.bets.place[6], 24);

  const eighth = play(custom, [roll(5), roll(2), roll(3), roll(11), roll(12), roll(6), roll(8), roll(4), roll(9)]);
  assert.equal(eighth.bets.place[6], 36);
});

test("a legacy hits rule fires once on the Nth hit, not the next, then again after N more", () => {
  const custom = plan({
    id: "custom-hits-legacy-once",
    name: "Legacy once",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "press-hits",
        when: { kind: "hitsCount", numbers: [6, 8], hits: 2 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  assert.equal(custom.rules[0]?.when.hitsMode, undefined);
  assert.equal(whenLabel(custom.rules[0]!.when), "If any of 6, 8 hits twice total");

  const nth = play(custom, [roll(5), roll(6), roll(8)]);
  assert.equal(nth.bets.place[6], 24);

  const next = play(custom, [roll(5), roll(6), roll(8), roll(6)]);
  assert.equal(next.hits[6], 2);
  assert.equal(next.bets.place[6], 24);

  const again = play(custom, [roll(5), roll(6), roll(8), roll(6), roll(8)]);
  assert.equal(again.bets.place[6], 36);
});

function acrossHitsPlan(
  id: string,
  hitsMode: "total" | "each" | undefined,
  hits: number,
): CustomStrategy {
  return plan({
    id,
    name: id,
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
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
        id: "press-hits",
        when: {
          kind: "hitsCount",
          numbers: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
          hits,
          hitsCountOnly: "any",
          ...(hitsMode ? { hitsMode } : {}),
        },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
}

test("total hitsMode fires on the Nth shared hit, then again after N more", () => {
  const custom = acrossHitsPlan("custom-hits-total", "total", 4);
  assert.equal(
    whenLabel(custom.rules[0]!.when),
    "If any of 2, 3, 4, 5, 6, 8, 9, 10, 11, 12 hits 4 times total (any picked number)",
  );
  assert.equal(
    hitsModeHelper(custom.rules[0]!.when),
    "Any mix of 2, 3, 4, 5, 6, 8, 9, 10, 11, 12 counts toward 4 total hits",
  );

  const third = play(custom, [roll(5), roll(6), roll(8), roll(4)]);
  assert.equal(third.bets.place[6], 12);

  const fourth = play(custom, [roll(5), roll(6), roll(8), roll(4), roll(9)]);
  assert.equal(fourth.bets.place[6], 24);

  const fifth = play(custom, [roll(5), roll(6), roll(8), roll(4), roll(9), roll(10)]);
  assert.equal(fifth.bets.place[6], 24);

  const eighth = play(custom, [roll(5), roll(6), roll(8), roll(4), roll(9), roll(10), roll(6), roll(8), roll(4)]);
  assert.equal(eighth.bets.place[6], 36);
});

test("each hitsMode fires only when one selected number reaches N", () => {
  const custom = acrossHitsPlan("custom-hits-each", "each", 4);
  assert.equal(
    whenLabel(custom.rules[0]!.when),
    "If 2 or 3 or 4 or 5 or 6 or 8 or 9 or 10 or 11 or 12 hits 4 times (each) (any picked number)",
  );
  assert.equal(hitsModeHelper(custom.rules[0]!.when), "Fires when one number hits 4 times by itself");

  const mixed = play(custom, [roll(5), roll(6), roll(8), roll(6), roll(8), roll(6), roll(8)]);
  assert.equal(mixed.bets.place[6], 12);

  const sixFour = play(custom, [roll(5), roll(6), roll(6), roll(6), roll(6)]);
  assert.equal(sixFour.bets.place[6], 24);

  const sixFive = play(custom, [roll(5), roll(6), roll(6), roll(6), roll(6), roll(6)]);
  assert.equal(sixFive.bets.place[6], 24);

  const eightAfterReset = play(custom, [
    roll(5),
    roll(6),
    roll(6),
    roll(6),
    roll(6),
    roll(8),
    roll(8),
    roll(8),
    roll(8),
  ]);
  assert.equal(eightAfterReset.bets.place[6], 36);
});

test("total and each hitsMode reset on seven-out", () => {
  const total = acrossHitsPlan("custom-hits-total-seven", "total", 4);
  const afterSeven = play(total, [roll(5), roll(6), roll(8), roll(4), roll(7), roll(9), roll(6), roll(8), roll(4)]);
  assert.equal(afterSeven.bets.place[6], 12);
  const fourthAfter = play(total, [
    roll(5),
    roll(6),
    roll(8),
    roll(4),
    roll(7),
    roll(9),
    roll(6),
    roll(8),
    roll(4),
    roll(10),
  ]);
  assert.equal(fourthAfter.bets.place[6], 24);

  const each = acrossHitsPlan("custom-hits-each-seven", "each", 4);
  const eachSeven = play(each, [roll(5), roll(6), roll(6), roll(6), roll(7), roll(9), roll(6), roll(6), roll(6)]);
  assert.equal(eachSeven.bets.place[6], 12);
  const eachFourth = play(each, [
    roll(5),
    roll(6),
    roll(6),
    roll(6),
    roll(7),
    roll(9),
    roll(6),
    roll(6),
    roll(6),
    roll(6),
  ]);
  assert.equal(eachFourth.bets.place[6], 24);
});

test("hitsMode survives save, edit, and draft reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Total hits",
      instructions: [],
      comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
      point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
      rules: [
        {
          id: "r-total",
          when: { kind: "hitsCount", numbers: [6, 8], hits: 4, hitsMode: "total" },
          action: { kind: "press", target: "place", number: 6 },
          note: "",
        },
      ],
    },
    undefined,
    51,
    "custom-hits-mode",
  );
  assert.equal(saved.saved.rules[0]?.when.hitsMode, "total");
  const draft = draftFromCustom(saved.saved);
  assert.equal(draft.rules[0]?.when.hitsMode, "total");

  const edited = writeCustom(
    saved.customs,
    {
      name: "Each hits",
      instructions: [],
      comeout: saved.saved.comeout,
      point: saved.saved.point,
      rules: [
        {
          ...saved.saved.rules[0]!,
          when: { ...saved.saved.rules[0]!.when, hitsMode: "each" },
        },
      ],
    },
    "custom-hits-mode",
  );
  assert.equal(edited.saved.rules[0]?.when.hitsMode, "each");
  assert.equal(migrateCustom(edited.saved).rules[0]?.when.hitsMode, "each");
  assert.equal(draftFromCustom(edited.saved).rules[0]?.when.hitsMode, "each");

  const legacy = migrateCustom({
    ...saved.saved,
    rules: [
      {
        id: "r-legacy",
        when: { kind: "hitsCount", numbers: [6, 8], hits: 2 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  assert.equal(legacy.rules[0]?.when.hitsMode, undefined);
});

test("total hitsMode counts a mix of 2, 11, 6, and 12 toward 4", () => {
  const custom = acrossHitsPlan("custom-hits-total-props", "total", 4);
  const third = play(custom, [roll(5), roll(2), roll(11), roll(6)]);
  assert.equal(third.bets.place[6], 12);
  assert.equal(third.hits[6], 1);
  assert.equal(third.hits.pointHits?.[2], 1);
  assert.equal(third.hits.pointHits?.[11], 1);
  assert.equal(third.hits.pointHits?.[6], 1);

  const fourth = play(custom, [roll(5), roll(2), roll(11), roll(6), roll(12)]);
  assert.equal(fourth.bets.place[6], 24);

  const fifth = play(custom, [roll(5), roll(2), roll(11), roll(6), roll(12), roll(2)]);
  assert.equal(fifth.bets.place[6], 24);
});

test("each hitsMode fires when 11 alone reaches N", () => {
  const custom = acrossHitsPlan("custom-hits-each-yo", "each", 2);
  const oneYo = play(custom, [roll(5), roll(11)]);
  assert.equal(oneYo.bets.place[6], 12);
  assert.equal(oneYo.hits.pointHits?.[11], 1);

  const twoYo = play(custom, [roll(5), roll(11), roll(11)]);
  assert.equal(twoYo.bets.place[6], 24);

  const mixed = play(custom, [roll(5), roll(11), roll(6), roll(2), roll(12)]);
  assert.equal(mixed.bets.place[6], 12);

  const thirdYo = play(custom, [roll(5), roll(11), roll(11), roll(11)]);
  assert.equal(thirdYo.bets.place[6], 24);
});

test("prop rolls do not change other hit triggers, targets, or the box hit map", () => {
  const hitRule = plan({
    id: "custom-hit-regression",
    name: "Hit six",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
    ],
    rules: [
      {
        id: "press-six",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "this" },
        note: "",
      },
    ],
  });

  const afterProps = play(hitRule, [roll(5), roll(2), roll(11), roll(12)]);
  assert.equal(afterProps.bets.place[6], 12);
  assert.equal(afterProps.hits[6], undefined);
  assert.equal(afterProps.hits[8], undefined);

  const sixHit = play(hitRule, [roll(5), roll(2), roll(11), roll(6)]);
  assert.equal(sixHit.bets.place[6], 24);
  assert.equal(sixHit.hits[6], 1);

  const comeoutNine = play(hitRule, [roll(9)]);
  assert.equal(comeoutNine.puck.on && comeoutNine.puck.point, 9);
  assert.equal(comeoutNine.bets.place[6], 12);
});

function idleNinePlan(id: string, hitsMode?: "total", hitsCountOnly?: "bet" | "any"): CustomStrategy {
  return plan({
    id,
    name: id,
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "count-nine",
        when: {
          kind: "hitsCount",
          numbers: [6, 9],
          hits: 2,
          ...(hitsMode ? { hitsMode } : {}),
          ...(hitsCountOnly ? { hitsCountOnly } : {}),
        },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
}

function assertNoNineBet(bets: { place: Partial<Record<number, number>>; buy?: Partial<Record<number, number>>; lay?: Partial<Record<number, number>> }) {
  assert.equal(bets.place[9] ?? 0, 0);
  assert.equal(bets.buy?.[9] ?? 0, 0);
  assert.equal(bets.lay?.[9] ?? 0, 0);
}

test("a picked 9 with no bet on the 9 adds to the total", () => {
  const custom = idleNinePlan("custom-idle-nine-total", "total", "any");
  const started = play(custom, [roll(5)]);
  assert.equal(started.puck.on && started.puck.point, 5);
  assertNoNineBet(started.bets);
  assert.equal(started.bets.place[6], 12);

  const oneNine = play(custom, [roll(5), roll(9)]);
  assertNoNineBet(oneNine.bets);
  assert.equal(oneNine.hits[9], undefined);
  assert.equal(oneNine.hits.pointHits?.[9], 1);
  assert.equal(oneNine.bets.place[6], 12);

  const twoNines = play(custom, [roll(5), roll(9), roll(9)]);
  assertNoNineBet(twoNines.bets);
  assert.equal(twoNines.hits[9], undefined);
  assert.equal(twoNines.hits.pointHits?.[9], 2);
  assert.equal(twoNines.bets.place[6], 24);

  const thirdNine = play(custom, [roll(5), roll(9), roll(9), roll(9)]);
  assert.equal(thirdNine.hits[9], undefined);
  assert.equal(thirdNine.bets.place[6], 24);
});

test("a legacy hitsCount rule ignores a picked 9 with no bet on the 9", () => {
  const custom = idleNinePlan("custom-idle-nine-legacy");
  assert.equal(custom.rules[0]?.when.hitsMode, undefined);
  assert.equal(custom.rules[0]?.when.hitsCountOnly, undefined);

  const started = play(custom, [roll(5)]);
  assertNoNineBet(started.bets);

  const twoNines = play(custom, [roll(5), roll(9), roll(9)]);
  assertNoNineBet(twoNines.bets);
  assert.equal(twoNines.hits[9], undefined);
  assert.equal(twoNines.hits.pointHits?.[9], 2);
  assert.equal(twoNines.hits.betHits?.[9], undefined);
  assert.equal(twoNines.bets.place[6], 12);

  const twoSixes = play(custom, [roll(5), roll(6), roll(6)]);
  assert.equal(twoSixes.bets.place[6], 24);
});

test("bet mode ignores a picked 9 with no bet and counts a working Place 9", () => {
  const noBet = idleNinePlan("custom-bet-no-nine", "total", "bet");
  const missed = play(noBet, [roll(5), roll(9), roll(9)]);
  assertNoNineBet(missed.bets);
  assert.equal(missed.hits.betHits?.[9], undefined);
  assert.equal(missed.bets.place[6], 12);

  const withNine = plan({
    id: "custom-bet-place-nine",
    name: "Place nine",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "place", phase: "point", number: 9, dollars: 10 }),
    ],
    rules: [
      {
        id: "count-nine",
        when: { kind: "hitsCount", numbers: [6, 9], hits: 2, hitsMode: "total", hitsCountOnly: "bet" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  const one = play(withNine, [roll(5), roll(9)]);
  assert.equal(one.bets.place[9], 10);
  assert.equal(one.hits[9], 1);
  assert.equal(one.hits.betHits?.[9], 1);
  assert.equal(one.bets.place[6], 12);
  const two = play(withNine, [roll(5), roll(9), roll(9)]);
  assert.equal(two.bets.place[6], 24);
});

test("bet mode counts 11 only when a working Field is up", () => {
  const bare = plan({
    id: "custom-bet-yo-bare",
    name: "Yo bare",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "yo",
        when: { kind: "hitsCount", numbers: [6, 11], hits: 2, hitsMode: "each", hitsCountOnly: "bet" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  assert.equal(play(bare, [roll(5), roll(11), roll(11)]).bets.place[6], 12);

  const field = plan({
    ...bare,
    id: "custom-bet-yo-field",
    point: [
      bet({ kind: "place", phase: "point", number: 6, dollars: 12 }),
      bet({ kind: "field", phase: "point", dollars: 10 }),
    ],
  });
  const one = play(field, [roll(5), roll(11)]);
  assert.equal(one.bets.field, 10);
  assert.equal(one.hits.betHits?.[11], 1);
  assert.equal(one.bets.place[6], 12);
  const two = play(field, [roll(5), roll(11), roll(11)]);
  assert.equal(two.bets.place[6], 24);
});

test("any mode counts a no-bet 9 for total and each", () => {
  const total = idleNinePlan("custom-any-nine-total", "total", "any");
  assert.equal(play(total, [roll(5), roll(9), roll(9)]).bets.place[6], 24);

  const each = plan({
    id: "custom-any-nine-each",
    name: "Each nine",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "nine",
        when: { kind: "hitsCount", numbers: [6, 9], hits: 2, hitsMode: "each", hitsCountOnly: "any" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  assert.equal(play(each, [roll(5), roll(9)]).bets.place[6], 12);
  assert.equal(play(each, [roll(5), roll(9), roll(9)]).bets.place[6], 24);
  assert.equal(play(each, [roll(5), roll(9), roll(6)]).bets.place[6], 12);
});

test("hitsCountOnly survives save and edit", () => {
  const saved = writeCustom(
    [],
    {
      name: "Bet numbers",
      instructions: [],
      comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10 })],
      point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
      rules: [
        {
          id: "r-only",
          when: { kind: "hitsCount", numbers: [6, 9], hits: 2, hitsMode: "total", hitsCountOnly: "bet" },
          action: { kind: "press", target: "place", number: 6 },
          note: "",
        },
      ],
    },
    undefined,
    71,
    "custom-hits-only",
  );
  assert.equal(saved.saved.rules[0]?.when.hitsCountOnly, "bet");
  assert.equal(draftFromCustom(saved.saved).rules[0]?.when.hitsCountOnly, "bet");
  const edited = writeCustom(
    saved.customs,
    {
      name: "Any numbers",
      instructions: [],
      comeout: saved.saved.comeout,
      point: saved.saved.point,
      rules: [
        {
          ...saved.saved.rules[0]!,
          when: { ...saved.saved.rules[0]!.when, hitsCountOnly: "any" },
        },
      ],
    },
    "custom-hits-only",
  );
  assert.equal(migrateCustom(edited.saved).rules[0]?.when.hitsCountOnly, "any");
});

function betModePlan(
  id: string,
  numbers: number[],
  hits: number,
  point: StartBet[],
): CustomStrategy {
  return plan({
    id,
    name: id,
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 }), ...point],
    rules: [
      {
        id: "count",
        when: { kind: "hitsCount", numbers, hits, hitsMode: "total", hitsCountOnly: "bet" },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
}

test("bet mode counts a Come bet already on 8 when 8 rolls", () => {
  const custom = betModePlan("custom-bet-come-on-8", [8], 1, [
    bet({ kind: "come", phase: "point", dollars: 10, odds: false }),
  ]);
  const traveled = play(custom, [roll(5), roll(8)]);
  assert.equal(traveled.bets.comeOn?.[8], 10);
  assert.equal(traveled.hits.betHits?.[8], undefined);
  assert.equal(traveled.bets.place[6], 12);

  const paid = play(custom, [roll(5), roll(8), roll(8)]);
  assert.equal(paid.hits.betHits?.[8], 1);
  assert.equal(paid.bets.place[6], 24);
});

test("bet mode counts a traveling Come when 11 rolls", () => {
  const custom = betModePlan("custom-bet-come-yo", [11], 1, [
    bet({ kind: "come", phase: "point", dollars: 10, odds: false }),
  ]);
  const started = play(custom, [roll(5)]);
  assert.equal(started.bets.come, 10);
  assert.equal(started.bets.field ?? 0, 0);

  const yo = play(custom, [roll(5), roll(11)]);
  assert.equal(yo.hits.betHits?.[11], 1);
  assert.equal(yo.bets.place[6], 24);
});

test("bet mode counts Lay 8 twice and presses Place 6 to $24", () => {
  const custom = betModePlan("custom-bet-lay-8", [8], 2, [
    bet({ kind: "lay", phase: "point", number: 8, dollars: 20 }),
  ]);
  let puck: { on: false } | { on: true; point: 4 | 5 | 6 | 8 | 9 | 10 } = { on: false };
  let bets = seedBets(custom.id, table, custom, false);
  let hits = {};
  const step = (total: Total) => {
    const before = bets;
    const settled = settle(bets, puck, roll(total), table, false);
    const stepped = betsAfterRoll(
      custom.id,
      settled.bets,
      table,
      puck,
      settled.call,
      roll(total),
      hits,
      custom,
      undefined,
      before,
    );
    bets = stepped.bets;
    hits = stepped.hits;
    puck = settled.call.puck;
  };

  step(5);
  assert.equal(bets.lay?.[8], 20);
  assert.equal(bets.place[6], 12);

  step(8);
  assert.equal(hits.betHits?.[8], 1);
  assert.equal(bets.place[6], 12);
  // A losing lay comes down. Put the lay back so the second 8 is also a working lay.
  bets = { ...bets, lay: { ...(bets.lay ?? {}), 8: 20 } };

  step(8);
  assert.equal(hits.betHits?.[8], 2);
  assert.equal(bets.place[6], 24);
});

test("bet mode does not count a traveling Come that lands on 9", () => {
  const custom = betModePlan("custom-bet-come-lands-9", [9], 1, [
    bet({ kind: "come", phase: "point", dollars: 10, odds: false }),
  ]);
  const started = play(custom, [roll(5)]);
  assert.equal(started.bets.come, 10);
  assert.equal(started.bets.comeOn?.[9] ?? 0, 0);
  assert.equal(started.bets.place[9] ?? 0, 0);

  const landed = play(custom, [roll(5), roll(9)]);
  assert.equal(landed.bets.comeOn?.[9], 10);
  assert.equal(landed.hits.betHits?.[9], undefined);
  assert.equal(landed.bets.place[6], 12);
});

test("bet mode counts Place, Buy, hard-way wins, Field, and a Come flat from the pre-settle layout", () => {
  const place = betModePlan("custom-bet-place-8", [8], 1, [
    bet({ kind: "place", phase: "point", number: 8, dollars: 12 }),
  ]);
  assert.equal(play(place, [roll(5), roll(8)]).hits.betHits?.[8], 1);

  const buy = betModePlan("custom-bet-buy-4", [4], 1, [
    bet({ kind: "buy", phase: "point", number: 4, dollars: 25 }),
  ]);
  assert.equal(play(buy, [roll(5), roll(4)]).hits.betHits?.[4], 1);

  const hard = betModePlan("custom-bet-hard-8", [8], 1, [
    bet({ kind: "hard", phase: "point", number: 8, dollars: 5, odds: false }),
  ]);
  const hardWin = play(hard, [roll(5), pair(4, 4)]);
  assert.equal(hardWin.hits.betHits?.[8], 1);
  const easyEight = play(hard, [roll(5), pair(3, 5)]);
  assert.equal(easyEight.hits.betHits?.[8], undefined);

  const field = betModePlan("custom-bet-field-props", [2, 3, 12], 1, [
    bet({ kind: "field", phase: "point", dollars: 10 }),
  ]);
  assert.equal(play(field, [roll(5), roll(2)]).hits.betHits?.[2], 1);
  assert.equal(play(field, [roll(5), roll(3)]).hits.betHits?.[3], 1);
  assert.equal(play(field, [roll(5), roll(12)]).hits.betHits?.[12], 1);
});
