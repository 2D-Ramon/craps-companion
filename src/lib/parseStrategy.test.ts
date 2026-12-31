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
  assert.match(ruleLine(both.rules[0]), /If any of 6, 8 hits twice total → Press Place 6 and 8/);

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
  assert.equal(ruleLine(made.rules[0]), "When the point is made → Press Pass line");

  const set = parseStrategyText("When the point is set, press place 6");
  assert.equal(set.rules[0]?.when.kind, "pointSet");
  assert.equal(set.rules[0]?.action.target, "place");
  assert.equal(set.rules[0]?.action.number, 6);
  assert.equal(ruleLine(set.rules[0]), "When the point is set → Press Place 6");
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
  assert.equal(ruleLine(p.rules[0]), "If any of 6 hits twice total → Press Place 6");
  assert.equal(p.unparsed.length, 0);
});

test("seven-out, come-out, and point-on rules keep their triggers", () => {
  const reset = parseStrategyText("Place across. On seven-out, reset.");
  assert.equal(reset.rules[0]?.when.kind, "sevenOut");
  assert.equal(reset.rules[0]?.action.kind, "reset");
  assert.equal(ruleLine(reset.rules[0]), "On seven-out → Reset to starting bets");
  assert.equal(reset.unparsed.length, 0);

  const whileOn = parseStrategyText("Pass line $10. While the point is on, put up hard 8.");
  assert.equal(whileOn.comeout[0]?.dollars, 10);
  assert.equal(whileOn.rules[0]?.when.kind, "pointOn");
  assert.equal(whileOn.rules[0]?.action.kind, "putUp");
  assert.equal(whileOn.rules[0]?.action.target, "hard");
  assert.equal(whileOn.rules[0]?.action.number, 8);
  assert.equal(whileOn.unparsed.length, 0);

  const whenOn = parseStrategyText("When the point is on, put up hard 8.");
  assert.equal(whenOn.rules[0]?.when.kind, "pointOn");
  assert.equal(ruleLine(whenOn.rules[0]), "While the point is on → Put up Hard 8");
  assert.equal(whenOn.unparsed.length, 0);

  const comeOut = parseStrategyText("Pass line. On come out, press pass line.");
  assert.equal(comeOut.rules[0]?.when.kind, "comeout");
  assert.equal(comeOut.rules[0]?.action.kind, "press");
  assert.equal(comeOut.rules[0]?.action.target, "pass");
  assert.equal(ruleLine(comeOut.rules[0]), "On come out → Press Pass line");
  assert.equal(comeOut.unparsed.length, 0);
});

test("multi-number hardways and come wagers keep every number and dollar", () => {
  const shared = parseStrategyText("$5 hard 6 and 8");
  assert.deepEqual(
    shared.point.filter((b) => b.kind === "hard").map((b) => [b.number, b.dollars]),
    [
      [6, 5],
      [8, 5],
    ],
  );

  const list = parseStrategyText("Hard 4, 6, 8, and 10 for $5");
  assert.deepEqual(
    list.point.filter((b) => b.kind === "hard").map((b) => [b.number, b.dollars]),
    [
      [4, 5],
      [6, 5],
      [8, 5],
      [10, 5],
    ],
  );

  const each = parseStrategyText("$5 hard 6 and $5 hard 8");
  assert.deepEqual(
    each.point.filter((b) => b.kind === "hard").map((b) => [b.number, b.dollars]),
    [
      [6, 5],
      [8, 5],
    ],
  );

  const come = parseStrategyText("$15 come bet with $30 odds");
  assert.equal(come.point[0]?.kind, "come");
  assert.equal(come.point[0]?.dollars, 15);
  assert.equal(come.point[0]?.odds, true);
  assert.equal(come.unparsed.length, 0);
});

test("a rule's trigger numbers stay separate from the bet it acts on", () => {
  const press = parseStrategyText("Place 6 and 8. If 6 hits, press place 8.");
  assert.deepEqual(press.rules[0]?.when.numbers, [6]);
  assert.equal(press.rules[0]?.action.target, "place");
  assert.equal(press.rules[0]?.action.number, 8);
  assert.equal(press.rules[0]?.action.numbers, undefined);
  assert.equal(ruleLine(press.rules[0]), "If 6 hits → Press Place 8");

  const lay = parseStrategyText("Lay 4. If 7 rolls, press lay 4.");
  assert.deepEqual(lay.rules[0]?.when.numbers, [7]);
  assert.equal(lay.rules[0]?.when.kind, "roll");
  assert.equal(lay.rules[0]?.action.target, "lay");
  assert.equal(lay.rules[0]?.action.number, 4);
  assert.equal(ruleLine(lay.rules[0]), "If 7 rolls → Press Lay 4");

  const down = parseStrategyText("Lay 4 and 10. If 7 rolls, take down lay 10.");
  assert.deepEqual(down.rules[0]?.when.numbers, [7]);
  assert.equal(down.rules[0]?.action.kind, "takeDown");
  assert.equal(down.rules[0]?.action.target, "lay");
  assert.equal(down.rules[0]?.action.number, 10);
  assert.equal(ruleLine(down.rules[0]), "If 7 rolls → Take down Lay 10");
});

