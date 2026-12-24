"use client";

import { useCallback, useSyncExternalStore } from "react";
import { truePair } from "./dice";
import {
  buyPays,
  buyVig,
  dontOddsPays,
  fieldPays,
  layPays,
  layVig,
  passOddsPays,
  placePays,
} from "./payouts";
import { isBox } from "./puck";
import type {
  Box,
  Die,
  HardWay,
  HopKey,
  PracticeBets,
  PracticeSpot,
  PracticeState,
  Roll,
  TableRules,
  Total,
} from "./types";

export const PRACTICE_STORAGE_KEY = "craps.practice.v2";
const KEY = PRACTICE_STORAGE_KEY;
const MAX_ROLLS = 72;
const MAX_LOG = 30;
const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const HARD: HardWay[] = [4, 6, 8, 10];
const ACROSS: Box[] = [4, 5, 6, 8, 9, 10];
const OUTSIDE: Box[] = [4, 5, 9, 10];
const INSIDE: Box[] = [5, 6, 8, 9];

/** Easy hops: two-way pairs, pay 15:1. */
export const EASY_HOPS: HopKey[] = [
  "1-3",
  "1-4",
  "2-3",
  "1-5",
  "2-4",
  "1-6",
  "2-5",
  "3-4",
  "2-6",
  "3-5",
  "3-6",
  "4-5",
  "4-6",
];

/** Hard hops: matching pairs, pay 30:1. */
export const HARD_HOPS: HopKey[] = ["2-2", "3-3", "4-4", "5-5"];

export const ALL_HOPS: HopKey[] = [...EASY_HOPS, ...HARD_HOPS];

const HOP_SET = new Set<string>(ALL_HOPS);

export function isHopKey(value: string): value is HopKey {
  return HOP_SET.has(value);
}

export function isHardHop(key: HopKey): boolean {
  return HARD_HOPS.includes(key);
}

export function hopPaysToOne(key: HopKey): 15 | 30 {
  return isHardHop(key) ? 30 : 15;
}

export function hopDice(key: HopKey): { a: Die; b: Die } {
  const [left, right] = key.split("-").map(Number);
  return { a: left as Die, b: right as Die };
}

/** Order-independent hop key for a rolled pair, or null if that pair is not a hop. */
export function hopKeyFromDice(a: Die, b: Die): HopKey | null {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const key = `${lo}-${hi}`;
  return isHopKey(key) ? key : null;
}

export function hopWins(key: HopKey, a: Die, b: Die): boolean {
  return hopKeyFromDice(a, b) === key;
}

export function emptyHops(): Record<HopKey, number> {
  return {
    "1-3": 0,
    "1-4": 0,
    "2-3": 0,
    "1-5": 0,
    "2-4": 0,
    "1-6": 0,
    "2-5": 0,
    "3-4": 0,
    "2-6": 0,
    "3-5": 0,
    "3-6": 0,
    "4-5": 0,
    "4-6": 0,
    "2-2": 0,
    "3-3": 0,
    "4-4": 0,
    "5-5": 0,
  };
}

export function hopsTotal(bets: PracticeBets | null | undefined): number {
  const hops = bets?.hops;
  if (!hops) return 0;
  let n = 0;
  for (const key of ALL_HOPS) n += hops[key] || 0;
  return n;
}

export const PRACTICE_TABLE: TableRules = {
  min: 5,
  fieldTwo: 2,
  fieldTwelve: 3,
  odds: "3-4-5x",
  vigUpFront: true,
};

export const CHIP_VALUES = [1, 5, 10, 25, 100, 500] as const;
export const TABLE_MINS = [5, 10, 15, 25] as const;

/**
 * Place 6/8 pay 7:6, so the wager is always a $6 unit:
 * $5 → $6, $10 → $12, $15 → $18, $25 → $30, $100 → $120.
 * Other numbers: chip face value.
 */
export function placeIncrement(box: Box, chip: number): number {
  const n = Math.max(1, Math.round(chip));
  if (box === 6 || box === 8) return Math.max(6, Math.round((n * 6) / 5));
  return n;
}

export function layIncrement(_box: Box, chip: number): number {
  return Math.max(1, Math.round(chip));
}

export function layMinBet(box: Box, tableMin: number): number {
  return layIncrement(box, tableMin);
}

/** Buy 4 and 10 start at $20 (vig unit). Other buys use table min. */
export function buyMinBet(box: Box, tableMin: number): number {
  const min = Math.max(1, Math.round(tableMin));
  if (box === 4 || box === 10) return Math.max(20, min);
  return min;
}

/** 1-based count of rolls in the current shooter hand (resets after a 7-out). */
export function handRollSinceSevenOut(rolls: Roll[], shooter: number, rolling = false): number {
  const count = (s: number) => {
    let n = 0;
    for (let i = rolls.length - 1; i >= 0; i--) {
      if (rolls[i].shooter !== s) break;
      n += 1;
    }
    return n;
  };
  if (rolling) return count(shooter) + 1;
  if (!rolls.length) return 0;
  return count(rolls[rolls.length - 1].shooter);
}

/** 3-4-5x: pass/come odds max. Don't/DC odds max is 6x the line (same win cap). */
export function maxOdds(point: Box, line: number, laying: boolean): number {
  const flat = Math.max(0, line);
  if (laying) return flat * 6;
  if (point === 4 || point === 10) return flat * 3;
  if (point === 5 || point === 9) return flat * 4;
  return flat * 5;
}

export function emptyPracticeBets(): PracticeBets {
  return {
    pass: 0,
    passOdds: 0,
    dont: 0,
    dontOdds: 0,
    come: 0,
    comeOn: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    comeOddsOn: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    dc: 0,
    dcOn: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    dcOddsOn: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    place: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    buy: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    lay: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    layOdds: { 4: 0, 5: 0, 6: 0, 8: 0, 9: 0, 10: 0 },
    field: 0,
    hard: { 4: 0, 6: 0, 8: 0, 10: 0 },
    any7: 0,
    anyCraps: 0,
    yo: 0,
    two: 0,
    three: 0,
    twelve: 0,
    horn: 0,
    ce: 0,
    threeWay: 0,
    world: 0,
    hornHigh2: 0,
    hornHigh3: 0,
    hornHigh11: 0,
    hornHigh12: 0,
    big6: 0,
    big8: 0,
    hops: emptyHops(),
  };
}

export function defaultPractice(): PracticeState {
  return {
    bank: 300,
    buyIn: 300,
    tableMin: 5,
    chip: 5,
    take: false,
    paused: false,
    puck: { on: false },
    bets: emptyPracticeBets(),
    rolls: [],
    log: [],
    shooter: 1,
    shooterPnl: 0,
    lastShooterPnl: 0,
    offMode: false,
    offStep: 0,
    betOn: {},
    lastRepeat: null,
    lastBetOn: null,
    last: null,
    lastDelta: 0,
    msg: "",
  };
}

export function clonePracticeBets(b: PracticeBets): PracticeBets {
  const empty = emptyPracticeBets();
  return {
    ...empty,
    ...b,
    place: { ...empty.place, ...(b.place || {}) },
    buy: { ...empty.buy, ...(b.buy || {}) },
    lay: { ...empty.lay, ...(b.lay || {}) },
    layOdds: { ...empty.layOdds, ...(b.layOdds || {}) },
    comeOn: { ...empty.comeOn, ...(b.comeOn || {}) },
    comeOddsOn: { ...empty.comeOddsOn, ...(b.comeOddsOn || {}) },
    dcOn: { ...empty.dcOn, ...(b.dcOn || {}) },
    dcOddsOn: { ...empty.dcOddsOn, ...(b.dcOddsOn || {}) },
    hard: { ...empty.hard, ...(b.hard || {}) },
    hops: { ...emptyHops(), ...(b.hops || {}) },
  };
}

