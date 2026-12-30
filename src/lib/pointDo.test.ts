import assert from "node:assert/strict";
import test from "node:test";
import { replayTable } from "./lastRoll";
import { parseStrategyText } from "./parseStrategy";
import { buyVig, dontOddsPays, maxOddsAmount, passOddsPays, workingAmount } from "./payouts";
import { draftFromCustom } from "./parseStrategy";
import {
  ADD_ODDS_ZERO_SAVE_ERROR,
  EMPTY_PAIR_AMOUNTS_SAVE_ERROR,
  addOddsZeroInvalid,
  cleanPointOddsAmounts,
  pairAmountsMissing,
  rulesSaveError,
} from "./ruleActions";
import { migrateCustom, pocketCash, ruleLine } from "./strategyEngine";
import { parsePersist, writeCustom } from "./sessionPersist";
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

function pointSetRule(action: StrategyRule["action"], id = "point-do"): StrategyRule {
  return { id, when: { kind: "pointSet" }, action, note: "" };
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

const ALL_PAIRS = { "4/10": 20, "5/9": 15, "6/8": 25 } as const;

test("Odds on the point sets Pass line odds for 4/10, 5/9, and 6/8", () => {
  const custom = plan({
    id: "custom-point-odds-pass",
    name: "Pass odds on the point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { ...ALL_PAIRS },
      }),
    ],
  });
  assert.equal(play(custom, [roll(4)]).bets.passOdds, 20);
  assert.equal(play(custom, [roll(10)]).bets.passOdds, 20);
  assert.equal(play(custom, [roll(5)]).bets.passOdds, 15);
  assert.equal(play(custom, [roll(9)]).bets.passOdds, 15);
  assert.equal(play(custom, [roll(6)]).bets.passOdds, 25);
  assert.equal(play(custom, [roll(8)]).bets.passOdds, 25);
});

test("Odds on the point sets Don't Pass odds for each pair", () => {
  const custom = plan({
    id: "custom-point-odds-dont",
    name: "Don't odds on the point",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        amountsByPair: { "4/10": 40, "5/9": 30, "6/8": 24 },
      }),
    ],
  });
  assert.equal(play(custom, [roll(4)]).bets.dontOdds, 40);
  assert.equal(play(custom, [roll(5)]).bets.dontOdds, 30);
  assert.equal(play(custom, [roll(6)]).bets.dontOdds, 24);
  assert.equal(play(custom, [roll(4)]).bets.passOdds, 0);
});

test("Odds on the point does nothing with no line bet, puck off, or a blank pair", () => {
  const noLine = plan({
    id: "custom-point-odds-no-line",
    name: "No line",
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { "4/10": 20, "5/9": 15, "6/8": 25 },
      }),
    ],
  });
  const missed = play(noLine, [roll(6)]);
  assert.equal(missed.bets.pass, 0);
  assert.equal(missed.bets.passOdds, 0);

  const puckOff = plan({
    id: "custom-point-odds-puck-off",
    name: "Puck off",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      {
        id: "comeout-odds",
        when: { kind: "comeout" },
        action: {
          kind: "pointOdds",
          target: "pass",
          lineSide: "pass",
          amountsByPair: { "6/8": 25 },
        },
        note: "",
      },
    ],
  });
  const stillOff = play(puckOff, [roll(11)]);
  assert.equal(stillOff.puck.on, false);
  assert.equal(stillOff.bets.passOdds, 0);

  const blank = plan({
    id: "custom-point-odds-blank",
    name: "Blank pair",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { "6/8": 25 },
      }),
    ],
  });
  assert.equal(play(blank, [roll(4)]).bets.passOdds, 0);
  assert.equal(play(blank, [roll(6)]).bets.passOdds, 25);
});

