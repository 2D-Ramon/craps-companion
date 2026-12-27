import assert from "node:assert/strict";
import test from "node:test";
import { parseStrategyText } from "./parseStrategy";
import {
  addBetToAny,
  addBetToBlock,
  addPointBlock,
  canonicalOnPoints,
  flattenPointGroups,
  groupPointBets,
  hasPopulatedBlockWithoutPoints,
  blocksMissingPoints,
  onPointsKey,
  pointRuleHeader,
  removeGroupedBet,
  removePointBlock,
  setBlockPoints,
  toggleBlockPoint,
  updateGroupedBet,
} from "./pointGroups";
import type { Box, StartBet } from "./types";

function bet(
  partial: Omit<StartBet, "id" | "workingComeout" | "odds" | "units" | "phase"> & Partial<StartBet>,
): StartBet {
  return {
    id: partial.id ?? `${partial.kind}-${partial.number ?? "x"}-${(partial.onPoints ?? []).join("-") || "any"}`,
    phase: "point",
    workingComeout: false,
    odds: partial.kind === "come",
    units: 1,
    ...partial,
  };
}

test("canonical onPoints sorts, dedupes, and drops junk", () => {
  assert.deepEqual(canonicalOnPoints([10, 4, 4, 7, 6]), [4, 6, 10]);
  assert.deepEqual(canonicalOnPoints([]), []);
  assert.deepEqual(canonicalOnPoints(undefined), []);
  assert.equal(onPointsKey([10, 4]), "4,10");
  assert.equal(onPointsKey([]), "");
});

test("pointRuleHeader reads like the table call", () => {
  assert.equal(pointRuleHeader([]), "Pick point(s)");
  assert.equal(pointRuleHeader(undefined), "Pick point(s)");
  assert.equal(pointRuleHeader([4]), "If point is 4");
  assert.equal(pointRuleHeader([10, 4]), "If point is 4 or 10");
  assert.equal(pointRuleHeader([8, 5, 6]), "If point is 5, 6, or 8");
});

test("groupPointBets keeps Any point separate and buckets shared onPoints", () => {
  const grouped = groupPointBets([
    bet({ kind: "place", number: 6, dollars: 12 }),
    bet({ kind: "place", number: 5, dollars: 10, onPoints: [4] }),
    bet({ kind: "place", number: 6, dollars: 12, onPoints: [4] }),
    bet({ kind: "place", number: 8, dollars: 12, onPoints: [4] }),
    bet({ kind: "field", dollars: 10 }),
    bet({ kind: "place", number: 5, dollars: 10, onPoints: [6] }),
    bet({ kind: "place", number: 8, dollars: 12, onPoints: [6] }),
    bet({ kind: "place", number: 9, dollars: 10, onPoints: [6] }),
  ]);
  assert.deepEqual(
    grouped.anyPoint.map((b) => [b.kind, b.number, b.dollars, b.onPoints]),
    [
      ["place", 6, 12, undefined],
      ["field", undefined, 10, undefined],
    ],
  );
  assert.equal(grouped.blocks.length, 2);
  assert.deepEqual(grouped.blocks[0]?.points, [4]);
  assert.deepEqual(
    grouped.blocks[0]?.bets.map((b) => [b.number, b.dollars, b.onPoints]),
    [
      [5, 10, [4]],
      [6, 12, [4]],
      [8, 12, [4]],
    ],
  );
  assert.deepEqual(grouped.blocks[1]?.points, [6]);
  assert.equal(grouped.blocks[1]?.bets.length, 3);
});

test("unsorted and duplicate onPoints collapse into one canonical block", () => {
  const grouped = groupPointBets([
    bet({ id: "a", kind: "place", number: 6, dollars: 12, onPoints: [10, 4, 4] as Box[] }),
    bet({ id: "b", kind: "place", number: 8, dollars: 12, onPoints: [4, 10] }),
    bet({ id: "c", kind: "come", dollars: 10, onPoints: [] }),
  ]);
  assert.equal(grouped.blocks.length, 1);
  assert.deepEqual(grouped.blocks[0]?.points, [4, 10]);
  assert.deepEqual(
    grouped.blocks[0]?.bets.map((b) => b.id),
    ["a", "b"],
  );
  assert.equal(grouped.anyPoint[0]?.id, "c");
  assert.equal(grouped.anyPoint[0]?.onPoints, undefined);
});