function cloneBets(b: PracticeBets): PracticeBets {
  return clonePracticeBets(b);
}

export function betsOnTable(b: PracticeBets): number {
  let n =
    b.pass +
    b.passOdds +
    b.dont +
    b.dontOdds +
    b.come +
    b.dc +
    b.field +
    b.any7 +
    b.anyCraps +
    b.yo +
    b.two +
    b.three +
    b.twelve +
    b.horn +
    b.ce +
    b.threeWay +
    b.world +
    b.hornHigh2 +
    b.hornHigh3 +
    b.hornHigh11 +
    b.hornHigh12 +
    b.big6 +
    b.big8;
  for (const box of BOXES) {
    n += b.place[box] || 0;
    n += b.buy[box] || 0;
    n += b.lay[box] || 0;
    n += b.layOdds[box] || 0;
    n += b.comeOn[box] || 0;
    n += b.comeOddsOn[box] || 0;
    n += b.dcOn[box] || 0;
    n += b.dcOddsOn[box] || 0;
  }
  for (const h of HARD) n += b.hard[h] || 0;
  n += hopsTotal(b);
  return n;
}

export function spotAmount(b: PracticeBets, spot: PracticeSpot): number {
  if (spot.startsWith("place")) {
    const n = Number(spot.replace("place", "")) as Box;
    return b.place[n] || 0;
  }
  if (spot.startsWith("buy")) {
    const n = Number(spot.replace("buy", "")) as Box;
    return b.buy[n] || 0;
  }
  if (spot.startsWith("layOdds")) {
    const n = Number(spot.replace("layOdds", "")) as Box;
    return b.layOdds[n] || 0;
  }
  if (spot.startsWith("lay")) {
    const n = Number(spot.replace("lay", "")) as Box;
    return b.lay[n] || 0;
  }
  if (spot.startsWith("comeOdds")) {
    const n = Number(spot.replace("comeOdds", "")) as Box;
    return b.comeOddsOn[n] || 0;
  }
  if (spot.startsWith("comeOn")) {
    const n = Number(spot.replace("comeOn", "")) as Box;
    return b.comeOn[n] || 0;
  }
  if (spot.startsWith("dcOdds")) {
    const n = Number(spot.replace("dcOdds", "")) as Box;
    return b.dcOddsOn[n] || 0;
  }
  if (spot.startsWith("dcOn")) {
    const n = Number(spot.replace("dcOn", "")) as Box;
    return b.dcOn[n] || 0;
  }
  if (spot.startsWith("hard")) {
    const n = Number(spot.replace("hard", "")) as HardWay;
    return b.hard[n] || 0;
  }
  if (spot === "pass") return b.pass;
  if (spot === "passOdds") return b.passOdds;
  if (spot === "dont") return b.dont;
  if (spot === "dontOdds") return b.dontOdds;
  if (spot === "come") return b.come;
  if (spot === "dc") return b.dc;
  if (spot === "field") return b.field;
  if (spot === "any7") return b.any7;
  if (spot === "anyCraps") return b.anyCraps;
  if (spot === "yo") return b.yo;
  if (spot === "two") return b.two;
  if (spot === "three") return b.three;
  if (spot === "twelve") return b.twelve;
  if (spot === "horn") return b.horn;
  if (spot === "ce") return b.ce;
  if (spot === "threeWay") return b.threeWay;
  if (spot === "world") return b.world;
  if (spot === "hornHigh2") return b.hornHigh2;
  if (spot === "hornHigh3") return b.hornHigh3;
  if (spot === "hornHigh11") return b.hornHigh11;
  if (spot === "hornHigh12") return b.hornHigh12;
  if (spot === "big6") return b.big6;
  if (spot === "big8") return b.big8;
  return 0;
}

function addToSpot(b: PracticeBets, spot: PracticeSpot, n: number) {
  if (spot.startsWith("place")) {
    const box = Number(spot.replace("place", "")) as Box;
    b.place[box] = Math.max(0, (b.place[box] || 0) + n);
    return;
  }
  if (spot.startsWith("buy")) {
    const box = Number(spot.replace("buy", "")) as Box;
    b.buy[box] = Math.max(0, (b.buy[box] || 0) + n);
    return;
  }
  if (spot.startsWith("layOdds")) {
    const box = Number(spot.replace("layOdds", "")) as Box;
    b.layOdds[box] = Math.max(0, (b.layOdds[box] || 0) + n);
    return;
  }
  if (spot.startsWith("lay")) {
    const box = Number(spot.replace("lay", "")) as Box;
    b.lay[box] = Math.max(0, (b.lay[box] || 0) + n);
    return;
  }
  if (spot.startsWith("comeOdds")) {
    const box = Number(spot.replace("comeOdds", "")) as Box;
    b.comeOddsOn[box] = Math.max(0, (b.comeOddsOn[box] || 0) + n);
    return;
  }
  if (spot.startsWith("comeOn")) {
    const box = Number(spot.replace("comeOn", "")) as Box;
    b.comeOn[box] = Math.max(0, (b.comeOn[box] || 0) + n);
    return;
  }
  if (spot.startsWith("dcOdds")) {
    const box = Number(spot.replace("dcOdds", "")) as Box;
    b.dcOddsOn[box] = Math.max(0, (b.dcOddsOn[box] || 0) + n);
    return;
  }
  if (spot.startsWith("dcOn")) {
    const box = Number(spot.replace("dcOn", "")) as Box;
    b.dcOn[box] = Math.max(0, (b.dcOn[box] || 0) + n);
    return;
  }
  if (spot.startsWith("hard")) {
    const h = Number(spot.replace("hard", "")) as HardWay;
    b.hard[h] = Math.max(0, (b.hard[h] || 0) + n);
    return;
  }
  const rec = b as unknown as Record<string, number>;
  rec[spot] = Math.max(0, (rec[spot] || 0) + n);
}

const CONTRACT_SPOTS = new Set<PracticeSpot>([
  "pass",
  "dont",
  "come",
  "dc",
  "comeOn4",
  "comeOn5",
  "comeOn6",
  "comeOn8",
  "comeOn9",
  "comeOn10",
  "dcOn4",
  "dcOn5",
  "dcOn6",
  "dcOn8",
  "dcOn9",
  "dcOn10",
]);

/** Bets the player can call on or off. Line and come flats are contracts. */
export const TOGGLE_SPOTS: PracticeSpot[] = [
  "passOdds",
  "dontOdds",
  "place4",
  "place5",
  "place6",
  "place8",
  "place9",
  "place10",
  "buy4",
  "buy5",
  "buy6",
  "buy8",
  "buy9",
  "buy10",
  "lay4",
  "lay5",
  "lay6",
  "lay8",
  "lay9",
  "lay10",
  "layOdds4",
  "layOdds5",
  "layOdds6",
  "layOdds8",
  "layOdds9",
  "layOdds10",
  "comeOdds4",
  "comeOdds5",
  "comeOdds6",
  "comeOdds8",
  "comeOdds9",
  "comeOdds10",
  "dcOdds4",
  "dcOdds5",
  "dcOdds6",
  "dcOdds8",
  "dcOdds9",
  "dcOdds10",
  "field",
  "hard4",
  "hard6",
  "hard8",
  "hard10",
  "any7",
  "anyCraps",
  "yo",
  "two",
  "three",
  "twelve",
  "horn",
  "ce",
  "threeWay",
  "world",
  "hornHigh2",
  "hornHigh3",
  "hornHigh11",
  "hornHigh12",
  "big6",
  "big8",
];

export function canToggleOff(spot: PracticeSpot): boolean {
  return !CONTRACT_SPOTS.has(spot);
}