test("Odds on the point caps at table max and remaining bankroll", () => {
  const over = plan({
    id: "custom-point-odds-max",
    name: "Over max",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { "6/8": 80 },
      }),
    ],
  });
  assert.equal(maxOddsAmount(10, 6, table), 50);
  assert.equal(play(over, [roll(6)]).bets.passOdds, 50);

  const dontOver = plan({
    id: "custom-point-odds-dont-max",
    name: "Don't over max",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        amountsByPair: { "4/10": 80 },
      }),
    ],
  });
  assert.equal(maxOddsAmount(10, 4, table, true), 60);
  assert.equal(play(dontOver, [roll(4)]).bets.dontOdds, 60);

  const tight = plan({
    id: "custom-point-odds-bank",
    name: "Tight odds",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { "4/10": 20 },
      }),
    ],
  });
  const short = play(tight, [roll(4)], 25);
  assert.equal(short.bets.pass, 10);
  assert.equal(short.bets.passOdds, 15);
  assert.equal(workingAmount(short.bets), 25);
});

test("Odds on the point can add to odds already up", () => {
  const custom = plan({
    id: "custom-point-odds-add",
    name: "Add odds",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 10 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "add",
        amountsByPair: { "6/8": 15 },
      }),
    ],
  });
  assert.equal(play(custom, [roll(6)]).bets.passOdds, 25);
});

test("Bet the point number places or buys the current point on each pair", () => {
  const place = plan({
    id: "custom-bet-point-place",
    name: "Place the point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "betPoint",
        target: "place",
        pointBetKind: "place",
        amountsByPair: { "4/10": 10, "5/9": 10, "6/8": 12 },
      }),
    ],
  });
  assert.equal(play(place, [roll(4)]).bets.place[4], 10);
  assert.equal(play(place, [roll(5)]).bets.place[5], 10);
  assert.equal(play(place, [roll(6)]).bets.place[6], 12);
  assert.equal(play(place, [roll(8)]).bets.place[8], 12);

  const buyTable: TableRules = { ...table, buyVigUpFront: true, vigUpFront: true };
  const buy = plan({
    id: "custom-bet-point-buy",
    name: "Buy the point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "betPoint",
        target: "buy",
        pointBetKind: "buy",
        amountsByPair: { "4/10": 20, "5/9": 20, "6/8": 20 },
      }),
    ],
  });
  const bought4 = replayTable({ strategyId: buy.id, table: buyTable, rolls: [roll(4)], customs: [buy] });
  const bought5 = replayTable({ strategyId: buy.id, table: buyTable, rolls: [roll(5)], customs: [buy] });
  const bought6 = replayTable({ strategyId: buy.id, table: buyTable, rolls: [roll(6)], customs: [buy] });
  assert.equal(bought4.bets.buy?.[4], 20);
  assert.equal(bought5.bets.buy?.[5], 20);
  assert.equal(bought6.bets.buy?.[6], 20);
  assert.equal(buyVig(20), 1);
  assert.equal(bought4.pnl, -1);
});

test("Bet the point number raises a smaller bet, never lowers a larger one, and respects bankroll", () => {
  const raise = plan({
    id: "custom-bet-point-raise",
    name: "Raise the point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "raise",
        when: { kind: "pointOn" },
        action: {
          kind: "betPoint",
          target: "place",
          pointBetKind: "place",
          amountsByPair: { "6/8": 18 },
        },
        note: "",
      },
    ],
  });
  const raised = replayTable({
    strategyId: raise.id,
    table,
    rolls: [roll(9)],
    customs: [raise],
    startPuck: { on: true, point: 6 },
  });
  assert.equal(raised.bets.place[6], 18);

  const keep = plan({
    ...raise,
    id: "custom-bet-point-keep",
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 24 })],
    rules: [
      {
        id: "keep",
        when: { kind: "pointOn" },
        action: {
          kind: "betPoint",
          target: "place",
          pointBetKind: "place",
          amountsByPair: { "6/8": 12 },
        },
        note: "",
      },
    ],
  });
  const kept = replayTable({
    strategyId: keep.id,
    table,
    rolls: [roll(9)],
    customs: [keep],
    startPuck: { on: true, point: 6 },
  });
  assert.equal(kept.bets.place[6], 24);

  const blank = plan({
    id: "custom-bet-point-blank",
    name: "Blank point bet",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "betPoint",
        target: "place",
        pointBetKind: "place",
        amountsByPair: { "6/8": 12 },
      }),
    ],
  });
  assert.equal(play(blank, [roll(4)]).bets.place[4] ?? 0, 0);
  assert.equal(play(blank, [roll(6)]).bets.place[6], 12);

  const puckOff = plan({
    id: "custom-bet-point-puck-off",
    name: "Point bet puck off",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      {
        id: "comeout-place",
        when: { kind: "comeout" },
        action: {
          kind: "betPoint",
          target: "place",
          pointBetKind: "place",
          amountsByPair: { "6/8": 12 },
        },
        note: "",
      },
    ],
  });
  assert.equal(play(puckOff, [roll(11)]).bets.place[6] ?? 0, 0);

  const tight = plan({
    id: "custom-bet-point-bank",
    name: "Tight point bet",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "betPoint",
        target: "place",
        pointBetKind: "place",
        amountsByPair: { "6/8": 12 },
      }),
    ],
  });
  const short = play(tight, [roll(6)], 18);
  assert.equal(short.bets.pass, 10);
  assert.equal(short.bets.place[6], 8);
});