test("dollars stay on their own bet, and one amount covers every number in the clause", () => {
  const mixed = parseStrategyText(
    "When the point is on, place $12 on the 6 and $12 on the 8, come bet with odds, $5 hard 6.",
  );
  assert.equal(mixed.point.find((b) => b.kind === "place" && b.number === 6)?.dollars, 12);
  assert.equal(mixed.point.find((b) => b.kind === "place" && b.number === 8)?.dollars, 12);
  assert.equal(mixed.point.find((b) => b.kind === "hard" && b.number === 6)?.dollars, 5);
  assert.equal(mixed.point.find((b) => b.kind === "come")?.odds, true);
  assert.equal(mixed.comeout.some((b) => b.kind === "place"), false);

  assert.deepEqual(
    parseStrategyText("Place $12 on 6 and 8").point.map((b) => [b.kind, b.number, b.dollars]),
    [
      ["place", 6, 12],
      ["place", 8, 12],
    ],
  );
  assert.deepEqual(
    parseStrategyText("Buy $25 on 4 and 10").point.map((b) => [b.kind, b.number, b.dollars]),
    [
      ["buy", 4, 25],
      ["buy", 10, 25],
    ],
  );
  assert.deepEqual(
    parseStrategyText("Lay $40 on 4 and 10").point.map((b) => [b.kind, b.number, b.dollars]),
    [
      ["lay", 4, 40],
      ["lay", 10, 40],
    ],
  );
});

test("shorthand and shared amounts keep the dollar on every bet in the group", () => {
  function dollarsOf(text: string, kind: string) {
    const parsed = parseStrategyText(text);
    return [...parsed.comeout, ...parsed.point]
      .filter((b) => b.kind === kind)
      .map((b) => [b.number ?? "", b.dollars]);
  }

  assert.deepEqual(dollarsOf("$10 iron cross", "place"), [
    [5, 10],
    [6, 10],
    [8, 10],
  ]);
  assert.deepEqual(dollarsOf("$10 iron cross", "field"), [["", 10]]);

  assert.deepEqual(dollarsOf("$10 inside numbers", "place"), [
    [5, 10],
    [6, 10],
    [8, 10],
    [9, 10],
  ]);
  assert.deepEqual(dollarsOf("Place $12 inside", "place"), [
    [5, 12],
    [6, 12],
    [8, 12],
    [9, 12],
  ]);
  assert.deepEqual(dollarsOf("$10 across", "place"), [
    [4, 10],
    [5, 10],
    [6, 10],
    [8, 10],
    [9, 10],
    [10, 10],
  ]);
  assert.deepEqual(dollarsOf("Place $12 across", "place"), [
    [4, 12],
    [5, 12],
    [6, 12],
    [8, 12],
    [9, 12],
    [10, 12],
  ]);
  assert.deepEqual(dollarsOf("$5 outside numbers", "place"), [
    [4, 5],
    [5, 5],
    [9, 5],
    [10, 5],
  ]);

  const molly = parseStrategyText("$10 three point molly");
  assert.equal(molly.comeout.find((b) => b.kind === "pass")?.dollars, 10);
  assert.equal(molly.point.find((b) => b.kind === "come")?.dollars, 10);

  assert.deepEqual(dollarsOf("$5 hardways", "hard"), [
    [4, 5],
    [6, 5],
    [8, 5],
    [10, 5],
  ]);
  assert.deepEqual(dollarsOf("$10 hardways", "hard"), [
    [4, 10],
    [6, 10],
    [8, 10],
    [10, 10],
  ]);
  assert.deepEqual(dollarsOf("$5 hard 4 and hard 10", "hard"), [
    [4, 5],
    [10, 5],
  ]);
  assert.deepEqual(dollarsOf("$5 on hard 6 and hard 8", "hard"), [
    [6, 5],
    [8, 5],
  ]);
  assert.deepEqual(dollarsOf("$12 on the 6 and 8", "place"), [
    [6, 12],
    [8, 12],
  ]);

  const field = parseStrategyText("$10 field and place 6");
  assert.equal(field.point.find((b) => b.kind === "field")?.dollars, 10);
  assert.equal(field.point.find((b) => b.kind === "place" && b.number === 6)?.dollars, 10);

  const mixed = parseStrategyText(
    "When the point is on, place $12 on the 6 and $12 on the 8, come bet with odds, $5 hard 6",
  );
  assert.equal(mixed.point.find((b) => b.kind === "place" && b.number === 6)?.dollars, 12);
  assert.equal(mixed.point.find((b) => b.kind === "place" && b.number === 8)?.dollars, 12);
  assert.equal(mixed.point.find((b) => b.kind === "hard" && b.number === 6)?.dollars, 5);
});

test("a comma before when switches from come-out to point", () => {
  const p = parseStrategyText("On come out, pass line $10, when the point is on, place $12 on 6 and 8");
  assert.equal(p.comeout.length, 1);
  assert.equal(p.comeout[0]?.kind, "pass");
  assert.equal(p.comeout[0]?.dollars, 10);
  assert.equal(p.comeout.some((b) => b.kind === "place"), false);
  assert.deepEqual(
    p.point.filter((b) => b.kind === "place").map((b) => [b.number, b.dollars]),
    [
      [6, 12],
      [8, 12],
    ],
  );
});

