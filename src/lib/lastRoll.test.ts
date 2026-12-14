import assert from "node:assert/strict";
import test from "node:test";
import { lastRollNet, netFromMarks } from "./lastRoll";
import { emptyBets, settle } from "./payouts";
import type { CustomStrategy, Roll, TableRules, Total } from "./types";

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

/** Place 6 and 8 at $12. Point is set by the first roll; place bets are off on the come-out. */
const point = roll(4);

function pressPlan(): CustomStrategy {
  return {
    id: "custom-press",
    name: "Press the 6",
    createdAt: 1,
    instructions: [],
    comeout: [
      {
        id: "pass",
        kind: "pass",
        phase: "comeout",
        workingComeout: false,
        odds: true,
        units: 1,
      },
    ],
    point: [
      {
        id: "p6",
        kind: "place",
        number: 6,
        phase: "point",
        workingComeout: false,
        odds: false,
        units: 1,
      },
    ],
    rules: [
      {
        id: "r1",
        when: { kind: "hit", number: 6 },
        action: { kind: "press", target: "place", number: 6 },
        note: "",
      },
    ],
  };
}

test("a place 6 win is +$14, and a press after that win is not part of the net", () => {
  const placed = emptyBets();
  placed.place = { 6: 12 };
  const hit = settle(placed, { on: true, point: 5 }, roll(6), table);
  assert.equal(hit.delta, 14);
  assert.equal(netFromMarks(hit.marks), 14);
  assert.equal(hit.bets.place[6], 12);

  assert.equal(lastRollNet("place-68", table, [point, roll(6)]), 14);

  const custom = pressPlan();
  assert.equal(lastRollNet(custom.id, table, [roll(5), roll(6)], [custom]), 14);
});

test("a seven-out is the sum of the bets lost on that roll", () => {
  const up = emptyBets();
  up.place = { 6: 12, 8: 12 };
  const out = settle(up, { on: true, point: 4 }, roll(7), table);
  assert.equal(out.delta, -24);
  assert.equal(netFromMarks(out.marks), -24);
  assert.equal(out.bets.place[6] ?? 0, 0);
  assert.equal(out.bets.place[8] ?? 0, 0);

  // Place 6 & 8 puts the same $24 back up after the seven. That reseed is not a win.
  assert.equal(lastRollNet("place-68", table, [point, roll(7)]), -24);
});

test("a roll that settles nothing is $0, and no rolls yet is a dash", () => {
  assert.equal(lastRollNet("place-68", table, []), null);
  assert.equal(lastRollNet("place-68", table, [point]), 0);

  const quiet = emptyBets();
  quiet.place = { 6: 12, 8: 12 };
  const eleven = settle(quiet, { on: true, point: 4 }, roll(11), table);
  assert.equal(eleven.delta, 0);
  assert.equal(netFromMarks(eleven.marks), 0);
  assert.equal(lastRollNet("place-68", table, [point, roll(11)]), 0);
});

test("undo and edit-last-roll restore the prior last-roll net", () => {
  const before = [point, roll(11)];
  assert.equal(lastRollNet("place-68", table, before), 0);

  const won = [...before, roll(6)];
  assert.equal(lastRollNet("place-68", table, won), 14);
  assert.equal(lastRollNet("place-68", table, won.slice(0, -1)), 0);

  const seven = [...before, roll(7)];
  assert.equal(lastRollNet("place-68", table, seven), -24);
  assert.equal(lastRollNet("place-68", table, [...before, roll(6)]), 14);
});

test("odds and a come bet that only travels are not a win or a loss", () => {
  assert.equal(lastRollNet("three-point-molly", table, [roll(6)]), 0);
  assert.equal(lastRollNet("three-point-molly", table, [roll(6), roll(8)]), 0);

  const traveling = emptyBets();
  traveling.come = 10;
  const moved = settle(traveling, { on: true, point: 6 }, roll(8), table);
  assert.equal(moved.delta, 0);
  assert.equal(netFromMarks(moved.marks), 0);
  assert.equal(moved.marks.some((m) => m.effect === "moved"), true);
  assert.equal(moved.marks.some((m) => m.effect === "lost"), false);

  // Come 9 flat $10 plus 4x odds $40 pays 3:2 ($60). Net +$70. The travel was not a loss.
  assert.equal(lastRollNet("three-point-molly", table, [roll(6), roll(8), roll(9), roll(9)]), 70);
});