test("Buy the point respects up-front vig when the pocket is tight", () => {
  const buyTable: TableRules = { ...table, buyVigUpFront: true, vigUpFront: true };
  const custom = plan({
    id: "custom-bet-point-buy-bank",
    name: "Tight buy",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "betPoint",
        target: "buy",
        pointBetKind: "buy",
        amountsByPair: { "4/10": 20 },
      }),
    ],
  });
  const short = replayTable({
    strategyId: custom.id,
    table: buyTable,
    rolls: [roll(4)],
    customs: [custom],
    buyIn: 25,
  });
  assert.ok((short.bets.buy?.[4] ?? 0) < 20);
  assert.ok((short.bets.buy?.[4] ?? 0) > 0);
});

test("Take down Place 6 then Odds on the point uses the freed bankroll", () => {
  const custom = plan({
    id: "custom-point-odds-handoff",
    name: "Take down then odds",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    point: [bet({ kind: "place", phase: "point", number: 6, dollars: 12 })],
    rules: [
      {
        id: "handoff",
        when: { kind: "pointOn" },
        action: { kind: "takeDown", target: "place", number: 6 },
        actions: [
          { kind: "takeDown", target: "place", number: 6 },
          {
            kind: "pointOdds",
            target: "pass",
            lineSide: "pass",
            amountsByPair: { "6/8": 20 },
          },
        ],
        note: "",
      },
    ],
  });
  const onlyOdds = plan({
    ...custom,
    id: "custom-point-odds-only",
    rules: [
      {
        id: "odds-only",
        when: { kind: "pointOn" },
        action: {
          kind: "pointOdds",
          target: "pass",
          lineSide: "pass",
          amountsByPair: { "6/8": 20 },
        },
        note: "",
      },
    ],
  });
  const capped = replayTable({
    strategyId: onlyOdds.id,
    table,
    rolls: [roll(9)],
    customs: [onlyOdds],
    startPuck: { on: true, point: 6 },
    buyIn: 30,
  });
  assert.equal(capped.bets.place[6], 12);
  assert.ok((capped.bets.passOdds ?? 0) < 20);

  const swapped = replayTable({
    strategyId: custom.id,
    table,
    rolls: [roll(9)],
    customs: [custom],
    startPuck: { on: true, point: 6 },
    buyIn: 30,
  });
  assert.equal(swapped.bets.place[6] ?? 0, 0);
  assert.equal(swapped.bets.passOdds, 20);
});

test("point Do summaries omit blank pairs and name the side", () => {
  assert.equal(
    ruleLine(
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        amountsByPair: { "4/10": 20, "5/9": 15, "6/8": 25 },
      }),
    ),
    "When the point is set → Odds on the point (4/10 $20, 5/9 $15, 6/8 $25)",
  );
  assert.equal(
    ruleLine(
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        amountsByPair: { "4/10": 40, "6/8": 24 },
      }),
    ),
    "When the point is set → Don't pass odds on the point (4/10 $40, 6/8 $24)",
  );
  assert.equal(
    ruleLine(
      pointSetRule({
        kind: "betPoint",
        target: "place",
        pointBetKind: "place",
        amountsByPair: { "4/10": 10, "5/9": 10, "6/8": 12 },
      }),
    ),
    "When the point is set → Place the point (4/10 $10, 5/9 $10, 6/8 $12)",
  );
  assert.equal(
    ruleLine(
      pointSetRule({
        kind: "betPoint",
        target: "buy",
        pointBetKind: "buy",
        amountsByPair: { "5/9": 20 },
      }),
    ),
    "When the point is set → Buy the point (5/9 $20)",
  );
});