/** House default before a player calls the bet on or off. */
export function houseWorking(spot: PracticeSpot, puckOn: boolean): boolean {
  if (!canToggleOff(spot)) return true;
  if (puckOn) return true;
  if (spot === "passOdds" || spot === "big6" || spot === "big8") return false;
  if (
    spot.startsWith("place") ||
    spot.startsWith("buy") ||
    spot.startsWith("hard") ||
    spot.startsWith("comeOdds") ||
    spot.startsWith("dcOdds")
  ) {
    return false;
  }
  return true;
}

/** True when this bet wins and loses on the next roll. */
export function betIsWorking(
  betOn: Partial<Record<PracticeSpot, boolean>> | undefined,
  spot: PracticeSpot,
  puckOn: boolean
): boolean {
  if (!canToggleOff(spot)) return true;
  if (spot.startsWith("layOdds")) {
    const lay = `lay${spot.slice("layOdds".length)}` as PracticeSpot;
    if (!betIsWorking(betOn, lay, puckOn)) return false;
  }
  const forced = betOn?.[spot];
  if (typeof forced === "boolean") return forced;
  return houseWorking(spot, puckOn);
}

export function spotLabel(spot: PracticeSpot): string {
  const named: Partial<Record<PracticeSpot, string>> = {
    passOdds: "Pass odds",
    dontOdds: "Don't odds",
    field: "Field",
    any7: "Any 7",
    anyCraps: "Any craps",
    yo: "Yo",
    two: "2",
    three: "3",
    twelve: "12",
    horn: "Horn",
    ce: "C & E",
    threeWay: "3-way",
    world: "World",
    hornHigh2: "Horn high 2",
    hornHigh3: "Horn high 3",
    hornHigh11: "Horn high 11",
    hornHigh12: "Horn high 12",
    big6: "Big 6",
    big8: "Big 8",
  };
  if (named[spot]) return named[spot];
  if (spot.startsWith("layOdds")) return `Lay odds ${spot.slice("layOdds".length)}`;
  if (spot.startsWith("comeOdds")) return `Come odds ${spot.slice("comeOdds".length)}`;
  if (spot.startsWith("dcOdds")) return `DC odds ${spot.slice("dcOdds".length)}`;
  if (spot.startsWith("place")) return `Place ${spot.slice("place".length)}`;
  if (spot.startsWith("buy")) return `Buy ${spot.slice("buy".length)}`;
  if (spot.startsWith("lay")) return `Lay ${spot.slice("lay".length)}`;
  if (spot.startsWith("hard")) return `Hard ${spot.slice("hard".length)}`;
  return spot;
}

function pruneBetOn(p: PracticeState) {
  const next = { ...(p.betOn || {}) };
  for (const spot of Object.keys(next) as PracticeSpot[]) {
    if (!spotAmount(p.bets, spot)) delete next[spot];
  }
  p.betOn = next;
}

function payLay(p: PracticeState, n: Box, oddsWorking: boolean) {
  const bets = p.bets;
  if (bets.lay[n]) profit(p, layPays(n, bets.lay[n], PRACTICE_TABLE.vigUpFront));
  if (bets.layOdds[n]) {
    if (oddsWorking) profit(p, dontOddsPays(n, bets.layOdds[n]));
    else {
      returnStake(p, bets.layOdds[n]);
      bets.layOdds[n] = 0;
    }
  }
}

function loseLay(p: PracticeState, n: Box, oddsWorking: boolean) {
  const bets = p.bets;
  if (bets.lay[n]) {
    drop(p, bets.lay[n]);
    bets.lay[n] = 0;
  }
  if (bets.layOdds[n]) {
    if (oddsWorking) drop(p, bets.layOdds[n]);
    else returnStake(p, bets.layOdds[n]);
    bets.layOdds[n] = 0;
  }
}

function hopOdds(total: Total): number {
  return total === 2 || total === 12 ? 30 : 15;
}

function resolveSplit(
  p: PracticeState,
  amt: number,
  t: Total,
  parts: { total: Total; units: number; odds: number }[],
  unitCount: number
) {
  const u = amt / unitCount;
  const hit = parts.find((x) => x.total === t);
  if (hit) {
    profit(p, u * hit.units * hit.odds);
    returnStake(p, u * hit.units);
    drop(p, amt - u * hit.units);
  } else {
    drop(p, amt);
  }
}

function settleHops(p: PracticeState, a: Die, b: Die) {
  const hops = { ...emptyHops(), ...(p.bets.hops || {}) };
  for (const key of ALL_HOPS) {
    const amt = hops[key] || 0;
    if (!amt) continue;
    if (hopWins(key, a, b)) {
      profit(p, amt * hopPaysToOne(key));
      returnStake(p, amt);
    } else {
      drop(p, amt);
    }
    hops[key] = 0;
  }
  p.bets.hops = hops;
}

function profit(p: PracticeState, n: number) {
  p.bank += n;
  p.lastDelta += n;
}

function returnStake(p: PracticeState, n: number) {
  p.bank += n;
}

function drop(p: PracticeState, amount: number) {
  p.lastDelta -= amount;
}

