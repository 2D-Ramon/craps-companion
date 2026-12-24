import assert from "node:assert/strict";
import test from "node:test";
import { CRAPS_RULES, RAIL_ETIQUETTE_RULES } from "./rules";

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