test("empty pair amounts fail the save guard", () => {
  const emptyOdds: StrategyRule = pointSetRule({
    kind: "pointOdds",
    target: "pass",
    lineSide: "pass",
    amountsByPair: {},
  });
  const zeroBet: StrategyRule = pointSetRule({
    kind: "betPoint",
    target: "place",
    pointBetKind: "place",
    amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
  });
  const zeroOdds: StrategyRule = pointSetRule({
    kind: "pointOdds",
    target: "pass",
    lineSide: "pass",
    oddsAdjust: "set",
    amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
  });
  assert.equal(pairAmountsMissing(emptyOdds.action), true);
  assert.equal(rulesSaveError([emptyOdds]), EMPTY_PAIR_AMOUNTS_SAVE_ERROR);
  assert.equal(rulesSaveError([zeroBet]), EMPTY_PAIR_AMOUNTS_SAVE_ERROR);
  assert.equal(pairAmountsMissing(zeroOdds.action), false);
  assert.equal(rulesSaveError([zeroOdds]), null);
  assert.equal(
    rulesSaveError([
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        amountsByPair: { "6/8": 25 },
      }),
    ]),
    null,
  );
});

test("point Do fields survive migrate, edit, and reload", () => {
  const custom = plan({
    id: "custom-point-do-roundtrip",
    name: "Point Do",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      {
        id: "r-point",
        when: { kind: "pointSet" },
        action: {
          kind: "takeDown",
          target: "place",
          number: 6,
        },
        actions: [
          { kind: "takeDown", target: "place", number: 6 },
          {
            kind: "pointOdds",
            target: "pass",
            lineSide: "pass",
            oddsAdjust: "set",
            amountsByPair: { "4/10": 20, "5/9": 15, "6/8": 25 },
          },
          {
            kind: "betPoint",
            target: "buy",
            pointBetKind: "buy",
            amountsByPair: { "4/10": 10, "6/8": 12 },
          },
        ],
        note: "",
      },
    ],
  });
  const migrated = migrateCustom(custom);
  assert.equal(migrated.rules[0]?.actions?.[1]?.kind, "pointOdds");
  assert.deepEqual(migrated.rules[0]?.actions?.[1]?.amountsByPair, { "4/10": 20, "5/9": 15, "6/8": 25 });
  assert.equal(migrated.rules[0]?.actions?.[2]?.pointBetKind, "buy");
  const draft = draftFromCustom(custom);
  assert.equal(draft.rules[0]?.actions?.[1]?.lineSide, "pass");

  const saved = writeCustom(
    [],
    {
      name: "Point Do",
      instructions: [],
      comeout: custom.comeout,
      point: [],
      rules: custom.rules,
    },
    undefined,
    77,
    "custom-point-do-roundtrip",
  );
  assert.equal(saved.saved.rules[0]?.actions?.[1]?.amountsByPair?.["5/9"], 15);
  const edited = writeCustom(
    saved.customs,
    {
      name: "Point Do edited",
      instructions: [],
      comeout: custom.comeout,
      point: [],
      rules: custom.rules,
    },
    "custom-point-do-roundtrip",
  );
  assert.equal(edited.saved.rules[0]?.actions?.[2]?.kind, "betPoint");
});