export function settlePractice(state: PracticeState, a: Die, b: Die, t: Total): PracticeState {
  const rollPuckOn = Boolean(state.puck.on);
  const p: PracticeState = {
    ...state,
    bets: cloneBets(state.bets),
    betOn: { ...(state.betOn || {}) },
    lastDelta: 0,
    last: { a, b, total: t },
    msg: "",
  };
  const bets = p.bets;
  const hardHit = a === b && (t === 4 || t === 6 || t === 8 || t === 10);
  function working(spot: PracticeSpot): boolean {
    return betIsWorking(p.betOn, spot, rollPuckOn);
  }

  if (bets.any7 && working("any7")) {
    if (t === 7) profit(p, bets.any7 * 4);
    else drop(p, bets.any7);
    if (t === 7) returnStake(p, bets.any7);
    bets.any7 = 0;
  }
  if (bets.anyCraps && working("anyCraps")) {
    if (t === 2 || t === 3 || t === 12) {
      profit(p, bets.anyCraps * 7);
      returnStake(p, bets.anyCraps);
    } else drop(p, bets.anyCraps);
    bets.anyCraps = 0;
  }
  if (bets.yo && working("yo")) {
    if (t === 11) {
      profit(p, bets.yo * 15);
      returnStake(p, bets.yo);
    } else drop(p, bets.yo);
    bets.yo = 0;
  }
  if (bets.two && working("two")) {
    if (t === 2) {
      profit(p, bets.two * 30);
      returnStake(p, bets.two);
    } else drop(p, bets.two);
    bets.two = 0;
  }
  if (bets.three && working("three")) {
    if (t === 3) {
      profit(p, bets.three * 15);
      returnStake(p, bets.three);
    } else drop(p, bets.three);
    bets.three = 0;
  }
  if (bets.twelve && working("twelve")) {
    if (t === 12) {
      profit(p, bets.twelve * 30);
      returnStake(p, bets.twelve);
    } else drop(p, bets.twelve);
    bets.twelve = 0;
  }
  if (bets.horn && working("horn")) {
    const u = bets.horn / 4;
    if (t === 2 || t === 12) {
      profit(p, u * 30);
      returnStake(p, u);
      drop(p, bets.horn - u);
    } else if (t === 3 || t === 11) {
      profit(p, u * 15);
      returnStake(p, u);
      drop(p, bets.horn - u);
    } else drop(p, bets.horn);
    bets.horn = 0;
  }
  if (bets.ce && working("ce")) {
    const u = bets.ce / 2;
    if (t === 2 || t === 3 || t === 12) {
      profit(p, u * 7);
      returnStake(p, u);
      drop(p, u);
    } else if (t === 11) {
      profit(p, u * 15);
      returnStake(p, u);
      drop(p, u);
    } else drop(p, bets.ce);
    bets.ce = 0;
  }
  if (bets.threeWay && working("threeWay")) {
    resolveSplit(
      p,
      bets.threeWay,
      t,
      [
        { total: 2, units: 1, odds: 30 },
        { total: 3, units: 1, odds: 15 },
        { total: 12, units: 1, odds: 30 },
      ],
      3
    );
    bets.threeWay = 0;
  }
  if (bets.world && working("world")) {
    const u = bets.world / 5;
    if (t === 7) {
      profit(p, u * 4);
      returnStake(p, u);
      drop(p, u * 4);
    } else if (t === 2 || t === 3 || t === 11 || t === 12) {
      profit(p, u * hopOdds(t));
      returnStake(p, u);
      drop(p, u * 4);
    } else drop(p, bets.world);
    bets.world = 0;
  }
  const hornHigh: { key: "hornHigh2" | "hornHigh3" | "hornHigh11" | "hornHigh12"; high: Total }[] = [
    { key: "hornHigh2", high: 2 },
    { key: "hornHigh3", high: 3 },
    { key: "hornHigh11", high: 11 },
    { key: "hornHigh12", high: 12 },
  ];
  for (const { key, high } of hornHigh) {
    const amt = bets[key];
    if (!amt || !working(key)) continue;
    const u = amt / 5;
    if (t === high) {
      profit(p, u * 2 * hopOdds(high));
      returnStake(p, u * 2);
      drop(p, u * 3);
    } else if (t === 2 || t === 3 || t === 11 || t === 12) {
      profit(p, u * hopOdds(t));
      returnStake(p, u);
      drop(p, u * 4);
    } else drop(p, amt);
    bets[key] = 0;
  }
  if (bets.field && working("field")) {
    const fp = fieldPays(t, bets.field, PRACTICE_TABLE);
    if (fp) {
      profit(p, fp);
      returnStake(p, bets.field);
    } else drop(p, bets.field);
    bets.field = 0;
  }
  settleHops(p, a, b);

  function hitCome(n: Box, oddsWorking: boolean) {
    if (!bets.comeOn[n]) return;
    profit(p, bets.comeOn[n]);
    returnStake(p, bets.comeOn[n]);
    if (bets.comeOddsOn[n]) {
      if (oddsWorking) profit(p, passOddsPays(n, bets.comeOddsOn[n]));
      returnStake(p, bets.comeOddsOn[n]);
    }
    bets.comeOn[n] = 0;
    bets.comeOddsOn[n] = 0;
  }
  function loseCome(n: Box, oddsWorking: boolean) {
    drop(p, bets.comeOn[n] || 0);
    if (bets.comeOddsOn[n]) {
      if (oddsWorking) drop(p, bets.comeOddsOn[n]);
      else returnStake(p, bets.comeOddsOn[n]);
    }
    bets.comeOn[n] = 0;
    bets.comeOddsOn[n] = 0;
  }
  function hitDc(n: Box, oddsWorking: boolean) {
    if (!bets.dcOn[n]) return;
    profit(p, bets.dcOn[n]);
    returnStake(p, bets.dcOn[n]);
    if (bets.dcOddsOn[n]) {
      if (oddsWorking) profit(p, dontOddsPays(n, bets.dcOddsOn[n]));
      returnStake(p, bets.dcOddsOn[n]);
    }
    bets.dcOn[n] = 0;
    bets.dcOddsOn[n] = 0;
  }
  function loseDc(n: Box, oddsWorking: boolean) {
    drop(p, bets.dcOn[n] || 0);
    if (bets.dcOddsOn[n]) {
      if (oddsWorking) drop(p, bets.dcOddsOn[n]);
      else returnStake(p, bets.dcOddsOn[n]);
    }
    bets.dcOn[n] = 0;
    bets.dcOddsOn[n] = 0;
  }
  function settleHardAndBig() {
    for (const n of HARD) {
      if (!bets.hard[n] || !working(`hard${n}` as PracticeSpot)) continue;
      if (t === 7 || (t === n && !hardHit)) {
        drop(p, bets.hard[n]);
        bets.hard[n] = 0;
      } else if (t === n && hardHit) {
        profit(p, bets.hard[n] * (n === 4 || n === 10 ? 7 : 9));
      }
    }
    if (bets.big6 && working("big6")) {
      if (t === 6) profit(p, bets.big6);
      else if (t === 7) {
        drop(p, bets.big6);
        bets.big6 = 0;
      }
    }
    if (bets.big8 && working("big8")) {
      if (t === 8) profit(p, bets.big8);
      else if (t === 7) {
        drop(p, bets.big8);
        bets.big8 = 0;
      }
    }
  }

  if (!p.puck.on) {
    if (t === 7 || t === 11) {
      if (bets.pass) profit(p, bets.pass);
      if (bets.dont) {
        drop(p, bets.dont);
        bets.dont = 0;
      }
    } else if (t === 2 || t === 3) {
      if (bets.pass) {
        drop(p, bets.pass);
        bets.pass = 0;
      }
      if (bets.dont) profit(p, bets.dont);
    } else if (t === 12) {
      if (bets.pass) {
        drop(p, bets.pass);
        bets.pass = 0;
      }
    } else if (isBox(t)) {
      p.puck = { on: true, point: t };
    }
    /* Come and DC flats always work. Everything else follows on/off. */
    if (t === 7) {
      for (const n of BOXES) {
        loseCome(n, working(`comeOdds${n}` as PracticeSpot));
        hitDc(n, working(`dcOdds${n}` as PracticeSpot));
        if (working(`lay${n}` as PracticeSpot)) {
          payLay(p, n, working(`layOdds${n}` as PracticeSpot));
        }
      }
    } else if (isBox(t)) {
      hitCome(t, working(`comeOdds${t}` as PracticeSpot));
      loseDc(t, working(`dcOdds${t}` as PracticeSpot));
      if (working(`lay${t}` as PracticeSpot)) {
        loseLay(p, t, working(`layOdds${t}` as PracticeSpot));
      }
    }
    for (const n of BOXES) {
      const placeOn = working(`place${n}` as PracticeSpot);
      const buyOn = working(`buy${n}` as PracticeSpot);
      if (t === 7) {
        if (bets.place[n] && placeOn) {
          drop(p, bets.place[n]);
          bets.place[n] = 0;
        }
        if (bets.buy[n] && buyOn) {
          drop(p, bets.buy[n]);
          bets.buy[n] = 0;
        }
      } else if (t === n) {
        if (bets.place[n] && placeOn) profit(p, placePays(n, bets.place[n]));
        if (bets.buy[n] && buyOn) profit(p, buyPays(n, bets.buy[n], PRACTICE_TABLE.vigUpFront));
      }
    }
    settleHardAndBig();
    pruneBetOn(p);
    return p;
  }

  const point = p.puck.point;
  settleHardAndBig();

  if (t === 7) {
    if (bets.come) {
      profit(p, bets.come);
      returnStake(p, bets.come);
      bets.come = 0;
    }
    if (bets.dc) {
      drop(p, bets.dc);
      bets.dc = 0;
    }
    if (bets.pass) {
      drop(p, bets.pass);
      bets.pass = 0;
    }
    if (bets.passOdds) {
      if (working("passOdds")) drop(p, bets.passOdds);
      else returnStake(p, bets.passOdds);
      bets.passOdds = 0;
    }
    if (bets.dont) profit(p, bets.dont);
    if (bets.dontOdds) {
      if (working("dontOdds")) profit(p, dontOddsPays(point, bets.dontOdds));
      returnStake(p, bets.dontOdds);
      bets.dontOdds = 0;
    }
    for (const n of BOXES) {
      loseCome(n, working(`comeOdds${n}` as PracticeSpot));
      hitDc(n, working(`dcOdds${n}` as PracticeSpot));
      if (bets.place[n] && working(`place${n}` as PracticeSpot)) {
        drop(p, bets.place[n]);
        bets.place[n] = 0;
      }
      if (bets.buy[n] && working(`buy${n}` as PracticeSpot)) {
        drop(p, bets.buy[n]);
        bets.buy[n] = 0;
      }
      if (working(`lay${n}` as PracticeSpot)) {
        payLay(p, n, working(`layOdds${n}` as PracticeSpot));
      }
    }
    p.puck = { on: false };
    p.shooter += 1;
  } else if (t === point) {
    if (bets.pass) profit(p, bets.pass);
    if (bets.passOdds) {
      if (working("passOdds")) profit(p, passOddsPays(point, bets.passOdds));
      returnStake(p, bets.passOdds);
      bets.passOdds = 0;
    }
    if (bets.dont) {
      drop(p, bets.dont);
      bets.dont = 0;
    }
    if (bets.dontOdds) {
      if (working("dontOdds")) drop(p, bets.dontOdds);
      else returnStake(p, bets.dontOdds);
      bets.dontOdds = 0;
    }
    if (bets.place[t] && working(`place${t}` as PracticeSpot)) profit(p, placePays(t, bets.place[t]));
    if (bets.buy[t] && working(`buy${t}` as PracticeSpot)) {
      profit(p, buyPays(t, bets.buy[t], PRACTICE_TABLE.vigUpFront));
    }
    if (working(`lay${t}` as PracticeSpot)) loseLay(p, t, working(`layOdds${t}` as PracticeSpot));
    hitCome(t, working(`comeOdds${t}` as PracticeSpot));
    loseDc(t, working(`dcOdds${t}` as PracticeSpot));
    if (bets.come) {
      bets.comeOn[t] = (bets.comeOn[t] || 0) + bets.come;
      bets.come = 0;
    }
    if (bets.dc) {
      bets.dcOn[t] = (bets.dcOn[t] || 0) + bets.dc;
      bets.dc = 0;
    }
    p.puck = { on: false };
  } else {
    if (isBox(t) && bets.place[t] && working(`place${t}` as PracticeSpot)) {
      profit(p, placePays(t, bets.place[t]));
    }
    if (isBox(t) && bets.buy[t] && working(`buy${t}` as PracticeSpot)) {
      profit(p, buyPays(t, bets.buy[t], PRACTICE_TABLE.vigUpFront));
    }
    if (isBox(t) && working(`lay${t}` as PracticeSpot)) {
      loseLay(p, t, working(`layOdds${t}` as PracticeSpot));
    }
    if (isBox(t)) {
      hitCome(t, working(`comeOdds${t}` as PracticeSpot));
      loseDc(t, working(`dcOdds${t}` as PracticeSpot));
    }
    if (bets.come) {
      if (t === 11) profit(p, bets.come);
      else if (t === 2 || t === 3 || t === 12) {
        drop(p, bets.come);
        bets.come = 0;
      } else if (isBox(t)) {
        bets.comeOn[t] = (bets.comeOn[t] || 0) + bets.come;
        bets.come = 0;
      }
    }
    if (bets.dc) {
      if (t === 11) {
        drop(p, bets.dc);
        bets.dc = 0;
      } else if (t === 2 || t === 3) profit(p, bets.dc);
      else if (t === 12) {
        /* bar — push */
      } else if (isBox(t)) {
        bets.dcOn[t] = (bets.dcOn[t] || 0) + bets.dc;
        bets.dc = 0;
      }
    }
  }
  pruneBetOn(p);
  return p;
}