test("the AI prompt lists buy, lay, come, hard ways, and dollars", () => {
  const src = readFileSync(new URL("../app/api/strategy-parse/route.ts", import.meta.url), "utf8");
  assert.match(src, /buy \(4,5,9,10\)/);
  assert.match(src, /lay \(4,5,6,8,9,10\)/);
  assert.match(src, /come, dc \(Don't Come\), hard \(4,6,8,10\)/);
  assert.match(src, /when.kind: comeout \| pointOn \| pointSet \| pointMade \| sevenOut \| hit \| hitsCount \| lose \| roll/);
  assert.match(src, /Never treat a dollar amount as a box/);
  assert.match(src, /unparsed/);
  assert.match(src, /oddsDollars/);
  assert.match(src, /oddsByPoint/);
  assert.match(src, /onPoints/);
  assert.match(src, /onlyOnPoints/);
  assert.match(src, /action\.dollars/);
  assert.match(src, /pointOdds/);
  assert.match(src, /betPoint/);
  assert.match(src, /amountsByPair/);
  assert.match(src, /4-10/);
  assert.match(src, /lay \$40 odds/);
  assert.match(src, /place the point \$10 on 4 and 10/);
  assert.match(src, /take the odds down on the point/);
  assert.match(src, /take my odds down behind the point/);
  assert.match(src, /Remove don't pass odds on the point/);
  assert.match(src, /\{"4\/10":0,"5\/9":0,"6\/8":0\}/);
  assert.match(src, /pressAmount/);
  assert.match(src, /pressAmountsByNumber/);
  assert.match(src, /pressTimes/);
  assert.match(src, /press \$5/);
});

test("point-conditional place instructions become onPoints bets, not extra numbers", () => {
  const one = parseStrategyText("If the point is 6, place $12 on the 8.");
  assert.equal(one.point.length, 1);
  assert.equal(one.point[0]?.kind, "place");
  assert.equal(one.point[0]?.number, 8);
  assert.equal(one.point[0]?.dollars, 12);
  assert.deepEqual(one.point[0]?.onPoints, [6]);
  assert.equal(one.point.some((b) => b.number === 6), false);
  assert.equal(one.rules.length, 0);
  assert.equal(one.unparsed.length, 0);

  const both = parseStrategyText(
    "If the point is 6, place $12 on the 8. If the point is 8, place $12 on the 6.",
  );
  assert.deepEqual(
    both.point.map((b) => [b.kind, b.number, b.dollars, b.onPoints]),
    [
      ["place", 8, 12, [6]],
      ["place", 6, 12, [8]],
    ],
  );
  assert.equal(both.unparsed.length, 0);

  const pair = parseStrategyText("If the point is 4 or 10, place $12 on the 6 and 8.");
  assert.deepEqual(
    pair.point.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [6, 12, [4, 10]],
      [8, 12, [4, 10]],
    ],
  );
  assert.equal(pair.point.some((b) => b.number === 4 || b.number === 10), false);
  assert.equal(pair.unparsed.length, 0);
});

test("point-conditional rules keep onlyOnPoints and putUp dollars", () => {
  const hit = parseStrategyText("If 8 hits when the point is 6, press Place 8.");
  assert.equal(hit.rules[0]?.when.kind, "hit");
  assert.deepEqual(hit.rules[0]?.when.numbers, [8]);
  assert.deepEqual(hit.rules[0]?.when.onlyOnPoints, [6]);
  assert.equal(hit.rules[0]?.action.kind, "press");
  assert.equal(hit.rules[0]?.action.number, 8);
  assert.equal(ruleLine(hit.rules[0]!), "If 8 hits while point is 6 → Press Place 8");
  assert.equal(hit.unparsed.length, 0);

  const whileHit = parseStrategyText("If 8 hits while the point is 6, press Place 8.");
  assert.deepEqual(whileHit.rules[0]?.when.onlyOnPoints, [6]);
  assert.deepEqual(whileHit.rules[0]?.when.numbers, [8]);

  const multi = parseStrategyText("If 8 hits when point is 4 or 10, press Place 8.");
  assert.deepEqual(multi.rules[0]?.when.onlyOnPoints, [4, 10]);
  assert.equal(ruleLine(multi.rules[0]!), "If 8 hits while point is 4 or 10 → Press Place 8");

  const put = parseStrategyText("If point is 4 or 10, put up Place 6 $12.");
  assert.equal(put.rules[0]?.when.kind, "pointOn");
  assert.deepEqual(put.rules[0]?.when.onlyOnPoints, [4, 10]);
  assert.equal(put.rules[0]?.action.kind, "putUp");
  assert.equal(put.rules[0]?.action.target, "place");
  assert.equal(put.rules[0]?.action.number, 6);
  assert.equal(put.rules[0]?.action.dollars, 12);
  assert.equal(put.point.length, 0);
  assert.equal(ruleLine(put.rules[0]!), "If point is 4 or 10 → Put up Place 6 $12");
  assert.equal(put.unparsed.length, 0);

  const spoken = parseStrategyText("If point is 4 or 10, put up $12 on 6.");
  assert.equal(spoken.rules[0]?.action.kind, "putUp");
  assert.equal(spoken.rules[0]?.action.target, "place");
  assert.equal(spoken.rules[0]?.action.number, 6);
  assert.equal(spoken.rules[0]?.action.dollars, 12);
  assert.deepEqual(spoken.rules[0]?.when.onlyOnPoints, [4, 10]);
  assert.equal(spoken.unparsed.length, 0);

  const mixed = parseStrategyText(
    "If the point is 6, place $12 on the 8. If 8 hits when the point is 6, press Place 8. If point is 4 or 10, put up Place 6 $12.",
  );
  assert.deepEqual(
    mixed.point.filter((b) => b.kind === "place").map((b) => [b.number, b.dollars, b.onPoints]),
    [[8, 12, [6]]],
  );
  assert.equal(mixed.rules.length, 2);
  assert.equal(mixed.unparsed.length, 0);
});

test("by-point odds phrases stay on the named bet and do not become place bets", () => {
  const dont = parseStrategyText(
    "don't pass $10 with $20 odds on 4 and 10, $30 on 5 and 9, $24 on 6 and 8",
  );
  assert.equal(dont.comeout[0]?.kind, "dont");
  assert.equal(dont.comeout[0]?.dollars, 10);
  assert.deepEqual(dont.comeout[0]?.oddsByPoint, { "4/10": 20, "5/9": 30, "6/8": 24 });
  assert.equal(dont.comeout[0]?.oddsDollars, undefined);
  assert.equal(dont.point.some((b) => b.kind === "place"), false);
  assert.equal(dont.place.length, 0);
  assert.equal(dont.unparsed.length, 0);

  const pass = parseStrategyText("pass line $10 with $20 odds on 4/10, $30 on 5/9");
  assert.equal(pass.comeout[0]?.kind, "pass");
  assert.equal(pass.comeout[0]?.dollars, 10);
  assert.deepEqual(pass.comeout[0]?.oddsByPoint, { "4/10": 20, "5/9": 30 });
  assert.equal(pass.comeout[0]?.oddsByPoint?.["6/8"], undefined);
  assert.equal(pass.point.some((b) => b.kind === "place"), false);

  const come = parseStrategyText("come $10 with $20 odds on 4/10");
  assert.equal(come.point[0]?.kind, "come");
  assert.equal(come.point[0]?.dollars, 10);
  assert.deepEqual(come.point[0]?.oddsByPoint, { "4/10": 20 });
  assert.equal(come.point.some((b) => b.kind === "place"), false);

  const slash = parseStrategyText("$20 odds on 4/10");
  assert.deepEqual(slash.comeout[0]?.oddsByPoint, { "4/10": 20 });
  assert.equal(slash.point.some((b) => b.kind === "place"), false);

  const spoken = parseStrategyText("odds $20 on 6 and 8");
  assert.deepEqual(spoken.comeout[0]?.oddsByPoint, { "6/8": 20 });
  assert.equal(spoken.point.some((b) => b.kind === "place" && (b.number === 6 || b.number === 8)), false);
  assert.equal(spoken.place.includes(6) || spoken.place.includes(8), false);

  const leak = parseStrategyText("don't pass $10 with $20 odds on 4 and 10");
  assert.equal(leak.point.some((b) => b.kind === "place"), false);
  assert.equal(leak.comeout.some((b) => b.kind === "place"), false);

  const both = parseStrategyText(
    "pass line $10 with $20 odds on 4/10 and come $10 with $30 odds on 5/9",
  );
  assert.deepEqual(both.comeout.find((b) => b.kind === "pass")?.oddsByPoint, { "4/10": 20 });
  assert.deepEqual(both.point.find((b) => b.kind === "come")?.oddsByPoint, { "5/9": 30 });
  assert.equal(both.comeout.find((b) => b.kind === "pass")?.oddsByPoint?.["5/9"], undefined);
  assert.equal(both.point.find((b) => b.kind === "come")?.oddsByPoint?.["4/10"], undefined);
  assert.equal(both.point.some((b) => b.kind === "place"), false);
});

test("spoken and typed odds amounts stay on the odds, not the flat", () => {
  const pass = parseStrategyText("pass line $10 with $20 odds");
  assert.equal(pass.comeout[0]?.kind, "pass");
  assert.equal(pass.comeout[0]?.dollars, 10);
  assert.equal(pass.comeout[0]?.odds, true);
  assert.equal(pass.comeout[0]?.oddsDollars, 20);
  assert.equal(pass.unparsed.length, 0);

  const come = parseStrategyText("come $10 with $15 odds");
  assert.equal(come.point[0]?.kind, "come");
  assert.equal(come.point[0]?.dollars, 10);
  assert.equal(come.point[0]?.odds, true);
  assert.equal(come.point[0]?.oddsDollars, 15);

  const dont = parseStrategyText("don't pass $10 with $30 odds");
  assert.equal(dont.comeout[0]?.kind, "dont");
  assert.equal(dont.comeout[0]?.dollars, 10);
  assert.equal(dont.comeout[0]?.odds, true);
  assert.equal(dont.comeout[0]?.oddsDollars, 30);

  const max = parseStrategyText("pass line $10 with max odds");
  assert.equal(max.comeout[0]?.dollars, 10);
  assert.equal(max.comeout[0]?.odds, true);
  assert.equal(max.comeout[0]?.oddsDollars, undefined);

  const spoken = parseStrategyText("pass line 10 dollars with 20 dollars odds");
  assert.equal(spoken.comeout[0]?.dollars, 10);
  assert.equal(spoken.comeout[0]?.oddsDollars, 20);

  const none = parseStrategyText("pass line $10 with no odds");
  assert.equal(none.comeout[0]?.odds, false);
  assert.equal(none.comeout[0]?.oddsDollars, undefined);
});

test("three point molly keeps the flat wager separate from custom odds", () => {
  for (const text of [
    "three point molly $10 with $20 odds",
    "$10 three point molly with $20 odds",
  ]) {
    const p = parseStrategyText(text);
    const pass = p.comeout.find((b) => b.kind === "pass");
    const come = p.point.find((b) => b.kind === "come");
    assert.equal(pass?.dollars, 10, text);
    assert.equal(pass?.odds, true, text);
    assert.equal(pass?.oddsDollars, 20, text);
    assert.equal(come?.dollars, 10, text);
    assert.equal(come?.odds, true, text);
    assert.equal(come?.oddsDollars, 20, text);
  }

  const oddsOnly = parseStrategyText("three point molly with $20 odds");
  const pass = oddsOnly.comeout.find((b) => b.kind === "pass");
  const come = oddsOnly.point.find((b) => b.kind === "come");
  assert.equal(pass?.dollars, undefined);
  assert.equal(pass?.odds, true);
  assert.equal(pass?.oddsDollars, 20);
  assert.equal(come?.dollars, undefined);
  assert.equal(come?.odds, true);
  assert.equal(come?.oddsDollars, 20);
});

test("odds amounts and no-odds stay on the bet they name", () => {
  const both = parseStrategyText("pass line $10 with $20 odds and come $10 with $15 odds");
  assert.equal(both.comeout.find((b) => b.kind === "pass")?.dollars, 10);
  assert.equal(both.comeout.find((b) => b.kind === "pass")?.oddsDollars, 20);
  assert.equal(both.point.find((b) => b.kind === "come")?.dollars, 10);
  assert.equal(both.point.find((b) => b.kind === "come")?.odds, true);
  assert.equal(both.point.find((b) => b.kind === "come")?.oddsDollars, 15);

  const flipped = parseStrategyText("come $10 with $15 odds and pass line $10 with $20 odds");
  assert.equal(flipped.point.find((b) => b.kind === "come")?.dollars, 10);
  assert.equal(flipped.point.find((b) => b.kind === "come")?.oddsDollars, 15);
  assert.equal(flipped.comeout.find((b) => b.kind === "pass")?.dollars, 10);
  assert.equal(flipped.comeout.find((b) => b.kind === "pass")?.oddsDollars, 20);

  const maxThenCome = parseStrategyText("pass line $10 with max odds and come $10 with $15 odds");
  assert.equal(maxThenCome.comeout.find((b) => b.kind === "pass")?.dollars, 10);
  assert.equal(maxThenCome.comeout.find((b) => b.kind === "pass")?.odds, true);
  assert.equal(maxThenCome.comeout.find((b) => b.kind === "pass")?.oddsDollars, undefined);
  assert.equal(maxThenCome.point.find((b) => b.kind === "come")?.dollars, 10);
  assert.equal(maxThenCome.point.find((b) => b.kind === "come")?.odds, true);
  assert.equal(maxThenCome.point.find((b) => b.kind === "come")?.oddsDollars, 15);

  const mixed = parseStrategyText("pass line $10 no odds and come $10 with $15 odds");
  assert.equal(mixed.comeout.find((b) => b.kind === "pass")?.dollars, 10);
  assert.equal(mixed.comeout.find((b) => b.kind === "pass")?.odds, false);
  assert.equal(mixed.point.find((b) => b.kind === "come")?.dollars, 10);
  assert.equal(mixed.point.find((b) => b.kind === "come")?.odds, true);
  assert.equal(mixed.point.find((b) => b.kind === "come")?.oddsDollars, 15);
});

test("and-when and and-if point clauses keep their own point filters", () => {
  const bets = parseStrategyText(
    "When the point is 4 or 10, place $12 on 6 and when the point is 6, place $12 on 8",
  );
  assert.deepEqual(
    bets.point.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [6, 12, [4, 10]],
      [8, 12, [6]],
    ],
  );
  assert.equal(bets.unparsed.length, 0);

  const comma = parseStrategyText(
    "When the point is 4 or 10, place $12 on 6, when the point is 6, place $12 on 8",
  );
  assert.deepEqual(
    comma.point.map((b) => [b.number, b.onPoints]),
    [
      [6, [4, 10]],
      [8, [6]],
    ],
  );

  const rules = parseStrategyText(
    "If 8 hits when the point is 6, press Place 8 and if 6 hits when the point is 8, press Place 6",
  );
  assert.equal(rules.rules.length, 2);
  assert.deepEqual(rules.rules[0]?.when.numbers, [8]);
  assert.deepEqual(rules.rules[0]?.when.onlyOnPoints, [6]);
  assert.equal(rules.rules[0]?.action.number, 8);
  assert.deepEqual(rules.rules[1]?.when.numbers, [6]);
  assert.deepEqual(rules.rules[1]?.when.onlyOnPoints, [8]);
  assert.equal(rules.rules[1]?.action.number, 6);
  assert.equal(rules.unparsed.length, 0);
});

test("slash and ampersand point pairs stay on the filter and do not spawn place bets", () => {
  for (const [phrase, points] of [
    ["4/10", [4, 10]],
    ["5/9", [5, 9]],
    ["6/8", [6, 8]],
    ["4 & 10", [4, 10]],
  ] as const) {
    const bet = parseStrategyText(`If point is ${phrase}, place $12 on 6`);
    assert.equal(bet.point.length, 1, phrase);
    assert.equal(bet.point[0]?.number, 6, phrase);
    assert.equal(bet.point[0]?.dollars, 12, phrase);
    assert.deepEqual(bet.point[0]?.onPoints, [...points], phrase);
    assert.equal(bet.point.some((b) => b.number !== 6), false, phrase);

    const rule = parseStrategyText(`If 8 hits when point is ${phrase}, press Place 8`);
    assert.deepEqual(rule.rules[0]?.when.numbers, [8], phrase);
    assert.deepEqual(rule.rules[0]?.when.onlyOnPoints, [...points], phrase);
    assert.equal(rule.rules[0]?.action.number, 8, phrase);
    assert.equal(rule.unparsed.length, 0, phrase);
  }
});

test("a roll trigger stays a roll rule when a point condition is also named", () => {
  const p = parseStrategyText("On roll 11 when the point is 6, put up $15 field");
  assert.equal(p.rules[0]?.when.kind, "roll");
  assert.deepEqual(p.rules[0]?.when.numbers, [11]);
  assert.deepEqual(p.rules[0]?.when.onlyOnPoints, [6]);
  assert.equal(p.rules[0]?.action.kind, "putUp");
  assert.equal(p.rules[0]?.action.target, "field");
  assert.equal(p.rules[0]?.action.dollars, 15);
  assert.equal(p.unparsed.length, 0);
});

test("trailing point conditions joined by comma or and keep each bet's own points", () => {
  const comma = parseStrategyText(
    "Place $12 on 6 when the point is 4 or 10, place $12 on 8 when the point is 6",
  );
  assert.deepEqual(
    comma.point.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [6, 12, [4, 10]],
      [8, 12, [6]],
    ],
  );
  assert.equal(comma.unparsed.length, 0);

  const andPlace = parseStrategyText(
    "Place $12 on 6 when the point is 4 or 10 and place $12 on 8 when the point is 6",
  );
  assert.deepEqual(
    andPlace.point.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [6, 12, [4, 10]],
      [8, 12, [6]],
    ],
  );
  assert.equal(andPlace.unparsed.length, 0);

  const leading = parseStrategyText(
    "When the point is 4 or 10, place $12 on 6 and place $12 on 8 when the point is 6",
  );
  assert.deepEqual(
    leading.point.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [6, 12, [4, 10]],
      [8, 12, [6]],
    ],
  );
  assert.equal(leading.unparsed.length, 0);
});

