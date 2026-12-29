import assert from "node:assert/strict";
import test from "node:test";
import { cueLine, cuesForRoll, snapshotBets } from "./feltMotion";
import { lastRollNet, netFromMarks, replayTable } from "./lastRoll";
import { settle, workingAmount } from "./payouts";
import { betsAfterRoll, seedBets } from "./strategies";
import type { CustomStrategy, Puck, Roll, TableRules, Total } from "./types";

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

function bet(
  id: string,
  kind: "pass" | "place",
  phase: "comeout" | "point",
  number?: 6 | 8,
): CustomStrategy["comeout"][number] {
  return {
    id,
    kind,
    phase,
    number,
    workingComeout: false,
    odds: kind === "pass",
    units: 1,
  };
}

/** Pass on the come-out, place 6 and 8 only after a point is set. */
function passAndPlace(): CustomStrategy {
  return {
    id: "custom-pass-place",
    name: "Pass and place 6 and 8",
    createdAt: 1,
    instructions: [],
    comeout: [bet("pass", "pass", "comeout")],
    point: [bet("p6", "place", "point", 6), bet("p8", "place", "point", 8)],
    rules: [],
  };
}

function play(
  id: string,
  totals: Total[],
  custom: CustomStrategy | null = null,
) {
  let puck: Puck = { on: false };
  let bets = seedBets(id, table, custom, false);
  let hits = {};
  const cues: string[] = [];
  const nets: number[] = [];
  for (const total of totals) {
    const before = snapshotBets(bets);
    const puckBefore = puck;
    const r = roll(total);
    const settled = settle(bets, puck, r, table, !custom);
    const stepped = betsAfterRoll(
      id,
      settled.bets,
      table,
      puckBefore,
      settled.call,
      r,
      hits,
      custom,
      undefined,
      bets,
    );
    cues.push(cueLine(cuesForRoll(before, stepped.bets, puckBefore, r, table), before, stepped.bets, settled.marks));
    nets.push(settled.delta);
    bets = stepped.bets;
    hits = stepped.hits;
    puck = settled.call.puck;
  }
  return { bets, puck, cues, nets };
}

test("come-out keeps the pass line and leaves place bets off", () => {
  const pass = seedBets("pass-odds", table, null, false);
  assert.equal(pass.pass, 10);
  assert.equal(pass.passOdds, 0);
  assert.equal(workingAmount(pass), 10);

  const dont = seedBets("dont-pass", table, null, false);
  assert.equal(dont.dont, 10);
  assert.equal(workingAmount(dont), 10);

  const down = seedBets("place-68", table, null, false);
  assert.deepEqual(down.place, {});
  assert.equal(workingAmount(down), 0);

  const up = seedBets("place-68", table, null, true);
  assert.equal(up.place[6], 12);
  assert.equal(up.place[8], 12);

  const cross = seedBets("iron-cross", table, null, false);
  assert.equal(cross.field, 0);
  assert.deepEqual(cross.place, {});
});

test("a come-out 7 wins the pass line and does not charge place bets", () => {
  const custom = passAndPlace();
  const before = seedBets(custom.id, table, custom, false);
  assert.equal(before.pass, 10);
  assert.equal(before.place[6] ?? 0, 0);
  assert.equal(before.place[8] ?? 0, 0);
  assert.equal(workingAmount(before), 10);

  const settled = settle(before, { on: false }, roll(7), table);
  assert.equal(settled.delta, 10);
  assert.equal(netFromMarks(settled.marks), 10);
  assert.equal(settled.marks.some((m) => m.spot === "pass" && m.effect === "paid"), true);
  assert.equal(settled.marks.some((m) => m.spot.startsWith("place")), false);
  assert.equal(settled.call.puck.on, false);

  const played = play(custom.id, [7], custom);
  assert.equal(played.nets[0], 10);
  assert.equal(played.bets.pass, 10);
  assert.equal(played.bets.place[6] ?? 0, 0);
  assert.equal(played.bets.place[8] ?? 0, 0);
  assert.equal(workingAmount(played.bets), 10);
  assert.match(played.cues[0], /Pass paid \$10/);
  assert.doesNotMatch(played.cues[0], /Place/);
  assert.equal(lastRollNet(custom.id, table, [roll(7)], [custom]), settled.delta);

  const placeOnly = play("place-68", [7]);
  assert.equal(placeOnly.nets[0], 0);
  assert.equal(workingAmount(placeOnly.bets), 0);
  assert.deepEqual(placeOnly.bets.place, {});
  assert.equal(lastRollNet("place-68", table, [roll(7)]), 0);

  const cross = play("iron-cross", [7]);
  assert.equal(cross.nets[0], 0);
  assert.equal(cross.bets.field, 0);
  assert.equal(workingAmount(cross.bets), 0);
});

