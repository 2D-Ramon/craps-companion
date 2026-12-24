import assert from "node:assert/strict";
import test from "node:test";
import { APP_TABS, statsTabFromQuery, statsTabHref, tabIsActive } from "./nav";

test("bottom tabs stay Table, Stats, Home, Learn, Practice", () => {
  assert.deepEqual(
    APP_TABS.map((t) => t.label),
    ["Table", "Stats", "Home", "Learn", "Practice"],
  );
});

test("legacy routes highlight the matching tab", () => {
  assert.equal(tabIsActive("home", "/"), true);
  assert.equal(tabIsActive("home", "/home"), true);
  assert.equal(tabIsActive("home", "/rules"), true);
  assert.equal(tabIsActive("table", "/table"), true);
  assert.equal(tabIsActive("table", "/live"), true);
  assert.equal(tabIsActive("stats", "/stats"), true);
  assert.equal(tabIsActive("stats", "/history"), true);
  assert.equal(tabIsActive("learn", "/learn"), true);
  assert.equal(tabIsActive("practice", "/practice"), true);
  assert.equal(tabIsActive("home", "/table"), false);
  assert.equal(tabIsActive("learn", "/rules"), false);
});

test("stats query tab honors history bookmarks", () => {
  assert.equal(statsTabFromQuery(undefined), "stats");
  assert.equal(statsTabFromQuery("history"), "history");
  assert.equal(statsTabFromQuery(["history"]), "history");
  assert.equal(statsTabHref("history"), "/stats?tab=history");
  assert.equal(statsTabHref("stats"), "/stats");
});