/** Load a saved Practice session. Missing `hops` is treated as nothing up. */
export function parsePracticeSave(raw: string | null): PracticeState {
  if (!raw) return defaultPractice();
  try {
    const p = JSON.parse(raw) as PracticeState;
    if (typeof p.bank !== "number") return defaultPractice();
    const empty = emptyPracticeBets();
    const offStep: 0 | 1 | 2 | 3 =
      p.offStep === 1 || p.offStep === 2 || p.offStep === 3 ? p.offStep : p.offMode ? 1 : 0;
    const bets = clonePracticeBets({
      ...empty,
      ...(p.bets || {}),
      hops: p.bets?.hops,
    });
    return {
      ...defaultPractice(),
      ...p,
      log: Array.isArray(p.log) ? p.log : [],
      bets,
      lastRepeat: p.lastRepeat ? clonePracticeBets(p.lastRepeat) : null,
      offStep,
      offMode: offStep > 0,
      betOn: { ...(p.betOn || {}) },
      lastBetOn: p.lastBetOn ? { ...p.lastBetOn } : null,
    };
  } catch {
    return defaultPractice();
  }
}

function load(): PracticeState {
  if (typeof window === "undefined") return defaultPractice();
  try {
    return parsePracticeSave(localStorage.getItem(KEY));
  } catch {
    return defaultPractice();
  }
}

function save(p: PracticeState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked */
  }
}

const SERVER_SNAP = defaultPractice();
let snapshot: PracticeState = SERVER_SNAP;
let hydrated = false;
const listeners = new Set<() => void>();

function getSnapshot(): PracticeState {
  return snapshot;
}

function getServerSnapshot(): PracticeState {
  return SERVER_SNAP;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!hydrated) {
    hydrated = true;
    snapshot = load();
    queueMicrotask(() => listeners.forEach((l) => l()));
  }
  return () => listeners.delete(cb);
}

function commit(next: PracticeState) {
  snapshot = next;
  save(next);
  listeners.forEach((l) => l());
}

function patch(fn: (cur: PracticeState) => PracticeState) {
  const cur = getSnapshot();
  const next = fn(cur);
  if (next === cur) return;
  commit(next);
}

export function pausePractice() {
  patch((cur) => (cur.paused ? cur : { ...cur, paused: true, msg: "Paused." }));
}

type UndoSnap = {
  bank: number;
  bets: PracticeBets;
  betOn: Partial<Record<PracticeSpot, boolean>>;
};
let undoStack: UndoSnap[] = [];

function pushUndo(cur: PracticeState) {
  undoStack = [
    ...undoStack,
    { bank: cur.bank, bets: cloneBets(cur.bets), betOn: { ...(cur.betOn || {}) } },
  ].slice(-20);
}

function toggleOne(cur: PracticeState, spot: PracticeSpot): PracticeState {
  const have = spotAmount(cur.bets, spot);
  if (!have) return { ...cur, msg: "No bet on that spot." };
  if (!canToggleOff(spot)) return { ...cur, msg: "Pass, don't, and come flats stay working." };
  if (spot.startsWith("layOdds")) {
    const lay = `lay${spot.slice("layOdds".length)}` as PracticeSpot;
    if (!betIsWorking(cur.betOn, lay, cur.puck.on)) {
      return { ...cur, msg: "Lay odds stay off while that lay is off." };
    }
  }
  pushUndo(cur);
  const on = betIsWorking(cur.betOn, spot, cur.puck.on);
  const nextOn = !on;
  const betOn = { ...(cur.betOn || {}) };
  if (nextOn === houseWorking(spot, cur.puck.on)) delete betOn[spot];
  else betOn[spot] = nextOn;
  return {
    ...cur,
    betOn,
    msg: `${spotLabel(spot)} ${nextOn ? "on" : "off"}.`,
  };
}