test("bet and any hit phrasing set hitsCountOnly", () => {
  const bets = parseStrategyText("Place 6 and 8, if 6 or 8 hits 4 times on numbers I have bets on press both");
  assert.equal(bets.rules[0]?.when.kind, "hitsCount");
  assert.equal(bets.rules[0]?.when.hitsCountOnly, "bet");

  const only = parseStrategyText("Place 6 and 8, after 2 hits only my bets press both");
  assert.equal(only.rules[0]?.when.hitsCountOnly, "bet");

  const anyOf = parseStrategyText("Place 6 and 8, if any of 6 or 8 hits 4 times total press both");
  assert.equal(anyOf.rules[0]?.when.hitsCountOnly, "any");

  const whether = parseStrategyText("Place 6 and 8, if 6 or 8 hits 4 times whether or not I have a bet press both");
  assert.equal(whether.rules[0]?.when.hitsCountOnly, "any");

  const plain = parseStrategyText("Place 6 and 8, press both after two hits");
  assert.equal(plain.rules[0]?.when.hitsCountOnly, undefined);
});

test("total and each hit phrasing set hitsMode", () => {
  const totalTimes = parseStrategyText("Place 6 and 8, if they hit a total of 4 times press both");
  assert.equal(totalTimes.rules[0]?.when.kind, "hitsCount");
  assert.equal(totalTimes.rules[0]?.when.hits, 4);
  assert.equal(totalTimes.rules[0]?.when.hitsMode, "total");
  assert.deepEqual(totalTimes.rules[0]?.when.numbers, [6, 8]);

  const hitsTotal = parseStrategyText("Place 6 and 8, after 4 hits total press both");
  assert.equal(hitsTotal.rules[0]?.when.kind, "hitsCount");
  assert.equal(hitsTotal.rules[0]?.when.hits, 4);
  assert.equal(hitsTotal.rules[0]?.when.hitsMode, "total");

  const totalHits = parseStrategyText("Place 6 and 8, after 4 total hits press both");
  assert.equal(totalHits.rules[0]?.when.hits, 4);
  assert.equal(totalHits.rules[0]?.when.hitsMode, "total");

  const each = parseStrategyText("Place 6 and 8, if 6 or 8 hits 4 times each press both");
  assert.equal(each.rules[0]?.when.kind, "hitsCount");
  assert.equal(each.rules[0]?.when.hits, 4);
  assert.equal(each.rules[0]?.when.hitsMode, "each");
  assert.deepEqual(each.rules[0]?.when.numbers, [6, 8]);

  const legacy = parseStrategyText("Place 6 and 8, press both after two hits");
  assert.equal(legacy.rules[0]?.when.kind, "hitsCount");
  assert.equal(legacy.rules[0]?.when.hits, 2);
  assert.equal(legacy.rules[0]?.when.hitsMode, undefined);
});

