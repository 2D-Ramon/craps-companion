import assert from "node:assert/strict";
import test from "node:test";
import {
  cueLine,
  cuesForRoll,
  cuesFromMarks,
  layoutGapNote,
  snapshotBets,
  spotAmount,
} from "./feltMotion";
import { emptyBets, layPays, settle } from "./payouts";
import {
  applyBuiltinStrategy,
  reseedAfterSevenOut,
  seedBets,
} from "./strategies";
import { afterRoll } from "./strategyEngine";
import type { CustomStrategy, OpenBets, Puck, Roll, TableRules, Total } from "./types";

const table: TableRules = {
  min: 10,
  fieldTwo: 2,
  fieldTwelve: 3,
  odds: "3-4-5x",
  vigUpFront: false,
};

function roll(total: Total): Roll {
  return { a: null, b: null, total, at: 1, shooter: 1 };
}

function pressPlan(): CustomStrategy {
  return {
    id: "custom-press",
    name: "Press the 6",
    createdAt: 1,
    instructions: [],
    comeout: [
      {
        id: "pass",
        kind: "pass",
        phase: "comeout",
        workingComeout: false,
        odds: true,
        units: 1,
      },
    ],
    point: [
      {
        id: "p6",
        kind: "place",
        number: 6,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
      },
    ],
    rules: [
      {
        id: "r1",
        when: { kind: "hit", number: 6 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  };
}

test("settle money is unchanged while marks describe the same branches", () => {
  const pass = emptyBets();
  pass.pass = 10;
  const natural = settle(pass, { on: false }, roll(7), table);
  assert.equal(natural.delta, 10);
  assert.equal(natural.bets.pass, 10);
  assert.ok(natural.marks.some((m) => m.spot === "pass" && m.effect === "paid"));

  const craps = settle(pass, { on: false }, roll(2), table);
  assert.equal(craps.delta, -10);
  assert.ok(craps.marks.some((m) => m.spot === "pass" && m.effect === "lost"));

  const bar = emptyBets();
  bar.pass = 10;
  bar.dont = 10;
  const twelve = settle(bar, { on: false }, roll(12), table);
  assert.equal(twelve.delta, -10);
  assert.equal(twelve.marks.some((m) => m.spot === "dont"), false);

  const point = { on: true, point: 4 as const };
  const made = emptyBets();
  made.pass = 10;
  made.passOdds = 30;
  const hit = settle(made, point, roll(4), table);
  assert.equal(hit.delta, 70);
  assert.equal(hit.bets.passOdds, 0);
  assert.ok(hit.marks.some((m) => m.spot === "passOdds" && m.effect === "paid" && m.amount === 30));

  const out = settle(made, point, roll(7), table);
  assert.equal(out.delta, -40);

  const placed = emptyBets();
  placed.place = { 6: 12 };
  const placeWin = settle(placed, { on: true, point: 5 }, roll(6), table);
  assert.equal(placeWin.delta, 14);
  assert.equal(placeWin.bets.place[6], 12);

  const field = emptyBets();
  field.field = 10;
  assert.equal(settle(field, { on: false }, roll(2), table).delta, 20);
  assert.equal(settle(field, { on: false }, roll(12), table).delta, 30);
  assert.equal(settle(field, { on: false }, roll(5), table).delta, -10);
  assert.equal(settle(field, { on: false }, roll(5), table).bets.field, 10);
});

test("a place hit that the strategy presses reads as pressed, from the engine", () => {
  const custom = pressPlan();
  let bets = seedBets(custom.id, table, custom, false);
  let puck: Puck = { on: false };
  const hits = {};

  const beforePoint = snapshotBets(bets);
  const set = settle(bets, puck, roll(5), table);
  let next = afterRoll(custom, table, set.bets, puck, set.call, roll(5), hits, undefined, bets).bets;
  let cues = cuesForRoll(beforePoint, next, puck, roll(5), table);
  assert.equal(cues.passOdds, "placed");
  assert.equal(cues["place:6"], "placed");
  assert.equal(spotAmount(next, "place:6"), 12);
  assert.equal(spotAmount(next, "passOdds"), 40);
  bets = next;
  puck = set.call.puck;

  const beforePress = snapshotBets(bets);
  const pressedRoll = roll(6);
  const won = settle(bets, puck, pressedRoll, table);
  assert.equal(won.delta, 14);
  next = afterRoll(custom, table, won.bets, puck, won.call, pressedRoll, {}, undefined, bets).bets;
  cues = cuesForRoll(beforePress, next, puck, pressedRoll, table);
  assert.equal(cues["place:6"], "pressed");
  assert.equal(spotAmount(next, "place:6"), 24);
  assert.equal(beforePress.place[6], 12);
  assert.match(cueLine(cues, beforePress, next, won.marks), /Place 6 paid \$14, pressed to \$24/);
});

test("a paid cue shows the win settle added, not the stake", () => {
  const odds = emptyBets();
  odds.pass = 15;
  odds.passOdds = 30;
  const made = settle(odds, { on: true, point: 4 }, roll(4), table);
  assert.equal(made.delta, 15 + 60);
  assert.equal(made.marks.find((m) => m.spot === "passOdds")?.win, 60);
  const afterOdds = snapshotBets(made.bets);
  const oddsLine = cueLine(
    cuesFromMarks(odds, made.bets, afterOdds, made.marks),
    odds,
    afterOdds,
    made.marks,
  );
  assert.match(oddsLine, /Odds paid \$60/);
  assert.doesNotMatch(oddsLine, /Odds paid \$30/);

  const lay = emptyBets();
  lay.lay = { 10: 10 };
  const seven = settle(lay, { on: true, point: 6 }, roll(7), table);
  assert.equal(layPays(10, 10), 4);
  assert.equal(seven.marks.find((m) => m.spot === "lay:10")?.win, 4);
  assert.equal(seven.delta, 4);
  const afterLay = snapshotBets(seven.bets);
  const layLine = cueLine(
    cuesFromMarks(lay, seven.bets, afterLay, seven.marks),
    lay,
    afterLay,
    seven.marks,
  );
  assert.match(layLine, /Lay 10 paid \$4/);
  assert.doesNotMatch(layLine, /Lay 10 paid \$10/);
});

test("Three Point Molly come bets move and pay the way settle already does", () => {
  let bets = seedBets("three-point-molly", table, null, false);
  let puck: Puck = { on: false };

  function step(total: Total) {
    const before = snapshotBets(bets);
    const puckBefore = puck;
    const r = roll(total);
    const settled = settle(bets, puck, r, table);
    let next = applyBuiltinStrategy("three-point-molly", settled.bets, table, settled.call);
    if (settled.call.sevenOut) {
      next = reseedAfterSevenOut("three-point-molly", table, next, null);
    }
    const cues = cuesForRoll(before, next, puckBefore, r, table);
    bets = next;
    puck = settled.call.puck;
    return { cues, delta: settled.delta, before };
  }

  assert.equal(bets.pass, 10);
  const point = step(6);
  assert.equal(puck.on && puck.point, 6);
  assert.equal(point.cues.passOdds, "placed");
  assert.equal(point.cues.come, "placed");
  assert.equal(bets.passOdds, 50);
  assert.equal(bets.come, 10);

  const traveled = step(8);
  assert.equal(traveled.cues["comeOn:8"], "moved");
  assert.equal(traveled.cues["comeOdds:8"], "placed");
  assert.equal(bets.comeOn[8], 10);
  assert.equal(bets.comeOddsOn[8], 50);
  assert.equal(bets.come, 10);

  const second = step(9);
  assert.equal(second.cues["comeOn:9"], "moved");
  assert.equal(bets.come, 0);
  assert.equal(bets.comeOn[9], 10);
  assert.equal(bets.comeOddsOn[9], 40);

  const paid = step(9);
  assert.equal(paid.delta, 70);
  assert.equal(paid.cues["comeOn:9"], "paid");
  assert.equal(paid.cues["comeOdds:9"], "paid");
  assert.equal(bets.comeOn[9] ?? 0, 0);
  assert.equal(bets.come, 10);

  const seven = step(7);
  assert.equal(seven.cues.pass, "lost");
  assert.equal(seven.cues.passOdds, "lost");
  assert.equal(seven.cues["comeOn:8"], "lost");
  assert.equal(seven.cues.come, "paid");
  assert.equal(bets.pass, 10);
  assert.equal(bets.come ?? 0, 0);
  assert.equal(bets.passOdds, 0);
  assert.equal(puck.on, false);
});

test("come stays off on the come-out and hardways sit on the felt once the point is on", () => {
  const custom: CustomStrategy = {
    id: "custom-come",
    name: "Come plan",
    createdAt: 1,
    instructions: ["come bet with odds"],
    comeout: [
      {
        id: "c",
        kind: "come",
        phase: "comeout",
        workingComeout: true,
        odds: true,
        units: 1,
        dollars: 10,
      },
    ],
    point: [
      {
        id: "h",
        kind: "hard",
        number: 8,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
        dollars: 5,
      },
    ],
    rules: [],
  };
  const off = seedBets(custom.id, table, custom, false);
  assert.equal(off.come, 0);
  assert.equal(spotAmount(off, "hard:8"), 0);
  assert.equal(layoutGapNote(custom), null);
  assert.equal(layoutGapNote(null), null);

  const on = seedBets(custom.id, table, custom, true);
  assert.equal(on.come, 10);
  assert.equal(spotAmount(on, "hard:8"), 5);
  assert.equal(spotAmount(on, "come"), 10);
});

test("hardway and don't come chips are felt spots", () => {
  const bets: OpenBets = {
    ...emptyBets(),
    pass: 15,
    come: 10,
    comeOn: { 8: 10 },
    comeOddsOn: { 8: 50 },
    dc: 10,
    dcOn: { 9: 10 },
    dcOddsOn: { 9: 60 },
    hard: { 6: 5 },
  };
  assert.equal(spotAmount(bets, "hard:6"), 5);
  assert.equal(spotAmount(bets, "dc"), 10);
  assert.equal(spotAmount(bets, "dcOn:9"), 10);
  assert.equal(spotAmount(bets, "dcOdds:9"), 60);
  assert.equal(spotAmount(bets, "comeOn:8"), 10);
});