function returnOrphanOdds(next: PracticeState) {
  const b = next.bets;
  for (const n of BOXES) {
    if (!b.comeOn[n] && b.comeOddsOn[n]) {
      next.bank += b.comeOddsOn[n];
      b.comeOddsOn[n] = 0;
    }
    if (!b.dcOn[n] && b.dcOddsOn[n]) {
      next.bank += b.dcOddsOn[n];
      b.dcOddsOn[n] = 0;
    }
    if (!b.lay[n] && b.layOdds[n]) {
      next.bank += b.layOdds[n];
      b.layOdds[n] = 0;
    }
  }
  if (!b.pass && b.passOdds) {
    next.bank += b.passOdds;
    b.passOdds = 0;
  }
  if (!b.dont && b.dontOdds) {
    next.bank += b.dontOdds;
    b.dontOdds = 0;
  }
}

const LINE_SPOTS: PracticeSpot[] = ["pass", "come", "dont", "dc", "field"];

function boxFromSpot(spot: string, prefix: string): Box {
  return Number(spot.replace(prefix, "")) as Box;
}

function placeChip(next: PracticeState, spot: PracticeSpot, chip: number, exact = false): string | null {
  if (spot.startsWith("layOdds") && !next.bets.lay[boxFromSpot(spot, "layOdds")]) {
    return "Lay odds only with a lay bet on that number.";
  }
  if (spot === "passOdds" && (!next.puck.on || !next.bets.pass)) {
    return "Pass odds only with a pass bet and a point on.";
  }
  if (spot === "dontOdds" && (!next.puck.on || !next.bets.dont)) {
    return "Don't odds only with a don't pass bet and a point on.";
  }
  if (spot.startsWith("comeOdds") && !next.bets.comeOn[boxFromSpot(spot, "comeOdds")]) {
    return "Come odds after the come bet moves here — tap C ODDS.";
  }
  if (spot.startsWith("dcOdds") && !next.bets.dcOn[boxFromSpot(spot, "dcOdds")]) {
    return "Don't come odds after the DC bet moves here — tap DC ODDS.";
  }
  if (spot === "dont" && next.puck.on) {
    return "Don't Pass only on the come-out. Puck is on.";
  }
  if ((spot === "buy6" || spot === "buy8") && !next.take) {
    return "No buy on 6 or 8 — place them (7:6 is better).";
  }
  if ((spot === "come" || spot === "dc") && !next.puck.on) {
    return "Come / Don't Come after a point is on.";
  }
  if (spot.startsWith("comeOn") && !next.bets.comeOn[boxFromSpot(spot, "comeOn")]) {
    return "Come bets move here from the COME box. Then tap C ODDS.";
  }
  if (spot.startsWith("dcOn") && !next.bets.dcOn[boxFromSpot(spot, "dcOn")]) {
    return "Don't come bets move here from the Don't Come bar. Then tap DC ODDS.";
  }

  const have = spotAmount(next.bets, spot);
  const min = next.tableMin || 5;
  let amt = Math.max(1, Math.round(chip));

  if (spot.startsWith("place")) {
    const box = boxFromSpot(spot, "place");
    amt = placeIncrement(box, chip);
    if (!have) amt = Math.max(amt, placeIncrement(box, min));
  } else if (spot.startsWith("buy")) {
    const box = boxFromSpot(spot, "buy");
    if (!have) amt = Math.max(amt, buyMinBet(box, min));
  } else if (
    !have &&
    ((spot.startsWith("lay") && !spot.startsWith("layOdds")) || LINE_SPOTS.includes(spot))
  ) {
    amt = Math.max(amt, min);
  }

  if (spot === "passOdds" && next.puck.on) {
    const cap = maxOdds(next.puck.point, next.bets.pass, false);
    const room = cap - have;
    if (room <= 0) return "Max 3-4-5x pass odds.";
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("comeOdds")) {
    const box = boxFromSpot(spot, "comeOdds");
    const cap = maxOdds(box, next.bets.comeOn[box] || 0, false);
    const room = cap - have;
    if (room <= 0) return "Max 3-4-5x come odds on that number.";
    amt = Math.min(amt, room);
  }
  if (spot === "dontOdds" && next.puck.on) {
    const cap = maxOdds(next.puck.point, next.bets.dont, true);
    const room = cap - have;
    if (room <= 0) return "Max 3-4-5x don't odds.";
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("dcOdds")) {
    const box = boxFromSpot(spot, "dcOdds");
    const cap = maxOdds(box, next.bets.dcOn[box] || 0, true);
    const room = cap - have;
    if (room <= 0) return "Max 3-4-5x don't come odds on that number.";
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("layOdds")) {
    const box = boxFromSpot(spot, "layOdds");
    const cap = maxOdds(box, next.bets.lay[box] || 0, true);
    const room = cap - have;
    if (room <= 0) return "Max 3-4-5x lay odds on that number.";
    amt = Math.min(amt, room);
  }

  let vig = 0;
  if (spot.startsWith("buy")) {
    const box = boxFromSpot(spot, "buy");
    vig = Math.max(0, buyVig(have + amt) - buyVig(have));
  } else if (spot.startsWith("lay") && !spot.startsWith("layOdds")) {
    const box = boxFromSpot(spot, "lay");
    vig = Math.max(0, layVig(box, have + amt) - layVig(box, have));
  }
  const cost = amt + vig;
  if (next.bank < cost) {
    return vig ? `Need $${Math.round(cost)} (includes $${vig} vig).` : "Not enough bank.";
  }
  next.bank -= cost;
  addToSpot(next.bets, spot, amt);
  if (vig) {
    const kind = spot.startsWith("buy") ? "Buy" : "Lay";
    next.msg = `${kind} $${Math.round(amt)} + $${vig} vig`;
  }
  return null;
}

export type HopPlaceResult = { ok: true; state: PracticeState } | { ok: false; state: PracticeState; error: string };

function hopAmount(bets: PracticeBets, key: HopKey): number {
  return bets.hops?.[key] || 0;
}

/** Place the selected chip on one hop pair. Hops use chip face value, min $1. */
export function placeHopBet(cur: PracticeState, key: HopKey, chip = cur.chip): HopPlaceResult {
  if (cur.paused) return { ok: false, state: cur, error: "Paused — resume or leave." };
  if (!isHopKey(key)) return { ok: false, state: cur, error: "Unknown hop." };
  const amt = Math.max(1, Math.round(chip));
  if (cur.bank < amt) return { ok: false, state: { ...cur, msg: "Not enough bank." }, error: "Not enough bank." };
  const next: PracticeState = {
    ...cur,
    bets: cloneBets(cur.bets),
    bank: cur.bank - amt,
    take: false,
    msg: `Hop ${key} $${amt}`,
  };
  next.bets.hops = { ...emptyHops(), ...(next.bets.hops || {}) };
  next.bets.hops[key] = hopAmount(next.bets, key) + amt;
  return { ok: true, state: next };
}

/** Remove up to `chip` dollars from one hop pair. */
export function removeHopBet(cur: PracticeState, key: HopKey, chip = cur.chip): HopPlaceResult {
  if (cur.paused) return { ok: false, state: cur, error: "Paused — resume or leave." };
  const have = hopAmount(cur.bets, key);
  const n = Math.min(Math.max(1, Math.round(chip)), have);
  if (!n) return { ok: false, state: cur, error: "No hop on that pair." };
  const next: PracticeState = {
    ...cur,
    bets: cloneBets(cur.bets),
    bank: cur.bank + n,
    msg: `Took down hop ${key} $${n}`,
  };
  next.bets.hops = { ...emptyHops(), ...(next.bets.hops || {}) };
  next.bets.hops[key] = have - n;
  return { ok: true, state: next };
}

