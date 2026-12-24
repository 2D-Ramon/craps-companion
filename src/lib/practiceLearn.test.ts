import assert from "node:assert/strict";
import test from "node:test";
import { LEARN_BETS } from "./learn";
import {
  buyPays,
  buyVig,
  dontOddsPays,
  fieldPays,
  hardPays,
  layPays,
  passOddsPays,
  placePays,
} from "./payouts";
import {
  CHIP_VALUES,
  PRACTICE_TABLE,
  defaultPractice,
  emptyPracticeBets,
  placeIncrement,
} from "./practice";
import {
  FELT_LEARN_SPOTS,
  LEARN_CONTROLS,
  chipLearnInfo,
  isFeltLearnSpot,
  learnCardForInspect,
  learnFeltTapInspects,
  HOPS_ONOFF_NOTE,
  hopsOnOffTapNote,
  learnHopsCard,
  learnHopsTapOpensModal,
  learnInspectAfterChipTap,
  learnInspectAfterHudModeToggle,
  learnSpotCard,
  learnTapInspects,
  learnTapPlacesBet,
  previewLearnPlace,
  puckLearnSentence,
} from "./practiceLearn";
import type { Box, PracticeSpot } from "./types";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const byId = Object.fromEntries(LEARN_BETS.map((b) => [b.id, b]));

function fresh() {
  return defaultPractice();
}

test("felt learn spots cover every tappable PracticeFelt zone", () => {
  const expected: PracticeSpot[] = [
    "pass",
    "passOdds",
    "dont",
    "dontOdds",
    "come",
    "dc",
    "field",
    "any7",
    "anyCraps",
    "yo",
    "two",
    "three",
    "twelve",
    "horn",
    "ce",
    "threeWay",
    "world",
    "hornHigh2",
    "hornHigh3",
    "hornHigh11",
    "hornHigh12",
    "hard4",
    "hard6",
    "hard8",
    "hard10",
    "buy4",
    "buy5",
    "buy9",
    "buy10",
  ];
  for (const n of BOXES) {
    expected.push(
      `place${n}` as PracticeSpot,
      `lay${n}` as PracticeSpot,
      `layOdds${n}` as PracticeSpot,
      `comeOn${n}` as PracticeSpot,
      `comeOdds${n}` as PracticeSpot,
      `dcOn${n}` as PracticeSpot,
      `dcOdds${n}` as PracticeSpot,
    );
  }
  assert.equal(FELT_LEARN_SPOTS.length, expected.length);
  for (const spot of expected) {
    assert.equal(isFeltLearnSpot(spot), true, spot);
    assert.ok(FELT_LEARN_SPOTS.includes(spot), spot);
  }
  assert.equal(isFeltLearnSpot("buy6"), false);
  assert.equal(isFeltLearnSpot("buy8"), false);
  assert.equal(isFeltLearnSpot("big6"), false);
  assert.equal(isFeltLearnSpot("big8"), false);
});

test("every felt spot has min, payout, edge, working, and win/lose/push copy", () => {
  const state = fresh();
  for (const spot of FELT_LEARN_SPOTS) {
    const card = learnSpotCard(spot, state);
    assert.ok(card.title.length > 1, spot);
    assert.ok(card.facts.some((f) => f.label === "Min / increment"), spot);
    assert.ok(card.facts.some((f) => f.label === "Pays" || f.label === "Vig"), spot);
    assert.ok(card.facts.some((f) => f.label === "House edge"), spot);
    assert.ok(card.facts.some((f) => f.label === "Works"), spot);
    assert.ok(card.wins.length > 3, spot);
    assert.ok(card.loses.length > 3, spot);
    assert.ok(card.pushes.length > 1, spot);
  }
});