test("per-pair point odds keep every named pair and do not add a come-out Pass", () => {
  const p = parseStrategyText("put $30 odds on 4 and 10 and $15 on 5 and 9 behind the point");
  assert.equal(p.rules[0]?.action.kind, "pointOdds");
  assert.equal(p.rules[0]?.action.lineSide, "pass");
  assert.deepEqual(p.rules[0]?.action.amountsByPair, { "4/10": 30, "5/9": 15 });
  assert.equal(p.rules[0]?.action.amountsByPair?.["6/8"], undefined);
  assert.equal(p.comeout.length, 0);
  assert.equal(p.comeout.some((b) => b.kind === "pass"), false);
  assert.equal(p.pass, false);

  const slash = parseStrategyText("When the point is set, put $25 odds on 6/8 and $10 on 4-10 behind the point");
  assert.deepEqual(slash.rules[0]?.action.amountsByPair, { "4/10": 10, "6/8": 25 });
  assert.equal(slash.comeout.some((b) => b.kind === "pass"), false);

  const reverse = parseStrategyText("When the point is on, put $12 odds on 8 and 6, $18 on 9 and 5, and $22 on 10 and 4 behind the point");
  assert.deepEqual(reverse.rules[0]?.action.amountsByPair, { "4/10": 22, "5/9": 18, "6/8": 12 });
  assert.equal(reverse.comeout.length, 0);
});