export function clearHopBet(cur: PracticeState, key: HopKey): HopPlaceResult {
  const have = hopAmount(cur.bets, key);
  if (!have) return { ok: false, state: cur, error: "No hop on that pair." };
  return removeHopBet(cur, key, have);
}

export function clearAllHops(cur: PracticeState): HopPlaceResult {
  if (cur.paused) return { ok: false, state: cur, error: "Paused — resume or leave." };
  const back = hopsTotal(cur.bets);
  if (!back) return { ok: false, state: { ...cur, msg: "No hops up." }, error: "No hops up." };
  const next: PracticeState = {
    ...cur,
    bets: cloneBets(cur.bets),
    bank: cur.bank + back,
    msg: `Cleared hops $${Math.round(back)}`,
  };
  next.bets.hops = emptyHops();
  return { ok: true, state: next };
}

export type PracticeLeaveChoice = "save-exit" | "end" | "cancel";

export type PracticeLeaveResult = {
  state: PracticeState;
  goHome: boolean;
  exitFullscreen: boolean;
  reset: boolean;
};

/** Reset a Practice session the same way the old End game button did. */
export function resetPracticeSession(cur: PracticeState): PracticeState {
  return {
    ...defaultPractice(),
    buyIn: cur.buyIn,
    tableMin: cur.tableMin,
    bank: cur.buyIn,
    chip: cur.chip,
    paused: false,
    msg: "New game.",
  };
}

/**
 * Leave dialog outcomes.
 * Save & exit keeps the live session so `/practice` can resume it.
 * End game resets the session and stays at the table.
 * Cancel stays put with no change.
 */
export function applyPracticeLeave(cur: PracticeState, choice: PracticeLeaveChoice): PracticeLeaveResult {
  if (choice === "save-exit") {
    return { state: cur, goHome: true, exitFullscreen: true, reset: false };
  }
  if (choice === "end") {
    return { state: resetPracticeSession(cur), goHome: false, exitFullscreen: false, reset: true };
  }
  return { state: cur, goHome: false, exitFullscreen: false, reset: false };
}

export function takeAllPracticeBetsDown(cur: PracticeState): PracticeState {
  const back = betsOnTable(cur.bets);
  if (!back) return { ...cur, take: false, msg: "No bets up." };
  return {
    ...cur,
    bank: cur.bank + back,
    bets: emptyPracticeBets(),
    betOn: {},
    take: false,
    msg: `All bets down $${Math.round(back)}`,
  };
}

export function repeatPracticeBets(cur: PracticeState): PracticeState {
  if (!cur.lastRepeat) return { ...cur, msg: "No previous bets to repeat." };
  const wealth = cur.bank + betsOnTable(cur.bets);
  const cost = betsOnTable(cur.lastRepeat);
  if (wealth < cost) return { ...cur, msg: `Need $${Math.round(cost)} to repeat.` };
  const next = {
    ...cur,
    bets: cloneBets(cur.lastRepeat),
    betOn: { ...(cur.lastBetOn || {}) },
    bank: wealth - cost,
    take: false,
    msg: "Repeated last bets.",
  };
  pruneBetOn(next);
  return next;
}

