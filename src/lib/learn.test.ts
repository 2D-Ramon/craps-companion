import assert from "node:assert/strict";
import test from "node:test";
import {
  LEARN_BETS,
  LEARN_SECTIONS,
  LEARN_SHOOTER_TURN,
  LEARN_VIDEO,
  WALKTHROUGH_STEP_COUNT,
  WALKTHROUGH_STEPS,
  isLearnSectionId,
  walkthroughStepLabel,
} from "./learn";
import { passOddsPays, placePays } from "./payouts";
import { CRAPS_RULES } from "./rules";

test("learn hub has three education sections", () => {
  assert.deepEqual(
    LEARN_SECTIONS.map((s) => s.label),
    ["Basics", "Bets & Payouts", "Walkthrough"],
  );
  assert.equal(isLearnSectionId("walkthrough"), true);
  assert.equal(isLearnSectionId("rail"), false);
  assert.equal(isLearnSectionId("practice"), false);
});

test("learn video uses the specified YouTube id and privacy embed", () => {
  assert.equal(LEARN_VIDEO.id, "amr6AV_Ab9U");
  assert.equal(LEARN_VIDEO.embedSrc, "https://www.youtube-nocookie.com/embed/amr6AV_Ab9U");
  assert.equal(LEARN_VIDEO.watchUrl, "https://youtu.be/amr6AV_Ab9U?si=gdVEIxeTlGxBf53m");
  assert.equal(LEARN_VIDEO.title, "How to Play Craps");
});

test("bet guide lists every required wager with standard payouts", () => {
  const byId = Object.fromEntries(LEARN_BETS.map((b) => [b.id, b]));
  assert.equal(LEARN_BETS.length, 9);

  assert.equal(byId.pass.pays, "1:1");
  assert.equal(byId.pass.edge, "1.41%");

  assert.equal(byId.dont.pays, "1:1");
  assert.equal(byId.dont.edge, "1.36%");
  assert.match(byId.dont.note, /12/);

  assert.equal(byId.odds.edge, "0%");
  assert.match(byId.odds.note, /2:1/);
  assert.match(byId.odds.note, /1:2/);
  assert.match(byId.odds.note, /3:2/);
  assert.match(byId.odds.note, /2:3/);
  assert.match(byId.odds.note, /6:5/);
  assert.match(byId.odds.note, /5:6/);

  assert.match(byId.place.pays, /7:6/);
  assert.match(byId.place.pays, /7:5/);
  assert.match(byId.place.pays, /9:5/);
  assert.match(byId.place.edge, /1\.52%/);
  assert.match(byId.place.edge, /4\.00%/);
  assert.match(byId.place.edge, /6\.67%/);

  assert.match(byId.buy.note, /2:1/);
  assert.match(byId.buy.note, /5%/);
  assert.match(byId.buy.note, /up front|upfront|when the bet wins/i);

  assert.match(byId.lay.pays, /5%/);
  assert.match(byId.lay.note, /1:2/);
  assert.match(byId.lay.note, /2:3/);
  assert.match(byId.lay.note, /5:6/);

  assert.match(byId.come.note, /after the point/i);
  assert.match(byId.field.note, /2, 3, 4, 9, 10, 11/);
  assert.match(byId.field.note, /12/);
  assert.match(byId.hard.pays, /7:1/);
  assert.match(byId.hard.pays, /9:1/);
});

test("walkthrough is six steps with matching dice, puck, and payout math", () => {
  assert.equal(WALKTHROUGH_STEP_COUNT, 6);
  assert.equal(WALKTHROUGH_STEPS.length, 6);
  assert.deepEqual(
    WALKTHROUGH_STEPS.map((s) => s.n),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(walkthroughStepLabel(1), "Step 1 of 6");
  assert.equal(walkthroughStepLabel(6), "Step 6 of 6");

  for (const step of WALKTHROUGH_STEPS) {
    for (const roll of step.rolls) {
      assert.equal(roll.a + roll.b, roll.total);
    }
    assert.ok(step.why.length > 20);
    assert.ok(step.bets.length > 0);
  }

  const [s1, s2, s3, s4, s5, s6] = WALKTHROUGH_STEPS;

  assert.equal(s1.puck, "OFF");
  assert.equal(s1.rolls.length, 0);
  assert.equal(s1.bets[0]?.amount, 10);
  assert.equal(s1.result, 0);

  assert.equal(s2.puck, "ON 6");
  assert.equal(s2.rolls[0]?.total, 6);
  assert.equal(s2.rolls[0]?.a, 4);
  assert.equal(s2.rolls[0]?.b, 2);
  assert.equal(s2.bets.find((b) => b.name === "Free Odds")?.amount, 20);
  assert.equal(s2.bets.find((b) => b.name === "Place 8")?.amount, 12);

  assert.equal(s3.puck, "ON 6");
  assert.equal(s3.rolls[0]?.total, 8);
  assert.equal(placePays(8, 12), 14);
  assert.equal(s3.result, 14);

  assert.equal(s4.puck, "OFF");
  assert.equal(s4.rolls[0]?.total, 6);
  assert.equal(passOddsPays(6, 20), 24);
  assert.equal(s4.result, 34);

  assert.equal(s5.puck, "OFF");
  assert.equal(s5.rolls[0]?.total, 11);
  assert.equal(s5.rolls[0]?.a, 6);
  assert.equal(s5.rolls[0]?.b, 5);
  assert.equal(s5.result, 10);
  assert.match(s5.why, /Place 8/);
  assert.match(s5.why, /OFF/);
  assert.equal(s5.bets.find((b) => b.name.startsWith("Place 8"))?.amount, 12);

  assert.equal(s6.puck, "OFF");
  assert.equal(s6.rolls[0]?.total, 4);
  assert.equal(s6.rolls[0]?.puckAfter, "ON 4");
  assert.equal(s6.rolls[1]?.total, 7);
  assert.equal(s6.rolls[1]?.puckAfter, "OFF");
  assert.match(s6.why, /ON 4/);
  assert.equal(s6.result, -10);
});

test("basics cover Don't Pass on come-out and point phases", () => {
  const comeOut = LEARN_SHOOTER_TURN.comeOut;
  assert.equal(comeOut.puck, "Puck OFF");
  assert.equal(comeOut.kicker, "Come-out roll");
  const comeOutDont = comeOut.dont.map((b) => `${b.prefix ?? ""}${b.strong}${b.rest}`).join(" ");
  assert.match(comeOutDont, /2 or 3 wins Don't Pass/);
  assert.match(comeOutDont, /7 or 11 loses Don't Pass/);
  assert.match(comeOutDont, /12 is a push \(bar 12\)/);
  assert.match(comeOutDont, /4, 5, 6, 8, 9, or 10 sets the Point/);

  const point = LEARN_SHOOTER_TURN.point;
  assert.equal(point.puck, "Puck ON");
  assert.equal(point.kicker, "Point phase");
  const pointDont = point.dont.map((b) => `${b.prefix ?? ""}${b.strong}${b.rest}`).join(" ");
  assert.match(pointDont, /Don't Pass wins if a 7 rolls before the Point \(7-out\)/);
  assert.match(pointDont, /Don't Pass loses if the Point repeats before a 7/);
});

test("rail rules still expose all twelve discipline rules", () => {
  assert.equal(CRAPS_RULES.length, 12);
  assert.equal(CRAPS_RULES[0]?.title, "Set your win goal");
  assert.equal(CRAPS_RULES[11]?.n, 12);
});