test("a come-out 6 sets the point without paying place bets, then the bets go up", () => {
  const custom = passAndPlace();
  const played = play(custom.id, [6], custom);
  assert.equal(played.nets[0], 0);
  assert.equal(played.puck.on && played.puck.point, 6);
  assert.equal(played.bets.place[6], 12);
  assert.equal(played.bets.place[8], 12);
  assert.equal(played.bets.pass, 10);
  assert.ok(played.bets.passOdds > 0);
  assert.match(played.cues[0], /Place 6 \$12/);
  assert.match(played.cues[0], /Place 8 \$12/);
  assert.doesNotMatch(played.cues[0], /paid/);
  assert.doesNotMatch(played.cues[0], /up again/);
  assert.equal(lastRollNet(custom.id, table, [roll(6)], [custom]), 0);

  const place = play("place-68", [6]);
  assert.equal(place.nets[0], 0);
  assert.equal(place.puck.on && place.puck.point, 6);
  assert.equal(place.bets.place[6], 12);
  assert.equal(place.bets.place[8], 12);
  assert.match(place.cues[0], /Place 6 \$12/);
  assert.doesNotMatch(place.cues[0], /up again/);
  assert.equal(workingAmount(place.bets), 24);

  const cross = play("iron-cross", [6]);
  assert.equal(cross.nets[0], 0);
  assert.equal(cross.bets.field, 10);
  assert.equal(cross.bets.place[6], 12);
  assert.equal(cross.puck.on && cross.puck.point, 6);
});

test("after a seven-out the next come-out has no place bets and no up-again cue", () => {
  const played = play("place-68", [5, 7, 11, 6]);
  assert.equal(played.nets[0], 0);
  assert.equal(played.bets.place[6], 12);
  assert.match(played.cues[0], /Place 6 \$12/);
  assert.doesNotMatch(played.cues[0], /up again/);

  assert.equal(played.nets[1], -24);
  assert.match(played.cues[1], /Place 6 lost/);
  assert.match(played.cues[1], /Place 8 lost/);
  assert.doesNotMatch(played.cues[1], /up again/);

  assert.equal(played.nets[2], 0);
  assert.equal(played.cues[2], "");
  assert.doesNotMatch(played.cues[2], /up again/);

  assert.equal(played.nets[3], 0);
  assert.equal(played.puck.on && played.puck.point, 6);
  assert.equal(played.bets.place[6], 12);
  assert.equal(played.bets.place[8], 12);
  assert.match(played.cues[3], /Place 6 \$12/);
  assert.doesNotMatch(played.cues[3], /up again/);
  assert.equal(workingAmount(played.bets), 24);

  const rolls = [roll(5), roll(7), roll(11)];
  const atSeven = replayTable({ strategyId: "place-68", table, rolls: rolls.slice(0, 2) });
  assert.equal(atSeven.puck.on, false);
  assert.equal(atSeven.bets.place[6] ?? 0, 0);
  assert.equal(atSeven.bets.place[8] ?? 0, 0);
  assert.equal(workingAmount(atSeven.bets), 0);
  assert.equal(atSeven.lastNet, -24);

  const comeout = replayTable({ strategyId: "place-68", table, rolls });
  const settled = settle(atSeven.bets, atSeven.puck, roll(11), table);
  assert.equal(comeout.lastNet, settled.delta);
  assert.equal(comeout.lastNet, netFromMarks(settled.marks));
  assert.equal(comeout.lastNet, 0);
  assert.equal(comeout.bets.place[6] ?? 0, 0);
  assert.equal(comeout.puck.on, false);

  const edited = replayTable({
    strategyId: "place-68",
    table,
    rolls: [roll(5), roll(7), roll(6)],
  });
  const editedSettle = settle(atSeven.bets, atSeven.puck, roll(6), table);
  assert.equal(edited.lastNet, editedSettle.delta);
  assert.equal(edited.lastNet, netFromMarks(editedSettle.marks));
  assert.equal(edited.lastNet, 0);
  assert.equal(edited.puck.on && edited.puck.point, 6);
  assert.equal(edited.bets.place[6], 12);
  assert.equal(edited.bets.place[8], 12);

  const back = replayTable({ strategyId: "place-68", table, rolls: [roll(5)] });
  assert.equal(back.puck.on && back.puck.point, 5);
  assert.equal(back.bets.place[6], 12);
  assert.equal(back.lastNet, 0);
  assert.equal(settle(back.bets, back.puck, roll(7), table).delta, atSeven.lastNet);
});

test("making the point takes place bets down for the next come-out", () => {
  const played = replayTable({ strategyId: "place-68", table, rolls: [roll(8), roll(8)] });
  assert.equal(played.lastNet, 14);
  assert.equal(played.puck.on, false);
  assert.deepEqual(played.bets.place, {});
  assert.equal(workingAmount(played.bets), 0);
});