test("line, place, odds, field, and hard math match payouts.ts and learn.ts", () => {
  const state = fresh();
  const pass = learnSpotCard("pass", state);
  assert.equal(pass.facts.find((f) => f.label === "Pays")?.value, byId.pass.pays);
  assert.equal(pass.facts.find((f) => f.label === "House edge")?.value, "1.41%");

  const dont = learnSpotCard("dont", state);
  assert.equal(dont.facts.find((f) => f.label === "House edge")?.value, "1.36%");
  assert.match(dont.pushes, /12/);

  const p6 = learnSpotCard("place6", state);
  assert.match(p6.facts.find((f) => f.label === "Min / increment")?.value ?? "", /\$6/);
  assert.match(p6.facts.find((f) => f.label === "Pays")?.value ?? "", /7:6/);
  assert.equal(p6.facts.find((f) => f.label === "House edge")?.value, "1.52%");
  assert.equal(placePays(6, 6), 7);
  assert.equal(placeIncrement(6, 5), 6);
  assert.equal(placeIncrement(8, 10), 12);

  const p5 = learnSpotCard("place5", state);
  assert.match(p5.facts.find((f) => f.label === "Pays")?.value ?? "", /7:5/);
  assert.equal(p5.facts.find((f) => f.label === "House edge")?.value, "4.00%");
  assert.equal(placePays(5, 5), 7);

  const p4 = learnSpotCard("place4", state);
  assert.match(p4.facts.find((f) => f.label === "Pays")?.value ?? "", /9:5/);
  assert.equal(p4.facts.find((f) => f.label === "House edge")?.value, "6.67%");
  assert.equal(placePays(4, 5), 9);

  const point = { ...state, puck: { on: true as const, point: 6 as const }, bets: { ...emptyPracticeBets(), pass: 10 } };
  const odds = learnSpotCard("passOdds", point);
  assert.match(odds.facts.find((f) => f.label === "Pays")?.value ?? "", /6:5/);
  assert.equal(odds.facts.find((f) => f.label === "House edge")?.value, "0%");
  assert.equal(passOddsPays(6, 10), 12);
  assert.equal(passOddsPays(4, 10), 20);
  assert.equal(passOddsPays(5, 10), 15);
  assert.equal(dontOddsPays(4, 10), 5);

  const field = learnSpotCard("field", state);
  assert.equal(field.facts.find((f) => f.label === "House edge")?.value, "2.78%");
  assert.equal(fieldPays(2, 5, PRACTICE_TABLE), 10);
  assert.equal(fieldPays(12, 5, PRACTICE_TABLE), 15);
  assert.equal(fieldPays(3, 5, PRACTICE_TABLE), 5);

  const hard4 = learnSpotCard("hard4", state);
  assert.match(hard4.facts.find((f) => f.label === "Pays")?.value ?? "", /7:1/);
  assert.equal(hardPays(4, 5), 35);
  const hard6 = learnSpotCard("hard6", state);
  assert.match(hard6.facts.find((f) => f.label === "Pays")?.value ?? "", /9:1/);
  assert.equal(hardPays(6, 5), 45);

  const buy4 = learnSpotCard("buy4", state);
  assert.match(buy4.facts.find((f) => f.label === "Min / increment")?.value ?? "", /\$20/);
  assert.equal(buyPays(4, 20, true), 40);
  assert.equal(buyVig(20), 1);

  const lay4 = learnSpotCard("lay4", state);
  assert.match(lay4.facts.find((f) => f.label === "Pays")?.value ?? "", /1:2/);
  assert.equal(layPays(4, 10, true), 5);
});

test("place 6/8 working copy is off on the come-out by default", () => {
  const comeout = learnSpotCard("place6", fresh());
  assert.match(comeout.facts.find((f) => f.label === "Works")?.value ?? "", /Off on the come-out/);
  const point = learnSpotCard("place6", {
    ...fresh(),
    puck: { on: true, point: 8 },
  });
  assert.match(point.facts.find((f) => f.label === "Works")?.value ?? "", /Working/);
  const pass = learnSpotCard("pass", fresh());
  assert.match(pass.facts.find((f) => f.label === "Works")?.value ?? "", /Always working/);
});

test("chip explanations cover every rack denomination", () => {
  assert.deepEqual([...CHIP_VALUES], [1, 5, 10, 25, 100, 500]);
  const expect: Record<number, RegExp> = {
    1: /\$1 White chip/,
    5: /\$5 Red chip — standard table minimum unit/,
    10: /\$10 Blue chip/,
    25: /\$25 Green chip/,
    100: /\$100 Black chip/,
    500: /\$500 Purple chip/,
  };
  for (const chip of CHIP_VALUES) {
    const info = chipLearnInfo(chip);
    assert.equal(info.denom, chip);
    assert.match(info.blurb, expect[chip]);
    const card = learnCardForInspect({ kind: "chip", chip }, fresh());
    assert.match(card.note, expect[chip]);
    assert.equal(card.facts.find((f) => f.label === "Value")?.value, `$${chip}`);
  }
});