test("lay odds on named pairs become Don't Pass point odds", () => {
  const p = parseStrategyText("lay $40 odds on 4 and 10 and $30 on 6 and 8 behind the point");
  assert.equal(p.rules[0]?.action.kind, "pointOdds");
  assert.equal(p.rules[0]?.action.lineSide, "dontPass");
  assert.deepEqual(p.rules[0]?.action.amountsByPair, { "4/10": 40, "6/8": 30 });
  assert.equal(p.comeout.some((b) => b.kind === "pass" || b.kind === "dont"), false);
  assert.equal(p.point.some((b) => b.kind === "lay"), false);

  const when = parseStrategyText("When the point is set, lay $40 odds on 4 and 10 and $30 on 6 and 8");
  assert.equal(when.rules[0]?.action.kind, "pointOdds");
  assert.equal(when.rules[0]?.action.lineSide, "dontPass");
  assert.deepEqual(when.rules[0]?.action.amountsByPair, { "4/10": 40, "6/8": 30 });
  assert.equal(when.rules.length, 1);
});

test("line lay odds stay on the Don't Pass or Pass bet and do not add a rule", () => {
  const dont = parseStrategyText("Don't pass $10 with lay odds $40 on 4 and 10 and $24 on 6 and 8");
  assert.equal(dont.comeout.length, 1);
  assert.equal(dont.comeout[0]?.kind, "dont");
  assert.equal(dont.comeout[0]?.dollars, 10);
  assert.equal(dont.comeout[0]?.oddsByPoint?.["4/10"], 40);
  assert.equal(dont.comeout[0]?.oddsByPoint?.["6/8"], 24);
  assert.equal(dont.comeout[0]?.oddsByPoint?.["5/9"], undefined);
  assert.equal(dont.rules.length, 0);
  assert.equal(dont.point.some((b) => b.kind === "lay"), false);
  assert.equal([...dont.comeout, ...dont.point].some((b) => b.kind === "lay"), false);

  const dontThree = parseStrategyText("Don't pass $10 with lay odds $40 on 4 and 10, $30 on 5 and 9, and $24 on 6 and 8");
  assert.deepEqual(dontThree.comeout[0]?.oddsByPoint, { "4/10": 40, "5/9": 30, "6/8": 24 });
  assert.equal(dontThree.rules.length, 0);
  assert.equal(dontThree.point.some((b) => b.kind === "lay"), false);

  const pass = parseStrategyText("Pass line $10 with $30 odds on 4 and 10 and $50 on 6 and 8");
  assert.equal(pass.comeout.length, 1);
  assert.equal(pass.comeout[0]?.kind, "pass");
  assert.equal(pass.comeout[0]?.dollars, 10);
  assert.equal(pass.comeout[0]?.oddsByPoint?.["4/10"], 30);
  assert.equal(pass.comeout[0]?.oddsByPoint?.["6/8"], 50);
  assert.equal(pass.comeout[0]?.oddsByPoint?.["5/9"], undefined);
  assert.equal(pass.rules.length, 0);
  assert.equal(pass.point.some((b) => b.kind === "place" || b.kind === "lay"), false);

  const passThree = parseStrategyText("Pass line $10 with $20 odds on 4 and 10, $30 on 5 and 9, and $24 on 6 and 8");
  assert.deepEqual(passThree.comeout[0]?.oddsByPoint, { "4/10": 20, "5/9": 30, "6/8": 24 });
  assert.equal(passThree.rules.length, 0);
  assert.equal(passThree.point.some((b) => b.kind === "place"), false);
});

