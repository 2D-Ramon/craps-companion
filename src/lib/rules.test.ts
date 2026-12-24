import assert from "node:assert/strict";
import test from "node:test";
import {
  CRAPS_RULES,
  RAIL_ETIQUETTE_RULES,
  RULE_5_BODY,
  RULE_5_PARTS,
  RULE_5_PRACTICE_HREF,
  RULE_5_PRACTICE_LABEL,
  RULE_5_TABLE_HREF,
  RULE_5_TABLE_LABEL,
} from "./rules";

test("rail etiquette rules are a separate seven-item list", () => {
  assert.equal(RAIL_ETIQUETTE_RULES.length, 7);
  assert.deepEqual(
    RAIL_ETIQUETTE_RULES.map((r) => r.body),
    [
      "Keep one hand on the dice.",
      "Keep the dice above the table and hit the back wall.",
      "Keep your hands out of the tub when the dice are out.",
      "Don't buy in or drop cash while the dice are in motion.",
      'Never say "seven" when the point is on.',
      "Step away from the rail to use your phone.",
      "Keep your bets clear and tip the crew.",
    ],
  );
});

test("discipline rules 2, 4, 6, and 8 use the updated wording", () => {
  assert.equal(CRAPS_RULES.length, 12);
  assert.equal(
    CRAPS_RULES[1]?.body,
    "Once you hit your goal, you leave. No more ONE MORE....Roll, Hit, Shooter, etc. Hit your Goal and GO!",
  );
  assert.equal(CRAPS_RULES[3]?.title, "Build 2 - 4 strategies");
  assert.match(CRAPS_RULES[5]?.body ?? "", /Repeat rules 3-5 if you need to\./);
  assert.doesNotMatch(CRAPS_RULES[5]?.body ?? "", /repeat 3-6 if you need to/i);
  assert.match(
    CRAPS_RULES[7]?.body ?? "",
    /worst luck ever\.\.\.\.\.or know and set your stop loss amount!/,
  );
});

test("rule 5 points testers at Table track-only and Practice", () => {
  const rule = CRAPS_RULES[4];
  assert.equal(rule?.n, 5);
  assert.equal(rule?.title, "Test them first");
  assert.equal(rule?.body, RULE_5_BODY);
  assert.equal(
    rule?.body,
    "Any way you can, but we built the Table (track only) and Practice table that are perfect for testing strategies!",
  );
  assert.doesNotMatch(rule?.body ?? "", /Bubble craps/);

  const links = (rule?.parts ?? RULE_5_PARTS).filter((part) => part.kind === "link");
  assert.deepEqual(
    links.map((part) => (part.kind === "link" ? { text: part.text, href: part.href } : null)),
    [
      { text: RULE_5_TABLE_LABEL, href: RULE_5_TABLE_HREF },
      { text: RULE_5_PRACTICE_LABEL, href: RULE_5_PRACTICE_HREF },
    ],
  );
  assert.equal(RULE_5_TABLE_HREF, "/table?strategy=track");
  assert.equal(RULE_5_PRACTICE_HREF, "/practice");
  assert.equal(
    (rule?.parts ?? []).map((part) => part.text).join(""),
    RULE_5_BODY,
  );
});
