import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_BUYIN_STRATEGY,
  tableStrategyFromQuery,
} from "./strategies";

test("table strategy query pre-selects a valid built-in id", () => {
  assert.equal(tableStrategyFromQuery("track"), "track");
  assert.equal(tableStrategyFromQuery("dont-pass"), "dont-pass");
  assert.equal(tableStrategyFromQuery("three-point-dolly"), "three-point-dolly");
  assert.equal(tableStrategyFromQuery("three-point-molly"), "three-point-molly");
  assert.equal(tableStrategyFromQuery(["track"]), "track");
});

test("table strategy query falls back for an invalid id", () => {
  assert.equal(DEFAULT_BUYIN_STRATEGY, "place-68");
  assert.equal(tableStrategyFromQuery("not-a-strategy"), DEFAULT_BUYIN_STRATEGY);
  assert.equal(tableStrategyFromQuery("TRACK"), DEFAULT_BUYIN_STRATEGY);
  assert.equal(tableStrategyFromQuery(""), DEFAULT_BUYIN_STRATEGY);
});

test("table strategy query falls back when the param is missing", () => {
  assert.equal(tableStrategyFromQuery(null), DEFAULT_BUYIN_STRATEGY);
  assert.equal(tableStrategyFromQuery(undefined), DEFAULT_BUYIN_STRATEGY);
});

test("table strategy query accepts a saved custom id", () => {
  assert.equal(tableStrategyFromQuery("custom-press", ["custom-press"]), "custom-press");
  assert.equal(tableStrategyFromQuery("custom-press"), DEFAULT_BUYIN_STRATEGY);
});