test("bare lay odds fall back to Lay bets and never create a Pass bet", () => {
  const both = parseStrategyText("lay $40 odds on 4 and 10 and $30 on 6 and 8");
  assert.equal(both.comeout.some((b) => b.kind === "pass"), false);
  assert.equal(both.pass, false);
  assert.equal(both.rules.length, 0);
  assert.equal(both.point.some((b) => b.kind === "lay" && b.dollars == null), false);
  assert.deepEqual(
    both.point.filter((b) => b.kind === "lay").map((b) => [b.number, b.dollars]),
    [
      [4, 40],
      [6, 30],
      [8, 30],
      [10, 40],
    ],
  );

  const single = parseStrategyText("Lay odds $20 on 4");
  assert.equal(single.point.length, 1);
  assert.equal(single.point[0]?.kind, "lay");
  assert.equal(single.point[0]?.number, 4);
  assert.equal(single.point[0]?.dollars, 20);
  assert.equal(single.comeout.some((b) => b.kind === "pass"), false);
  assert.equal(single.unparsed.length, 0);

  const hitAmountFirst = parseStrategyText("If 6 hits, lay $40 odds on 4");
  assert.equal(hitAmountFirst.rules.length, 0);
  assert.deepEqual(
    hitAmountFirst.point.filter((b) => b.kind === "lay").map((b) => [b.number, b.dollars ?? null]),
    [
      [4, null],
      [6, null],
    ],
  );
  assert.equal(hitAmountFirst.comeout.some((b) => b.kind === "pass"), false);

  const hitOddsFirst = parseStrategyText("If 6 hits, lay odds $20 on 4");
  assert.equal(hitOddsFirst.rules.length, 0);
  assert.deepEqual(
    hitOddsFirst.point.filter((b) => b.kind === "lay").map((b) => [b.number, b.dollars ?? null]),
    [
      [4, 20],
      [6, null],
    ],
  );
});

test("take-down odds phrasings become Set point odds at $0", () => {
  for (const phrase of [
    "remove odds on the point",
    "take the odds down on the point",
    "take down odds behind the point",
    "When the point is set, take odds down",
  ]) {
    const p = parseStrategyText(phrase);
    assert.equal(p.rules[0]?.action.kind, "pointOdds", phrase);
    assert.equal(p.rules[0]?.action.oddsAdjust ?? "set", "set", phrase);
    assert.deepEqual(p.rules[0]?.action.amountsByPair, { "4/10": 0, "5/9": 0, "6/8": 0 }, phrase);
    assert.equal(p.comeout.some((b) => b.kind === "pass"), false, phrase);
    assert.equal(p.unparsed.length, 0, phrase);
  }

  const bare = parseStrategyText("take odds down");
  assert.equal(
    bare.rules.some((rule) => rule.action.kind === "pointOdds"),
    false,
  );
});