test("parser maps odds behind the point, place the point, and buy the point", () => {
  const odds = parseStrategyText("When the point is set, put $20 odds behind the point");
  assert.equal(odds.rules[0]?.action.kind, "pointOdds");
  assert.equal(odds.rules[0]?.action.lineSide, "pass");
  assert.deepEqual(odds.rules[0]?.action.amountsByPair, { "4/10": 20, "5/9": 20, "6/8": 20 });
  assert.equal(odds.comeout.some((b) => b.kind === "place"), false);

  const dont = parseStrategyText("If 6 hits, don't pass odds on the point $30");
  assert.equal(dont.rules[0]?.action.kind, "pointOdds");
  assert.equal(dont.rules[0]?.action.lineSide, "dontPass");

  const place = parseStrategyText("When the point is set, place the point $12");
  assert.equal(place.rules[0]?.action.kind, "betPoint");
  assert.equal(place.rules[0]?.action.pointBetKind, "place");
  assert.equal(place.point.some((b) => b.kind === "place"), false);

  const buy = parseStrategyText("When the point is on, buy the point $20");
  assert.equal(buy.rules[0]?.action.kind, "betPoint");
  assert.equal(buy.rules[0]?.action.pointBetKind, "buy");
});

test("rule odds stay up across later rolls when the line bet has odds off", () => {
  const passSet = plan({
    id: "custom-rule-odds-pass-set",
    name: "Pass set odds stay",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "6/8": 20 },
      }),
    ],
  });
  assert.equal(play(passSet, [roll(6)]).bets.passOdds, 20);
  assert.equal(play(passSet, [roll(6), roll(9)]).bets.passOdds, 20);
  const passSeven = play(passSet, [roll(6), roll(9), roll(7)]);
  assert.equal(passSeven.pnl, -30);
  assert.equal(passSeven.bets.passOdds, 0);
  const passMade = play(passSet, [roll(6), roll(9), roll(6)]);
  assert.equal(passMade.lastNet, 10 + passOddsPays(6, 20));
  assert.equal(passMade.bets.passOdds, 0);

  const passAdd = plan({
    ...passSet,
    id: "custom-rule-odds-pass-add",
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "add",
        amountsByPair: { "6/8": 20 },
      }),
    ],
  });
  assert.equal(play(passAdd, [roll(6)]).bets.passOdds, 20);
  assert.equal(play(passAdd, [roll(6), roll(9)]).bets.passOdds, 20);
  assert.equal(play(passAdd, [roll(6), roll(9), roll(7)]).pnl, -30);
  assert.equal(play(passAdd, [roll(6), roll(9), roll(6)]).lastNet, 10 + passOddsPays(6, 20));

  const dontSet = plan({
    id: "custom-rule-odds-dont-set",
    name: "Don't set odds stay",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        oddsAdjust: "set",
        amountsByPair: { "6/8": 20 },
      }),
    ],
  });
  assert.equal(play(dontSet, [roll(6)]).bets.dontOdds, 20);
  assert.equal(play(dontSet, [roll(6), roll(9)]).bets.dontOdds, 20);
  const dontSeven = play(dontSet, [roll(6), roll(9), roll(7)]);
  assert.equal(dontSeven.lastNet, 10 + dontOddsPays(6, 20));
  assert.equal(dontSeven.bets.dontOdds, 0);
  const dontMade = play(dontSet, [roll(6), roll(9), roll(6)]);
  assert.equal(dontMade.pnl, -30);
  assert.equal(dontMade.bets.dontOdds, 0);

  const dontAdd = plan({
    ...dontSet,
    id: "custom-rule-odds-dont-add",
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        oddsAdjust: "add",
        amountsByPair: { "6/8": 20 },
      }),
    ],
  });
  assert.equal(play(dontAdd, [roll(6)]).bets.dontOdds, 20);
  assert.equal(play(dontAdd, [roll(6), roll(9)]).bets.dontOdds, 20);
  assert.equal(play(dontAdd, [roll(6), roll(9), roll(7)]).lastNet, 10 + dontOddsPays(6, 20));
  assert.equal(play(dontAdd, [roll(6), roll(9), roll(6)]).pnl, -30);
});

test("a line with odds off and no point-odds rule still takes no odds", () => {
  const custom = plan({
    id: "custom-no-rule-odds",
    name: "No odds no rule",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
  });
  assert.equal(play(custom, [roll(6)]).bets.passOdds, 0);
  assert.equal(play(custom, [roll(6), roll(9)]).bets.passOdds, 0);
  assert.equal(play(custom, [roll(6), roll(9), roll(7)]).pnl, -10);
});