test("parsed If-point instructions group into matching blocks", () => {
  const parsed = parseStrategyText(
    "When the point is on, place $12 on the 6. If the point is 4, place $10 on the 5, $12 on the 6, and $12 on the 8. If the point is 6, place $10 on the 5, $12 on the 8, and $10 on the 9.",
  );
  const grouped = groupPointBets(parsed.point);
  assert.equal(grouped.anyPoint.some((b) => b.kind === "place" && b.number === 6 && b.dollars === 12), true);
  assert.equal(grouped.blocks.length, 2);
  assert.deepEqual(grouped.blocks[0]?.points, [4]);
  assert.deepEqual(
    grouped.blocks[0]?.bets.map((b) => [b.number, b.dollars]),
    [
      [5, 10],
      [6, 12],
      [8, 12],
    ],
  );
  assert.deepEqual(grouped.blocks[1]?.points, [6]);
  assert.deepEqual(
    grouped.blocks[1]?.bets.map((b) => [b.number, b.dollars]),
    [
      [5, 10],
      [8, 12],
      [9, 10],
    ],
  );
});

test("flatten round-trips grouped bets and omits empty blocks", () => {
  const original = [
    bet({ kind: "place", number: 6, dollars: 12 }),
    bet({ kind: "place", number: 5, dollars: 10, onPoints: [4] }),
    bet({ kind: "place", number: 8, dollars: 12, onPoints: [10, 4] as Box[] }),
  ];
  const grouped = groupPointBets(original);
  const withEmpty = addPointBlock(grouped, "draft");
  const flat = flattenPointGroups(withEmpty);
  assert.deepEqual(
    flat.map((b) => [b.kind, b.number, b.dollars, b.onPoints]),
    [
      ["place", 6, 12, undefined],
      ["place", 5, 10, [4]],
      ["place", 8, 12, [4, 10]],
    ],
  );
  const again = groupPointBets(flat);
  assert.equal(again.blocks.length, 2);
  assert.deepEqual(flattenPointGroups(again).map((b) => [b.id, b.onPoints]), flat.map((b) => [b.id, b.onPoints]));
});

test("blocks with points but no bets, or bets but no points, stay out of the save", () => {
  let groups = addPointBlock({ anyPoint: [], blocks: [] }, "empty-points");
  groups = setBlockPoints(groups, "empty-points", [4]);
  groups = addPointBlock(groups, "no-points");
  groups = addBetToBlock(groups, "no-points", "place", 10, { number: 5, dollars: 10 });
  assert.deepEqual(flattenPointGroups(groups), []);
});

test("changing a block's points updates onPoints on every bet in that block", () => {
  let groups = groupPointBets([
    bet({ id: "p5", kind: "place", number: 5, dollars: 10, onPoints: [4] }),
    bet({ id: "p6", kind: "place", number: 6, dollars: 12, onPoints: [4] }),
    bet({ id: "any", kind: "field", dollars: 10 }),
  ]);
  const blockId = groups.blocks[0]!.id;
  groups = toggleBlockPoint(groups, blockId, 10);
  assert.deepEqual(groups.blocks[0]?.points, [4, 10]);
  assert.deepEqual(
    groups.blocks[0]?.bets.map((b) => b.onPoints),
    [
      [4, 10],
      [4, 10],
    ],
  );
  groups = setBlockPoints(groups, blockId, [8, 8, 5]);
  assert.deepEqual(groups.blocks[0]?.points, [5, 8]);
  assert.deepEqual(flattenPointGroups(groups).find((b) => b.id === "p5")?.onPoints, [5, 8]);
  groups = setBlockPoints(groups, blockId, []);
  assert.equal(flattenPointGroups(groups).some((b) => b.id === "p5"), false);
  assert.equal(flattenPointGroups(groups).find((b) => b.id === "any")?.onPoints, undefined);
});

