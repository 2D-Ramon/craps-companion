import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseInstructions, parseStrategyText } from "./parseStrategy";
import { ruleLine } from "./strategyEngine";

function dollars(kind: string, number?: number) {
  return (b: { kind: string; number?: number; dollars?: number }) =>
    b.kind === kind && b.number === number;
}

test("dollar amounts are wagers, and one line can span come-out and point", () => {
  const p = parseStrategyText(
    "Pass line $10 on the come out, then place $12 on the 6 and $12 on the 8",
  );
  assert.equal(p.comeout.length, 1);
  assert.equal(p.comeout[0].kind, "pass");
  assert.equal(p.comeout[0].dollars, 10);
  assert.deepEqual(
    p.point.filter((b) => b.kind === "place").map((b) => [b.number, b.dollars]),
    [
      [6, 12],
      [8, 12],
    ],
  );
  assert.equal(p.point.some((b) => b.kind === "place" && b.number === 10), false);
  assert.equal(p.comeout.some((b) => b.number === 10), false);
  assert.equal(p.unparsed.length, 0);
});

test("spoken dollar words are wagers too", () => {
  const p = parseStrategyText("Place the 6 for 18 dollars and the 8 for 12 bucks");
  const six = p.point.find(dollars("place", 6));
  const eight = p.point.find(dollars("place", 8));
  assert.equal(six?.dollars, 18);
  assert.equal(eight?.dollars, 12);
  assert.equal(p.point.some((b) => b.number === 18), false);
});

test("press both and either keep every number", () => {
  const both = parseStrategyText("Place 6 and 8, press both after two hits");
  assert.deepEqual(both.rules[0]?.when.numbers, [6, 8]);
  assert.equal(both.rules[0]?.when.hits, 2);
  assert.deepEqual(both.rules[0]?.action.numbers, [6, 8]);
  assert.equal(both.rules[0]?.action.target, "place");
  assert.match(ruleLine(both.rules[0]), /If 6 or 8 hits twice → Press Place 6 and 8/);

  const after = parseStrategyText("After two hits on 6 and 8, press both");
  assert.deepEqual(after.rules[0]?.when.numbers, [6, 8]);
  assert.deepEqual(after.rules[0]?.action.numbers, [6, 8]);

  const either = parseStrategyText("Place the 5 and 9, if either hits twice press it");
  assert.deepEqual(either.rules[0]?.when.numbers, [5, 9]);
  assert.equal(either.rules[0]?.when.hits, 2);
  assert.equal(either.rules[0]?.action.target, "this");
});

test("buy, lay, field, pass, come, and hard rules keep their bet type", () => {
  const buy = parseStrategyText("Buy the 4 and 10, if the 4 hits press it");
  assert.deepEqual(
    buy.point.filter((b) => b.kind === "buy").map((b) => b.number),
    [4, 10],
  );
  assert.equal(buy.point.some((b) => b.kind === "place"), false);
  assert.equal(buy.rules[0]?.action.target, "buy");
  assert.equal(buy.rules[0]?.action.number, 4);

  const field = parseStrategyText("If 11 rolls, press the field");
  assert.equal(field.rules[0]?.when.kind, "roll");
  assert.deepEqual(field.rules[0]?.when.numbers, [11]);
  assert.equal(field.rules[0]?.action.target, "field");
  assert.equal(field.point.some((b) => b.kind === "place"), false);
  assert.match(ruleLine(field.rules[0]), /If 11 rolls → Press Field/);

  const made = parseStrategyText("When the point is made, press the pass line");
  assert.equal(made.rules[0]?.when.kind, "pointMade");
  assert.equal(made.rules[0]?.action.target, "pass");
  assert.equal(made.comeout.some((b) => b.kind === "pass"), true);

  const set = parseStrategyText("When the point is set, press place 6");
  assert.equal(set.rules[0]?.when.kind, "pointSet");
  assert.equal(set.rules[0]?.action.target, "place");
  assert.equal(set.rules[0]?.action.number, 6);
});