test("Set odds to $0 takes Pass and Don't Pass odds down and leaves the line bet up", () => {
  const pass = plan({
    id: "custom-point-odds-zero-pass",
    name: "Take pass odds down",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
      }),
    ],
  });
  for (const point of [4, 10, 5, 9, 6, 8] as const) {
    const down = play(pass, [roll(point)], 100);
    assert.equal(down.bets.pass, 10, `pass stays on ${point}`);
    assert.equal(down.bets.passOdds, 0, `pass odds down on ${point}`);
    assert.equal(workingAmount(down.bets), 10, `working is the line on ${point}`);
    assert.equal(pocketCash(100 + down.pnl, down.bets), 90, `bankroll credited on ${point}`);
  }

  const dont = plan({
    id: "custom-point-odds-zero-dont",
    name: "Take don't odds down",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
      }),
    ],
  });
  for (const point of [4, 5, 6] as const) {
    const down = play(dont, [roll(point)], 100);
    assert.equal(down.bets.dont, 10, `don't stays on ${point}`);
    assert.equal(down.bets.dontOdds, 0, `don't odds down on ${point}`);
    assert.equal(workingAmount(down.bets), 10);
    assert.equal(pocketCash(100 + down.pnl, down.bets), 90);
  }
});

test("a blank pair leaves odds up while $0 takes that pair down", () => {
  const mixed = plan({
    id: "custom-point-odds-zero-mixed",
    name: "Mixed take down",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 15 },
      }),
    ],
  });
  const four = play(mixed, [roll(4)], 100);
  assert.equal(four.bets.pass, 10);
  assert.equal(four.bets.passOdds, 0);
  const five = play(mixed, [roll(5)], 100);
  assert.equal(five.bets.pass, 10);
  assert.equal(five.bets.passOdds, 15);
  const six = play(mixed, [roll(6)], 100);
  assert.equal(six.bets.pass, 10);
  assert.equal(six.bets.passOdds, 20);
});

test("Add odds with $0 is rejected and does not take odds down", () => {
  const addZero: StrategyRule = pointSetRule({
    kind: "pointOdds",
    target: "pass",
    lineSide: "pass",
    oddsAdjust: "add",
    amountsByPair: { "6/8": 0 },
  });
  assert.equal(addOddsZeroInvalid(addZero.action), true);
  assert.equal(rulesSaveError([addZero]), ADD_ODDS_ZERO_SAVE_ERROR);

  const custom = plan({
    id: "custom-point-odds-add-zero",
    name: "Add zero",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [addZero],
  });
  const stayed = play(custom, [roll(6)], 100);
  assert.equal(stayed.bets.pass, 10);
  assert.equal(stayed.bets.passOdds, 20);
});

test("Set $0 survives save, reload, edit, and hydrate", () => {
  const custom = plan({
    id: "custom-point-odds-zero-roundtrip",
    name: "Zero round trip",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: false })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 15 },
      }),
    ],
  });
  assert.deepEqual(cleanPointOddsAmounts({ "4/10": 0, "5/9": 15 }), { "4/10": 0, "5/9": 15 });
  const migrated = migrateCustom(custom);
  assert.equal(migrated.rules[0]?.action.amountsByPair?.["4/10"], 0);
  assert.equal(migrated.rules[0]?.action.amountsByPair?.["5/9"], 15);
  assert.equal(migrated.rules[0]?.action.amountsByPair?.["6/8"], undefined);

  const saved = writeCustom(
    [],
    {
      name: "Zero round trip",
      instructions: [],
      comeout: custom.comeout,
      point: [],
      rules: custom.rules,
    },
    undefined,
    88,
    "custom-point-odds-zero-roundtrip",
  );
  assert.equal(saved.saved.rules[0]?.action.amountsByPair?.["4/10"], 0);
  const loaded = parsePersist(
    JSON.stringify({ sessions: [], activeId: null, customStrategies: [saved.saved] }),
  );
  assert.equal(loaded.customStrategies[0]?.rules[0]?.action.amountsByPair?.["4/10"], 0);
  assert.equal(loaded.customStrategies[0]?.rules[0]?.action.amountsByPair?.["5/9"], 15);
  const edited = writeCustom(
    saved.customs,
    {
      name: "Zero round trip edited",
      instructions: [],
      comeout: custom.comeout,
      point: [],
      rules: custom.rules,
    },
    "custom-point-odds-zero-roundtrip",
  );
  assert.equal(edited.saved.rules[0]?.action.amountsByPair?.["4/10"], 0);
  const replayed = play(edited.saved, [roll(4)], 100);
  assert.equal(replayed.bets.pass, 10);
});