test("adding, editing, and removing bets and blocks stays scoped", () => {
  let groups = addPointBlock({ anyPoint: [], blocks: [] }, "p4");
  groups = setBlockPoints(groups, "p4", [4]);
  groups = addBetToBlock(groups, "p4", "place", 10, { number: 5, dollars: 10 });
  groups = addBetToBlock(groups, "p4", "place", 10, { number: 6, dollars: 12 });
  groups = addBetToBlock(groups, "p4", "place", 10, { number: 8, dollars: 12 });
  groups = addBetToBlock(groups, "p4", "place", 10, { number: 5, dollars: 99 });
  assert.equal(groups.blocks[0]?.bets.length, 3);
  groups = addPointBlock(groups, "p6");
  groups = setBlockPoints(groups, "p6", [6]);
  groups = addBetToBlock(groups, "p6", "place", 10, { number: 5, dollars: 10 });
  groups = addBetToAny(groups, "come", 10, { dollars: 10, odds: true });
  const place5 = groups.blocks[0]!.bets.find((b) => b.number === 5)!;
  groups = updateGroupedBet(groups, place5.id, { dollars: 15, workingComeout: true });
  assert.equal(groups.blocks[0]?.bets.find((b) => b.number === 5)?.dollars, 15);
  assert.equal(groups.blocks[0]?.bets.find((b) => b.number === 5)?.workingComeout, true);
  assert.deepEqual(groups.blocks[0]?.bets.find((b) => b.number === 5)?.onPoints, [4]);
  groups = removeGroupedBet(groups, groups.blocks[0]!.bets.find((b) => b.number === 8)!.id);
  assert.deepEqual(
    groups.blocks[0]?.bets.map((b) => b.number),
    [5, 6],
  );
  groups = removePointBlock(groups, "p6");
  assert.equal(groups.blocks.length, 1);
  const flat = flattenPointGroups(groups);
  assert.equal(flat.filter((b) => b.onPoints?.[0] === 4).length, 2);
  assert.equal(flat.some((b) => b.kind === "come" && !b.onPoints), true);
  assert.equal(flat.some((b) => b.onPoints?.[0] === 6), false);
});

test("populated 0-point blocks are flagged, empty 0-point blocks are allowed", () => {
  let groups = addPointBlock({ anyPoint: [], blocks: [] }, "blank");
  assert.equal(hasPopulatedBlockWithoutPoints(groups), false);
  assert.deepEqual(blocksMissingPoints(groups), []);

  groups = addBetToBlock(groups, "blank", "place", 10, { number: 5, dollars: 10 });
  assert.equal(hasPopulatedBlockWithoutPoints(groups), true);
  assert.equal(blocksMissingPoints(groups)[0]?.id, "blank");
  assert.deepEqual(flattenPointGroups(groups), []);

  groups = setBlockPoints(groups, "blank", [4]);
  assert.equal(hasPopulatedBlockWithoutPoints(groups), false);
  assert.equal(flattenPointGroups(groups).length, 1);

  groups = setBlockPoints(groups, "blank", []);
  assert.equal(hasPopulatedBlockWithoutPoints(groups), true);
  assert.equal(blocksMissingPoints(groups)[0]?.bets.length, 1);

  groups = addPointBlock(groups, "empty-ok");
  assert.equal(blocksMissingPoints(groups).length, 1);
  groups = removePointBlock(groups, "blank");
  assert.equal(hasPopulatedBlockWithoutPoints(groups), false);
});

test("quick-add stamps the block filter on field, come, buy, lay, and hard ways", () => {
  let groups = addPointBlock({ anyPoint: [], blocks: [] }, "pair");
  groups = setBlockPoints(groups, "pair", [10, 4]);
  groups = addBetToBlock(groups, "pair", "buy", 10, { number: 4, dollars: 25 });
  groups = addBetToBlock(groups, "pair", "lay", 10, { number: 10, dollars: 20 });
  groups = addBetToBlock(groups, "pair", "hard", 10, { number: 8, dollars: 5 });
  groups = addBetToBlock(groups, "pair", "field", 10, { dollars: 10 });
  groups = addBetToBlock(groups, "pair", "come", 10, { dollars: 10, odds: true, oddsDollars: 20 });
  const flat = flattenPointGroups(groups);
  assert.equal(flat.length, 5);
  for (const row of flat) assert.deepEqual(row.onPoints, [4, 10]);
  assert.equal(flat.find((b) => b.kind === "come")?.oddsDollars, 20);
});