test("ordinal hits and take the field down become a real rule", () => {
  const iron = parseStrategyText("Iron cross, take the field down after the second hit");
  assert.deepEqual(
    iron.point.filter((b) => b.kind === "place").map((b) => b.number),
    [5, 6, 8],
  );
  assert.equal(iron.point.some((b) => b.kind === "field"), true);
  assert.equal(iron.rules.length, 1);
  assert.equal(iron.rules[0]?.when.kind, "hitsCount");
  assert.equal(iron.rules[0]?.when.hits, 2);
  assert.deepEqual(iron.rules[0]?.when.numbers, [5, 6, 8]);
  assert.equal(iron.rules[0]?.action.kind, "takeDown");
  assert.equal(iron.rules[0]?.action.target, "field");
  assert.equal(iron.unparsed.length, 0);

  const inside = parseStrategyText("Place inside numbers, regress after three hits");
  assert.deepEqual(
    inside.point.filter((b) => b.kind === "place").map((b) => b.number),
    [5, 6, 8, 9],
  );
  assert.equal(inside.rules[0]?.action.kind, "regress");
  assert.equal(inside.rules[0]?.action.target, "place");
  assert.deepEqual(inside.rules[0]?.action.numbers, [5, 6, 8, 9]);
  assert.equal(inside.rules[0]?.when.hits, 3);
});

test("hard ways and three point molly are bets, not guessed place numbers", () => {
  const hard = parseStrategyText("Bet hard 8 for $5");
  assert.equal(hard.point.length, 1);
  assert.equal(hard.point[0]?.kind, "hard");
  assert.equal(hard.point[0]?.number, 8);
  assert.equal(hard.point[0]?.dollars, 5);
  assert.equal(hard.point.some((b) => b.kind === "place"), false);
  assert.equal(hard.unparsed.length, 0);

  const molly = parseStrategyText("Three point molly");
  assert.equal(molly.comeout.some((b) => b.kind === "pass" && b.odds), true);
  assert.equal(molly.point.some((b) => b.kind === "come" && b.odds), true);
  assert.equal(molly.name, "Three Point Molly");
  assert.equal(molly.unparsed.length, 0);
});

test("a press amount the editor cannot store is flagged, and dead actions are not guessed", () => {
  const press = parseStrategyText("Place the 6 for $18. If 6 hits, press to $30");
  assert.equal(press.point.find((b) => b.kind === "place" && b.number === 6)?.dollars, 18);
  assert.equal(press.rules[0]?.when.kind, "hit");
  assert.equal(press.rules[0]?.action.kind, "press");
  assert.equal(press.rules[0]?.action.target, "place");
  assert.equal(press.rules[0]?.action.number, 6);
  assert.ok(press.unparsed.some((u) => u.includes("$30")));

  const same = parseStrategyText("Place 6 and 8, same bet and collect");
  assert.equal(same.rules.length, 0);
  assert.ok(same.unparsed.some((u) => /same bet/i.test(u)));
  assert.equal(
    same.point.filter((b) => b.kind === "place").map((b) => b.number).join(","),
    "6,8",
  );
});

test("the placeholder example reads the way the editor says it", () => {
  const p = parseInstructions([
    "On come out, pass line",
    "When the point is on, place 6 and 8. If 6 hits twice, press.",
  ]);
  assert.equal(p.comeout.some((b) => b.kind === "pass"), true);
  assert.deepEqual(
    p.point.filter((b) => b.kind === "place").map((b) => b.number),
    [6, 8],
  );
  assert.equal(p.rules.length, 1);
  assert.equal(ruleLine(p.rules[0]), "If 6 hits twice → Press Place 6");
  assert.equal(p.unparsed.length, 0);
});

test("the AI prompt lists buy, lay, come, hard ways, and dollars", () => {
  const src = readFileSync(new URL("../app/api/strategy-parse/route.ts", import.meta.url), "utf8");
  assert.match(src, /buy \(4,5,9,10\)/);
  assert.match(src, /lay \(4,5,6,8,9,10\)/);
  assert.match(src, /come, hard \(4,6,8,10\)/);
  assert.match(src, /Never treat a dollar amount as a box/);
  assert.match(src, /unparsed/);
});