test("take-down parser phrasings set $0 on every pair", () => {
  const phrases = [
    "remove odds on the point",
    "take the odds down on the point",
    "take down odds behind the point",
    "When the point is set, take odds down",
  ];
  for (const phrase of phrases) {
    const parsed = parseStrategyText(phrase);
    assert.equal(parsed.rules[0]?.action.kind, "pointOdds", phrase);
    assert.equal(parsed.rules[0]?.action.oddsAdjust, "set", phrase);
    assert.deepEqual(
      parsed.rules[0]?.action.amountsByPair,
      { "4/10": 0, "5/9": 0, "6/8": 0 },
      phrase,
    );
    assert.equal(parsed.comeout.some((b) => b.kind === "pass"), false, phrase);
  }

  const bare = parseStrategyText("take odds down");
  assert.equal(bare.rules.some((rule) => rule.action.kind === "pointOdds"), false);
});

test("taking odds down then putting up Place 6 uses the freed bankroll", () => {
  const custom = plan({
    id: "custom-point-odds-zero-handoff",
    name: "Take odds down then place",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 15 })],
    rules: [
      {
        id: "handoff-zero",
        when: { kind: "pointOn" },
        action: {
          kind: "pointOdds",
          target: "pass",
          lineSide: "pass",
          oddsAdjust: "set",
          amountsByPair: { "6/8": 0 },
        },
        actions: [
          {
            kind: "pointOdds",
            target: "pass",
            lineSide: "pass",
            oddsAdjust: "set",
            amountsByPair: { "6/8": 0 },
          },
          { kind: "putUp", target: "place", number: 6, dollars: 12 },
        ],
        note: "",
      },
    ],
  });
  const onlyPlace = plan({
    ...custom,
    id: "custom-point-odds-place-only",
    rules: [
      {
        id: "place-only",
        when: { kind: "pointOn" },
        action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
        note: "",
      },
    ],
  });
  const capped = replayTable({
    strategyId: onlyPlace.id,
    table,
    rolls: [roll(9)],
    customs: [onlyPlace],
    startPuck: { on: true, point: 6 },
    buyIn: 25,
  });
  assert.equal(capped.bets.passOdds, 15);
  assert.ok((capped.bets.place[6] ?? 0) < 12);

  const swapped = replayTable({
    strategyId: custom.id,
    table,
    rolls: [roll(9)],
    customs: [custom],
    startPuck: { on: true, point: 6 },
    buyIn: 25,
  });
  assert.equal(swapped.bets.pass, 10);
  assert.equal(swapped.bets.passOdds, 0);
  assert.equal(swapped.bets.place[6], 12);
});

test("point Do summaries name a $0 take-down", () => {
  assert.equal(
    ruleLine(
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 15 },
      }),
    ),
    "When the point is set → Odds on the point (4/10 take down, 5/9 $15)",
  );
});