export function usePractice() {
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const tapSpot = useCallback((spot: PracticeSpot) => {
    patch((cur) => {
      if (cur.paused) return { ...cur, msg: "Paused — resume or leave." };
      if (cur.offMode) return toggleOne(cur, spot);
      const next = { ...cur, bets: cloneBets(cur.bets), msg: "" };
      const chip = Math.max(next.chip, 1);
      if (next.take) {
        const have = spotAmount(next.bets, spot);
        const n = Math.min(chip, have);
        if (!n) return cur;
        pushUndo(cur);
        addToSpot(next.bets, spot, -n);
        next.bank += n;
        returnOrphanOdds(next);
        pruneBetOn(next);
        next.msg = `Took down $${Math.round(n)}`;
        return next;
      }
      const err = placeChip(next, spot, chip);
      if (err) {
        next.msg = err;
        return next;
      }
      pushUndo(cur);
      return next;
    });
  }, []);

  const moveBet = useCallback((from: PracticeSpot, to: PracticeSpot) => {
    patch((cur) => {
      if (cur.paused || from === to) return cur;
      const amt = spotAmount(cur.bets, from);
      if (!amt) return cur;
      pushUndo(cur);
      const next = { ...cur, bets: cloneBets(cur.bets), msg: "" };
      addToSpot(next.bets, from, -amt);
      next.bank += amt;
      const err = placeChip(next, to, amt, true);
      if (err) {
        addToSpot(next.bets, from, amt);
        next.bank -= amt;
        next.msg = err;
        return next;
      }
      returnOrphanOdds(next);
      pruneBetOn(next);
      next.msg = `Moved $${Math.round(amt)}`;
      return next;
    });
  }, []);

  const repeatBets = useCallback(() => {
    patch((cur) => {
      if (cur.paused) return cur;
      const next = repeatPracticeBets(cur);
      if (next === cur || next.msg !== "Repeated last bets.") return next;
      pushUndo(cur);
      return next;
    });
  }, []);

  const clearSpot = useCallback((spot: PracticeSpot) => {
    patch((cur) => {
      if (cur.paused) return cur;
      const have = spotAmount(cur.bets, spot);
      if (!have) return cur;
      pushUndo(cur);
      const next = { ...cur, bets: cloneBets(cur.bets), msg: "" };
      addToSpot(next.bets, spot, -have);
      next.bank += have;
      returnOrphanOdds(next);
      pruneBetOn(next);
      next.msg = `Removed $${Math.round(have)}`;
      return next;
    });
  }, []);

  const setChip = useCallback((chip: number) => {
    patch((cur) => ({ ...cur, chip, take: false, offMode: false, offStep: 0, msg: "" }));
  }, []);

  const toggleTake = useCallback(() => {
    patch((cur) => ({ ...cur, take: !cur.take, offMode: false, offStep: 0, msg: "" }));
  }, []);

  const cycleOff = useCallback(() => {
    patch((cur) => {
      if (cur.paused) return { ...cur, msg: "Paused — resume or leave." };
      const step = cur.offStep || 0;
      if (step === 0) {
        return {
          ...cur,
          offStep: 1,
          offMode: true,
          take: false,
          msg: "Tap a bet to turn it on or off.",
        };
      }
      if (step === 3) {
        return { ...cur, offStep: 0, offMode: false, take: false, msg: "Placing bets." };
      }
      const on = step === 1;
      const betOn = { ...(cur.betOn || {}) };
      let n = 0;
      for (const spot of TOGGLE_SPOTS) {
        if (!spotAmount(cur.bets, spot)) {
          delete betOn[spot];
          continue;
        }
        betOn[spot] = on;
        n += 1;
      }
      if (n) pushUndo(cur);
      const emptyMsg = betsOnTable(cur.bets) > 0 ? "Line and come bets stay working." : "No bets up.";
      return {
        ...cur,
        betOn,
        offStep: on ? 2 : 3,
        offMode: true,
        take: false,
        msg: n
          ? on
            ? "All bets on."
            : "All bets off. Pass, don't, and come flats stay working."
          : emptyMsg,
      };
    });
  }, []);

  const rollOnce = useCallback(() => {
    const pair = truePair();
    patch((cur) => {
      if (cur.paused) return cur;
      undoStack = [];
      const lastRepeat = cloneBets(cur.bets);
      const lastBetOn = { ...(cur.betOn || {}) };
      const settled = settlePractice(cur, pair.a, pair.b, pair.total);
      settled.lastRepeat = lastRepeat;
      settled.lastBetOn = lastBetOn;
      settled.shooterPnl = (cur.shooterPnl || 0) + settled.lastDelta;
      if (settled.shooter !== cur.shooter) {
        settled.lastShooterPnl = settled.shooterPnl;
        settled.shooterPnl = 0;
      }
      const roll: Roll = {
        a: pair.a,
        b: pair.b,
        total: pair.total,
        at: Date.now(),
        shooter: cur.shooter,
      };
      let handRoll = 1;
      for (let i = cur.rolls.length - 1; i >= 0; i--) {
        if (cur.rolls[i].shooter !== cur.shooter) break;
        handRoll += 1;
      }
      settled.rolls = [...cur.rolls, roll].slice(-MAX_ROLLS);
      settled.log = [
        ...(cur.log || []),
        {
          a: pair.a,
          b: pair.b,
          total: pair.total,
          delta: settled.lastDelta,
          at: Date.now(),
          handRoll,
        },
      ].slice(-MAX_LOG);
      const sign = settled.lastDelta > 0 ? "+" : settled.lastDelta < 0 ? "-" : "";
      settled.msg = `This roll ${sign}$${Math.abs(Math.round(settled.lastDelta))}`;
      const parked = BOXES.filter(
        (n) => (settled.bets.comeOn[n] || 0) > (lastRepeat.comeOn[n] || 0)
      );
      if (parked.length) {
        settled.msg += ` · tap C ODDS on ${parked.join("/")}`;
      }
      return settled;
    });
    return pair;
  }, []);

  const cycleDown = useCallback(() => {
    patch((cur) => {
      if (cur.paused) return { ...cur, msg: "Paused — resume or leave." };
      if (!cur.take) {
        return {
          ...cur,
          take: true,
          offMode: false,
          offStep: 0,
          msg: "Tap a bet to take it down.",
        };
      }
      const next = takeAllPracticeBetsDown(cur);
      if (next.msg === "No bets up.") return next;
      pushUndo(cur);
      return next;
    });
  }, []);

  const undoBet = useCallback(() => {
    patch((cur) => {
      if (cur.paused) return cur;
      const prev = undoStack.pop();
      if (!prev) return { ...cur, msg: "Nothing to undo." };
      return {
        ...cur,
        bank: prev.bank,
        bets: cloneBets(prev.bets),
        betOn: { ...(prev.betOn || {}) },
        take: false,
        msg: "Undid last bet.",
      };
    });
  }, []);

  const placeSet = useCallback((boxes: Box[], label: string) => {
    patch((cur) => {
      if (cur.paused) return cur;
      const min = cur.tableMin || 5;
      const chip = Math.max(1, Math.round(cur.chip));
      const adds = boxes.map((n) => {
        const buy = cur.bets.buy[n] || 0;
        const lay = cur.bets.lay[n] || 0;
        const place = cur.bets.place[n] || 0;
        if (buy) return { kind: "buy" as const, n, amt: chip };
        if (lay) return { kind: "lay" as const, n, amt: chip };
        const inc = placeIncrement(n, chip);
        const amt = place ? inc : Math.max(inc, placeIncrement(n, min));
        return { kind: "place" as const, n, amt };
      });
      const priced = adds.map((a) => {
        if (a.kind === "buy") {
          const have = cur.bets.buy[a.n] || 0;
          const vig = Math.max(0, buyVig(have + a.amt) - buyVig(have));
          return { ...a, vig };
        }
        if (a.kind === "lay") {
          const have = cur.bets.lay[a.n] || 0;
          const vig = Math.max(0, layVig(a.n, have + a.amt) - layVig(a.n, have));
          return { ...a, vig };
        }
        return { ...a, vig: 0 };
      });
      const need = priced.reduce((s, a) => s + a.amt + a.vig, 0);
      if (cur.bank < need) return { ...cur, msg: `Need $${need} for ${label}.` };
      pushUndo(cur);
      const next = { ...cur, bets: cloneBets(cur.bets), take: false, msg: "" };
      let vigTotal = 0;
      for (const a of priced) {
        next.bank -= a.amt + a.vig;
        vigTotal += a.vig;
        if (a.kind === "buy") next.bets.buy[a.n] = (next.bets.buy[a.n] || 0) + a.amt;
        else if (a.kind === "lay") next.bets.lay[a.n] = (next.bets.lay[a.n] || 0) + a.amt;
        else next.bets.place[a.n] = (next.bets.place[a.n] || 0) + a.amt;
      }
      const kinds = [...new Set(priced.map((a) => a.kind))];
      next.msg =
        kinds.length === 1 && kinds[0] !== "place"
          ? `${label} +$${chip} on existing ${kinds[0]} bets${vigTotal ? ` + $${vigTotal} vig` : ""}.`
          : `${label} + selected chip on what’s already up (buy/lay stay buy/lay${vigTotal ? `; +$${vigTotal} vig` : ""}).`;
      return next;
    });
  }, []);

  const pause = useCallback(() => {
    patch((cur) => (cur.paused ? cur : { ...cur, paused: true, msg: "Paused." }));
  }, []);

  const resume = useCallback(() => {
    patch((cur) => ({ ...cur, paused: false, msg: "" }));
  }, []);

  const noteHopsOnOff = useCallback(() => {
    patch((cur) => ({ ...cur, msg: "Hop bets are one-roll and stay working." }));
  }, []);

  const tapHop = useCallback((key: HopKey) => {
    patch((cur) => {
      if (cur.paused) return { ...cur, msg: "Paused — resume or leave." };
      const result = cur.take ? removeHopBet(cur, key, cur.chip) : placeHopBet(cur, key, cur.chip);
      if (!result.ok) return result.state.msg ? result.state : { ...cur, msg: result.error };
      pushUndo(cur);
      return result.state;
    });
  }, []);

  const clearHop = useCallback((key: HopKey) => {
    patch((cur) => {
      if (cur.paused) return cur;
      const result = clearHopBet(cur, key);
      if (!result.ok) return cur;
      pushUndo(cur);
      return result.state;
    });
  }, []);

  const clearHops = useCallback(() => {
    patch((cur) => {
      if (cur.paused) return cur;
      const result = clearAllHops(cur);
      if (!result.ok) return result.state.msg ? result.state : cur;
      pushUndo(cur);
      return result.state;
    });
  }, []);

  const endGame = useCallback(() => {
    const cur = getSnapshot();
    undoStack = [];
    commit(resetPracticeSession(cur));
  }, []);

  const saveAndExit = useCallback(() => {
    const cur = getSnapshot();
    save(cur);
    return applyPracticeLeave(cur, "save-exit");
  }, []);

  const setBankSettings = useCallback((buyIn: number, tableMin: number) => {
    const bank = Math.max(1, Math.round(buyIn));
    const min = [5, 10, 15, 25].includes(tableMin) ? tableMin : 5;
    patch((cur) => ({
      ...cur,
      buyIn: bank,
      tableMin: min,
      bank,
      paused: false,
      msg: `Bank $${bank} · table min $${min}`,
    }));
  }, []);

  const reset = useCallback(() => {
    undoStack = [];
    const cur = getSnapshot();
    commit({
      ...defaultPractice(),
      buyIn: cur.buyIn,
      tableMin: cur.tableMin,
      bank: cur.buyIn,
      chip: cur.chip,
    });
  }, []);

  return {
    state,
    ready: true,
    tapSpot,
    moveBet,
    repeatBets,
    clearSpot,
    setChip,
    toggleTake,
    cycleOff,
    rollOnce,
    cycleDown,
    undoBet,
    placeAcross: () => placeSet(ACROSS, "Across"),
    placeInside: () => placeSet(INSIDE, "Inside"),
    placeOutside: () => placeSet(OUTSIDE, "Outside"),
    pause,
    resume,
    endGame,
    saveAndExit,
    tapHop,
    clearHop,
    clearHops,
    noteHopsOnOff,
    setBankSettings,
    reset,
  };
}