test("puck explanations are one crisp sentence", () => {
  assert.equal(puckLearnSentence({ on: false }), "Puck OFF = Come-out roll.");
  assert.equal(puckLearnSentence({ on: true, point: 6 }), "Puck ON 6 = Point is 6.");
  const off = learnCardForInspect({ kind: "puck" }, fresh());
  assert.equal(off.note, "Puck OFF = Come-out roll.");
  const on = learnCardForInspect(
    { kind: "puck" },
    { ...fresh(), puck: { on: true, point: 9 } },
  );
  assert.equal(on.note, "Puck ON 9 = Point is 9.");
});

test("key control explanations are one sentence each", () => {
  for (const [id, sentence] of Object.entries(LEARN_CONTROLS)) {
    assert.equal(sentence.includes("."), true, id);
    const card = learnCardForInspect(
      { kind: "control", id: id as keyof typeof LEARN_CONTROLS },
      fresh(),
    );
    assert.equal(card.note, sentence);
  }
});

test("inspect-vs-bet: Learn off places, Learn on inspects", () => {
  assert.equal(learnTapPlacesBet(false), true);
  assert.equal(learnTapInspects(false), false);
  assert.equal(learnTapPlacesBet(true), false);
  assert.equal(learnTapInspects(true), true);
});

test("Learn felt taps inspect in PLACE mode and act in REMOVE or on/off", () => {
  assert.equal(learnFeltTapInspects(false, false, false), false);
  assert.equal(learnFeltTapInspects(false, true, false), false);
  assert.equal(learnFeltTapInspects(false, false, true), false);
  assert.equal(learnFeltTapInspects(true, false, false), true);
  assert.equal(learnFeltTapInspects(true, true, false), false);
  assert.equal(learnFeltTapInspects(true, false, true), false);
  assert.equal(learnFeltTapInspects(true, true, true), false);
});

test("PLACE/REMOVE HUD toggle closes the info box in both directions", () => {
  assert.equal(learnInspectAfterHudModeToggle(), null);
});

test("chip tap keeps an open bet card and otherwise opens the chip card", () => {
  const bet = { kind: "spot" as const, spot: "place6" as const };
  assert.deepEqual(learnInspectAfterChipTap(bet, 25), bet);
  assert.deepEqual(learnInspectAfterChipTap({ kind: "hops" }, 25), { kind: "hops" });
  assert.deepEqual(learnInspectAfterChipTap(null, 25), { kind: "chip", chip: 25 });
  assert.deepEqual(learnInspectAfterChipTap({ kind: "chip", chip: 5 }, 25), {
    kind: "chip",
    chip: 25,
  });
  assert.deepEqual(learnInspectAfterChipTap({ kind: "puck" }, 10), { kind: "chip", chip: 10 });
  const kept = learnSpotCard("place6", { ...fresh(), chip: 25 });
  assert.equal(previewLearnPlace({ ...fresh(), chip: 25 }, "place6").button, "Place $30");
  assert.match(kept.facts.find((f) => f.label === "Min / increment")?.value ?? "", /\$30/);
});

test("$1 chip on an empty $5-min line shows next $5 to match Place $5", () => {
  const state = { ...fresh(), chip: 1, tableMin: 5 };
  const pass = learnSpotCard("pass", state);
  assert.equal(pass.facts.find((f) => f.label === "Min / increment")?.value, "$5 · next $5");
  assert.equal(previewLearnPlace(state, "pass").button, "Place $5");
  const field = learnSpotCard("field", state);
  assert.equal(field.facts.find((f) => f.label === "Min / increment")?.value, "$5 · next $5");
  const withPass = {
    ...state,
    bets: { ...emptyPracticeBets(), pass: 5 },
  };
  assert.match(
    learnSpotCard("pass", withPass).facts.find((f) => f.label === "Min / increment")?.value ?? "",
    /next \$1/,
  );
});