test("rule take-down holds Pass and Don't Pass odds off until the point is decided", () => {
  const pass = plan({
    id: "custom-hold-pass-odds-off",
    name: "Hold pass odds off",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
      }),
    ],
  });
  assert.equal(play(pass, [roll(6)]).bets.passOdds, 0);
  assert.equal(play(pass, [roll(6), roll(9)]).bets.pass, 10);
  assert.equal(play(pass, [roll(6), roll(9)]).bets.passOdds, 0);
  assert.equal(play(pass, [roll(6), roll(9), roll(5)]).bets.passOdds, 0);
  const passSeven = play(pass, [roll(6), roll(9), roll(7)]);
  assert.equal(passSeven.pnl, -10);
  assert.equal(passSeven.bets.passOdds, 0);
  const passMade = play(pass, [roll(6), roll(9), roll(6)]);
  assert.equal(passMade.lastNet, 10);
  assert.equal(passMade.bets.passOdds, 0);
  const nextPoint = play(pass, [roll(6), roll(9), roll(7), roll(8)]);
  assert.equal(nextPoint.bets.pass, 10);
  assert.equal(nextPoint.bets.passOdds, 0);

  const hitDown = plan({
    id: "custom-hold-reset-next-point",
    name: "Hold resets next point",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      {
        id: "nine-down",
        when: { kind: "hit", numbers: [9] },
        action: {
          kind: "pointOdds",
          target: "pass",
          lineSide: "pass",
          oddsAdjust: "set",
          amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
        },
        note: "",
      },
    ],
  });
  assert.equal(play(hitDown, [roll(6)]).bets.passOdds, 20);
  assert.equal(play(hitDown, [roll(6), roll(9)]).bets.passOdds, 0);
  assert.equal(play(hitDown, [roll(6), roll(9), roll(5)]).bets.passOdds, 0);
  const resetPoint = play(hitDown, [roll(6), roll(9), roll(7), roll(8)]);
  assert.equal(resetPoint.bets.pass, 10);
  assert.equal(resetPoint.bets.passOdds, 20);

  const dont = plan({
    id: "custom-hold-dont-odds-off",
    name: "Hold don't odds off",
    comeout: [bet({ kind: "dont", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "dont",
        lineSide: "dontPass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
      }),
    ],
  });
  assert.equal(play(dont, [roll(6)]).bets.dontOdds, 0);
  assert.equal(play(dont, [roll(6), roll(9)]).bets.dont, 10);
  assert.equal(play(dont, [roll(6), roll(9)]).bets.dontOdds, 0);
  assert.equal(play(dont, [roll(6), roll(9), roll(5)]).bets.dontOdds, 0);
  const dontSeven = play(dont, [roll(6), roll(9), roll(7)]);
  assert.equal(dontSeven.lastNet, 10);
  assert.equal(dontSeven.bets.dontOdds, 0);
  const dontMade = play(dont, [roll(6), roll(9), roll(6)]);
  assert.equal(dontMade.pnl, -10);
  assert.equal(dontMade.bets.dontOdds, 0);
});

test("a later rule can put odds back up after a $0 take-down", () => {
  const custom = plan({
    id: "custom-odds-back-after-zero",
    name: "Odds back after take down",
    comeout: [bet({ kind: "pass", phase: "comeout", dollars: 10, odds: true, oddsDollars: 20 })],
    rules: [
      pointSetRule({
        kind: "pointOdds",
        target: "pass",
        lineSide: "pass",
        oddsAdjust: "set",
        amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
      }),
      {
        id: "nine-odds",
        when: { kind: "hit", numbers: [9] },
        action: {
          kind: "pointOdds",
          target: "pass",
          lineSide: "pass",
          oddsAdjust: "set",
          amountsByPair: { "6/8": 15 },
        },
        note: "",
      },
    ],
  });
  assert.equal(play(custom, [roll(6)]).bets.passOdds, 0);
  assert.equal(play(custom, [roll(6), roll(5)]).bets.passOdds, 0);
  assert.equal(play(custom, [roll(6), roll(9)]).bets.passOdds, 15);
  assert.equal(play(custom, [roll(6), roll(9), roll(8)]).bets.passOdds, 15);
});

test("older press rules stay unchanged", () => {
  const custom = plan({
    id: "custom-legacy-press",
    name: "Legacy press",
    rules: [
      {
        id: "press",
        when: { kind: "hit", numbers: [6] },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  });
  const migrated = migrateCustom(custom);
  assert.deepEqual(migrated.rules[0]?.action, { kind: "press", target: "place", number: 6 });
  assert.equal(migrated.rules[0]?.action.amountsByPair, undefined);
});