test("take-down odds phrasings accept determiners, lay, and Don't Pass", () => {
  for (const phrase of [
    "take my odds down behind the point",
    "take our odds down on the point",
    "take all odds down behind the point",
    "take all my odds down on the point",
    "remove my odds on the point",
  ]) {
    const p = parseStrategyText(phrase);
    assert.equal(p.rules[0]?.action.kind, "pointOdds", phrase);
    assert.equal(p.rules[0]?.action.oddsAdjust ?? "set", "set", phrase);
    assert.deepEqual(p.rules[0]?.action.amountsByPair, { "4/10": 0, "5/9": 0, "6/8": 0 }, phrase);
    assert.equal(p.unparsed.length, 0, phrase);
  }

  for (const phrase of [
    "Remove don't pass odds on the point",
    "take lay odds down behind the point",
    "take my lay odds down behind the point",
  ]) {
    const p = parseStrategyText(phrase);
    assert.equal(p.rules[0]?.action.kind, "pointOdds", phrase);
    assert.equal(p.rules[0]?.action.lineSide, "dontPass", phrase);
    assert.deepEqual(p.rules[0]?.action.amountsByPair, { "4/10": 0, "5/9": 0, "6/8": 0 }, phrase);
    assert.equal(p.unparsed.length, 0, phrase);
  }

  const fromLine = parseStrategyText("Don't pass $10 with lay odds. Remove odds on the point");
  assert.equal(fromLine.comeout[0]?.kind, "dont");
  assert.equal(fromLine.comeout[0]?.dollars, 10);
  const takeDown = fromLine.rules.find((rule) => rule.action.kind === "pointOdds");
  assert.equal(takeDown?.action.lineSide, "dontPass");
  assert.equal(takeDown?.action.target, "dont");
  assert.deepEqual(takeDown?.action.amountsByPair, { "4/10": 0, "5/9": 0, "6/8": 0 });
  assert.equal(fromLine.comeout.some((b) => b.kind === "pass"), false);

  const bareMy = parseStrategyText("take my odds down");
  assert.equal(
    bareMy.rules.some((rule) => rule.action.kind === "pointOdds"),
    false,
  );
});

test("place the point and buy the point keep per-pair amounts", () => {
  const place = parseStrategyText("When the point is set, place the point $10 on 4 and 10, $12 on 6 and 8");
  assert.equal(place.rules[0]?.action.kind, "betPoint");
  assert.equal(place.rules[0]?.action.pointBetKind, "place");
  assert.deepEqual(place.rules[0]?.action.amountsByPair, { "4/10": 10, "6/8": 12 });
  assert.equal(place.rules[0]?.action.amountsByPair?.["5/9"], undefined);
  assert.equal(place.point.some((b) => b.kind === "place"), false);

  const buy = parseStrategyText("When the point is set, buy the point $20 on 4/10, $15 on 5-9");
  assert.equal(buy.rules[0]?.action.kind, "betPoint");
  assert.equal(buy.rules[0]?.action.pointBetKind, "buy");
  assert.deepEqual(buy.rules[0]?.action.amountsByPair, { "4/10": 20, "5/9": 15 });
  assert.equal(buy.point.some((b) => b.kind === "buy"), false);

  const flat = parseStrategyText("When the point is set, place the point $12");
  assert.deepEqual(flat.rules[0]?.action.amountsByPair, { "4/10": 12, "5/9": 12, "6/8": 12 });
});

test("lose triggers keep trigger numbers and named Field or Don't Come targets", () => {
  const hard = parseStrategyText("Place 6 and 8. Hard 6 $10. If hard 6 loses, put up $10 on 4");
  assert.equal(hard.rules[0]?.when.kind, "lose");
  assert.deepEqual(hard.rules[0]?.when.numbers, [6]);

  const anyLose = parseStrategyText("Place 6 and 8. If a bet loses, take down 8");
  assert.equal(anyLose.rules[0]?.when.kind, "lose");
  assert.deepEqual(anyLose.rules[0]?.when.numbers ?? [], []);
  assert.equal(anyLose.rules[0]?.action.kind, "takeDown");
  assert.equal(anyLose.rules[0]?.action.number, 8);

  const field = parseStrategyText("Place 6 and 8. Field $10. If the field loses, press $5");
  assert.equal(field.rules[0]?.when.kind, "lose");
  assert.deepEqual(field.rules[0]?.when.numbers ?? [], []);
  assert.equal(field.rules[0]?.action.target, "field");
  assert.notEqual(field.rules[0]?.action.target, "all");

  const dc = parseStrategyText("Pass line $10. Don't come $10. If don't come loses, press $5");
  assert.equal(dc.rules[0]?.when.kind, "lose");
  assert.deepEqual(dc.rules[0]?.when.numbers ?? [], []);
  assert.equal(dc.rules[0]?.action.target, "dc");
  assert.notEqual(dc.rules[0]?.action.target, "all");
});

test("a hits-count rule with no named hit numbers is left unparsed", () => {
  const p = parseStrategyText("After 2 hits while point is 4 or 10, put up $5 hard 6");
  assert.equal(
    p.rules.some((r) => r.when.kind === "hitsCount" && !(r.when.numbers?.length) && r.when.number == null),
    false,
  );
  assert.equal(p.rules.length, 0);
  assert.ok(p.unparsed.length > 0);
});