test("place preview uses chip increments and blocks illegal odds", () => {
  const start = fresh();
  const pass = previewLearnPlace(start, "pass");
  assert.equal(pass.legal, true);
  assert.equal(pass.amount, 5);
  assert.equal(pass.button, "Place $5");

  const place6 = previewLearnPlace(start, "place6");
  assert.equal(place6.legal, true);
  assert.equal(place6.amount, 6);
  assert.equal(place6.button, "Place $6");

  const odds = previewLearnPlace(start, "passOdds");
  assert.equal(odds.legal, false);
  assert.match(odds.reason ?? "", /point on/);

  const come = previewLearnPlace(start, "come");
  assert.equal(come.legal, false);
  assert.match(come.reason ?? "", /point is on/);

  const dontOn = previewLearnPlace(
    { ...start, puck: { on: true, point: 5 } },
    "dont",
  );
  assert.equal(dontOn.legal, false);
  assert.match(dontOn.reason ?? "", /come-out/);

  const broke = previewLearnPlace({ ...start, bank: 2, chip: 5 }, "pass");
  assert.equal(broke.legal, false);
  assert.match(broke.reason ?? "", /bank|Need/);

  const withPass = {
    ...start,
    puck: { on: true as const, point: 6 as const },
    bets: { ...emptyPracticeBets(), pass: 10 },
    chip: 25,
  };
  const takeOdds = previewLearnPlace(withPass, "passOdds");
  assert.equal(takeOdds.legal, true);
  assert.equal(takeOdds.amount, 25);

  const buy4 = previewLearnPlace(start, "buy4");
  assert.equal(buy4.legal, true);
  assert.equal(buy4.amount, 20);
  assert.equal(buy4.vig, 1);
});

test("on/off HOPS tap notes that hops stay working and does not open the modal", () => {
  assert.equal(learnHopsTapOpensModal(false, false, true), false);
  assert.equal(learnHopsTapOpensModal(true, false, true), false);
  assert.equal(learnHopsTapOpensModal(true, true, true), false);
  assert.equal(hopsOnOffTapNote(true), "Hop bets are one-roll and stay working.");
  assert.equal(hopsOnOffTapNote(false), null);
});

test("HOPS learner card explains easy and hard hop payouts and edges", () => {
  const card = learnHopsCard();
  assert.equal(card.title, "Hop Bets");
  assert.equal(card.facts.find((f) => f.label === "Easy hops")?.value, "15:1 · 11.11% house edge");
  assert.equal(card.facts.find((f) => f.label === "Hard hops")?.value, "30:1 · 13.89% house edge");
  assert.match(card.wins, /exact dice pair/);
  assert.match(card.wins, /either order/);
  assert.match(card.note, /Hop Bets window/);
  const inspect = learnCardForInspect({ kind: "hops" }, fresh());
  assert.equal(inspect.title, "Hop Bets");
  assert.equal(learnHopsTapOpensModal(false, false, false), true);
  assert.equal(learnHopsTapOpensModal(true, false, false), false);
  assert.equal(learnHopsTapOpensModal(true, true, false), true);
  assert.equal(learnHopsTapOpensModal(true, false, true), false);
  assert.equal(learnHopsTapOpensModal(false, false, true), false);
  assert.equal(hopsOnOffTapNote(true), HOPS_ONOFF_NOTE);
  assert.equal(hopsOnOffTapNote(false), null);
  assert.match(HOPS_ONOFF_NOTE, /one-roll/);
  assert.match(HOPS_ONOFF_NOTE, /stay working/);
});

test("horn and proposition edges stay at published one-roll rates", () => {
  const state = fresh();
  assert.equal(learnSpotCard("any7", state).facts.find((f) => f.label === "House edge")?.value, "16.67%");
  assert.equal(learnSpotCard("anyCraps", state).facts.find((f) => f.label === "House edge")?.value, "11.11%");
  assert.equal(learnSpotCard("yo", state).facts.find((f) => f.label === "House edge")?.value, "11.11%");
  assert.equal(learnSpotCard("two", state).facts.find((f) => f.label === "House edge")?.value, "13.89%");
  assert.equal(learnSpotCard("horn", state).facts.find((f) => f.label === "House edge")?.value, "12.50%");
  assert.equal(learnSpotCard("ce", state).facts.find((f) => f.label === "House edge")?.value, "11.11%");
});
