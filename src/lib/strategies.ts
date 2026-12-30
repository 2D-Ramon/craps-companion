import type {
  Box,
  BuiltinStrategyId,
  CustomStrategy,
  OpenBets,
  Puck,
  Roll,
  StrategyId,
  TableRules,
} from "./types";
import { emptyBets, maxOddsAmount, oddsMultiple, settle, upFrontVigCharge } from "./payouts";
import type { RollCall } from "./puck";
import {
  afterRoll,
  describeCustom as describePlan,
  migrateCustom,
  seedFromPlan,
  type HitMap,
} from "./strategyEngine";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];

export const STRATEGIES: BuiltinStrategyId[] = [
  "track",
  "pass-odds",
  "three-point-molly",
  "three-point-dolly",
  "place-68",
  "iron-cross",
  "dont-pass",
];

export const STRATEGY_LABEL: Record<BuiltinStrategyId, string> = {
  track: "Track only",
  "pass-odds": "Pass + odds",
  "three-point-molly": "Three Point Molly",
  "three-point-dolly": "3 Point Dolly",
  "place-68": "Place 6 & 8",
  "iron-cross": "Iron Cross",
  "dont-pass": "Don't Pass + odds",
};

export const STRATEGY_BLURB: Record<BuiltinStrategyId, string> = {
  track: "Log rolls and stats. No auto bets.",
  "pass-odds": "Pass line at table min, odds 3-4-5x when the point is on.",
  "three-point-molly":
    "Pass line plus two come bets, full odds on each. Keep three points working.",
  "three-point-dolly":
    "Don't Pass plus two don't come bets, full lay odds on each. Keep three points working.",
  "place-68": "Place 6 and 8 (inside) and collect.",
  "iron-cross": "Place 5, 6, 8 plus a field bet. Covers everything but 7.",
  "dont-pass": "Don't Pass at table min, lay odds when the point is on.",
};

export function isBuiltin(id: string): id is BuiltinStrategyId {
  return (STRATEGIES as string[]).includes(id);
}

/** Buy-in default when `/table` has no usable `?strategy=` value. */
export const DEFAULT_BUYIN_STRATEGY: BuiltinStrategyId = "place-68";

/**
 * Resolve `/table?strategy=` for the buy-in picker.
 * Valid built-in or saved custom ids win; missing or unknown values fall back.
 */
export function tableStrategyFromQuery(
  value: string | string[] | null | undefined,
  customIds: readonly string[] = [],
): StrategyId {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
  if (!raw) return DEFAULT_BUYIN_STRATEGY;
  if (isBuiltin(raw)) return raw;
  if (customIds.includes(raw)) return raw;
  return DEFAULT_BUYIN_STRATEGY;
}

export function strategyLabel(id: StrategyId, customs: CustomStrategy[] = []): string {
  if (isBuiltin(id)) return STRATEGY_LABEL[id];
  return customs.find((c) => c.id === id)?.name ?? "Custom strategy";
}

export function strategyBlurb(id: StrategyId, customs: CustomStrategy[] = []): string {
  if (isBuiltin(id)) return STRATEGY_BLURB[id];
  const c = customs.find((x) => x.id === id);
  if (!c) return "Saved custom strategy.";
  return describeCustom(c);
}

export function describeCustom(c: CustomStrategy): string {
  return describePlan(c);
}

function place68(min: number): number {
  return Math.max(6, Math.ceil(min / 6) * 6);
}

function place59(min: number): number {
  return Math.max(5, Math.ceil(min / 5) * 5);
}

export function seedFromCustom(
  c: CustomStrategy,
  table: TableRules,
  puckOn = false,
  point?: Box,
): OpenBets {
  return seedFromPlan(c, table, puckOn, point);
}

export function seedBets(
  id: StrategyId,
  table: TableRules,
  custom?: CustomStrategy | null,
  puckOn = false,
  point?: Box,
): OpenBets {
  if (custom) return seedFromCustom(custom, table, puckOn, point);
  const min = table.min;
  const b = emptyBets();
  if (id === "track") return b;
  if (id === "pass-odds") {
    b.pass = min;
    return b;
  }
  if (id === "dont-pass") {
    b.dont = min;
    return b;
  }
  if (id === "place-68") {
    if (puckOn) {
      const p = place68(min);
      b.place = { 6: p, 8: p };
    }
    return b;
  }
  if (id === "iron-cross") {
    if (puckOn) {
      const p68 = place68(min);
      const p5 = place59(min);
      b.place = { 5: p5, 6: p68, 8: p68 };
      b.field = min;
    }
    return b;
  }
  if (id === "three-point-molly") {
    b.pass = min;
    return b;
  }
  if (id === "three-point-dolly") {
    b.dont = min;
    return b;
  }
  return b;
}

function dcPointCount(bets: OpenBets, min: number): number {
  const unit = Math.max(1, min);
  let n = 0;
  for (const box of BOXES) {
    const flat = bets.dcOn?.[box] ?? 0;
    if (flat > 0) n += Math.max(1, Math.round(flat / unit));
  }
  return n;
}

function comePointCount(bets: OpenBets, min: number): number {
  const unit = Math.max(1, min);
  let n = 0;
  for (const box of BOXES) {
    const flat = bets.comeOn[box] ?? 0;
    if (flat > 0) n += Math.max(1, Math.round(flat / unit));
  }
  return n;
}

/** After the roll pays, put Molly back to pass + two come points with full odds. */
function applyMolly(bets: OpenBets, table: TableRules, call: RollCall): OpenBets {
  const next: OpenBets = {
    ...bets,
    place: { ...bets.place },
    buy: { ...(bets.buy ?? {}) },
    lay: { ...(bets.lay ?? {}) },
    come: bets.come ?? 0,
    comeOn: { ...(bets.comeOn ?? {}) },
    comeOddsOn: { ...(bets.comeOddsOn ?? {}) },
    dc: bets.dc ?? 0,
    dcOn: { ...(bets.dcOn ?? {}) },
    dcOddsOn: { ...(bets.dcOddsOn ?? {}) },
    hard: { ...(bets.hard ?? {}) },
  };
  const min = table.min;
  if (!next.pass) next.pass = min;

  if (!call.puck.on) {
    next.come = 0;
    next.passOdds = 0;
    next.comeOddsOn = {};
    if (call.sevenOut) next.comeOn = {};
    return next;
  }

  if (next.pass && !next.passOdds) {
    next.passOdds = next.pass * oddsMultiple(call.puck.point, table);
  }
  for (const box of BOXES) {
    const flat = next.comeOn[box] ?? 0;
    if (!flat) {
      delete next.comeOddsOn[box];
      continue;
    }
    next.comeOddsOn[box] = flat * oddsMultiple(box, table);
  }
  if (comePointCount(next, min) >= 2) next.come = 0;
  else if (!next.come) next.come = min;
  return next;
}

/** After the roll pays, put Dolly back to Don't Pass + two Don't Come points with full lay odds. */
function applyDolly(bets: OpenBets, table: TableRules, call: RollCall): OpenBets {
  const next: OpenBets = {
    ...bets,
    place: { ...bets.place },
    buy: { ...(bets.buy ?? {}) },
    lay: { ...(bets.lay ?? {}) },
    come: bets.come ?? 0,
    comeOn: { ...(bets.comeOn ?? {}) },
    comeOddsOn: { ...(bets.comeOddsOn ?? {}) },
    dc: bets.dc ?? 0,
    dcOn: { ...(bets.dcOn ?? {}) },
    dcOddsOn: { ...(bets.dcOddsOn ?? {}) },
    hard: { ...(bets.hard ?? {}) },
  };
  const min = table.min;
  if (!next.dont) next.dont = min;

  if (!call.puck.on) {
    // Come-out 12 is a Don't Come push. Other puck-off rolls take a leftover DC down.
    if (!(call.craps && (next.dc ?? 0) > 0)) next.dc = 0;
    next.dontOdds = 0;
    next.dcOddsOn = {};
    if (call.sevenOut) next.dcOn = {};
    return next;
  }

  if (next.dont && !next.dontOdds) {
    next.dontOdds = maxOddsAmount(next.dont, call.puck.point, table, true);
  }
  next.dcOn = { ...(next.dcOn ?? {}) };
  next.dcOddsOn = { ...(next.dcOddsOn ?? {}) };
  for (const box of BOXES) {
    const flat = next.dcOn[box] ?? 0;
    if (!flat) {
      delete next.dcOddsOn[box];
      continue;
    }
    next.dcOddsOn[box] = maxOddsAmount(flat, box, table, true);
  }
  if (dcPointCount(next, min) >= 2) next.dc = 0;
  else if (!next.dc) next.dc = min;
  return next;
}

export function applyBuiltinStrategy(
  id: StrategyId,
  bets: OpenBets,
  table: TableRules,
  call: RollCall,
): OpenBets {
  if (id === "three-point-molly") return applyMolly(bets, table, call);
  if (id === "three-point-dolly") return applyDolly(bets, table, call);
  return bets;
}

/**
 * Place, buy, lay, and field follow the puck.
 * They are on the layout only while a point is on, unless the come-out
 * plan itself lists them. Pass and Don't Pass are left as they are.
 * Odds come down with the puck; come flats are not touched.
 */
export function alignBetsToPuck(
  id: StrategyId,
  bets: OpenBets,
  table: TableRules,
  puckOn: boolean,
  custom?: CustomStrategy | null,
  point?: Box,
): OpenBets {
  const seed = seedBets(id, table, custom ?? null, puckOn, point);
  const next: OpenBets = {
    pass: bets.pass,
    passOdds: bets.passOdds,
    dont: bets.dont,
    dontOdds: bets.dontOdds,
    place: { ...bets.place },
    buy: { ...(bets.buy ?? {}) },
    lay: { ...(bets.lay ?? {}) },
    field: bets.field,
    come: bets.come ?? 0,
    comeOn: { ...(bets.comeOn ?? {}) },
    comeOddsOn: { ...(bets.comeOddsOn ?? {}) },
    dc: bets.dc ?? 0,
    dcOn: { ...(bets.dcOn ?? {}) },
    dcOddsOn: { ...(bets.dcOddsOn ?? {}) },
    hard: { ...(bets.hard ?? {}) },
  };
  if (bets.passOddsHeldOff) next.passOddsHeldOff = true;
  if (bets.dontOddsHeldOff) next.dontOddsHeldOff = true;
  if (!puckOn) {
    next.place = { ...seed.place };
    next.buy = { ...(seed.buy ?? {}) };
    next.lay = { ...(seed.lay ?? {}) };
    next.field = seed.field;
    next.hard = { ...(seed.hard ?? {}) };
    next.passOdds = 0;
    next.dontOdds = 0;
    delete next.passOddsHeldOff;
    delete next.dontOddsHeldOff;
    next.come = seed.come ?? 0;
    next.comeOddsOn = {};
    next.dc = seed.dc ?? 0;
    next.dcOddsOn = {};
    return next;
  }
  for (const box of BOXES) {
    if (!(next.place[box] ?? 0) && seed.place[box]) next.place[box] = seed.place[box];
    if (!(next.buy[box] ?? 0) && seed.buy?.[box]) next.buy[box] = seed.buy[box];
    if (!(next.lay[box] ?? 0) && seed.lay?.[box]) next.lay[box] = seed.lay[box];
  }
  for (const n of [4, 6, 8, 10] as const) {
    if (!(next.hard?.[n] ?? 0) && seed.hard?.[n]) {
      next.hard = next.hard ?? {};
      next.hard[n] = seed.hard[n];
    }
  }
  if (!next.field && seed.field) next.field = seed.field;
  if (!next.come && seed.come) next.come = seed.come;
  if (!next.dc && seed.dc) next.dc = seed.dc;
  return next;
}

/**
 * Strategy step after settle.
 * Built-in place and field bets go up when this roll establishes the point,
 * and come down whenever the puck is off. A come-out 7 does not see them.
 */
export function betsAfterRoll(
  id: StrategyId,
  bets: OpenBets,
  table: TableRules,
  puckBefore: Puck,
  call: RollCall,
  roll: Roll,
  hits: HitMap,
  custom: CustomStrategy | null,
  cash?: number,
  /** Layout before this roll settled. Used to decide which bet-mode hits count. */
  beforeSettle?: OpenBets,
): { bets: OpenBets; hits: HitMap } {
  let next = bets;
  let nextHits = hits;
  if (custom) {
    const stepped = afterRoll(custom, table, next, puckBefore, call, roll, hits, cash, beforeSettle);
    next = stepped.bets;
    nextHits = stepped.hits;
  } else {
    next = applyBuiltinStrategy(id, next, table, call);
    if (call.sevenOut) next = reseedAfterSevenOut(id, table, next, null);
  }
  if (!call.puck.on) {
    next = alignBetsToPuck(id, next, table, false, custom);
  } else if (!puckBefore.on && !custom) {
    next = alignBetsToPuck(id, next, table, true, null);
  }
  return { bets: next, hits: nextHits };
}

export function reseedAfterSevenOut(
  id: StrategyId,
  table: TableRules,
  bets: OpenBets,
  custom?: CustomStrategy | null,
): OpenBets {
  const seed = seedBets(id, table, custom, false);
  bets.place = seed.place;
  bets.buy = seed.buy;
  bets.lay = seed.lay;
  bets.field = seed.field;
  bets.pass = seed.pass;
  bets.dont = seed.dont;
  bets.passOdds = 0;
  bets.dontOdds = 0;
  bets.come = seed.come ?? 0;
  bets.comeOn = { ...(seed.comeOn ?? {}) };
  bets.comeOddsOn = { ...(seed.comeOddsOn ?? {}) };
  bets.dc = seed.dc ?? 0;
  bets.dcOn = { ...(seed.dcOn ?? {}) };
  bets.dcOddsOn = { ...(seed.dcOddsOn ?? {}) };
  bets.hard = { ...(seed.hard ?? {}) };
  return bets;
}

export function lookupCustom(
  id: StrategyId,
  customs: CustomStrategy[],
): CustomStrategy | null {
  if (isBuiltin(id)) return null;
  return customs.find((c) => c.id === id) ?? null;
}

/** Replay a strategy on an existing roll list. Same dice, same table, new P/L. */
export function simulateOnRolls(
  id: StrategyId,
  table: TableRules,
  rolls: Roll[],
  custom?: CustomStrategy | null,
): { pnl: number } {
  let puck = { on: false } as { on: false } | { on: true; point: 4 | 5 | 6 | 8 | 9 | 10 };
  let bets = seedBets(id, table, custom, false);
  let pnl = -upFrontVigCharge(emptyBets(), bets, table);
  let shooter = 1;
  let hits: Partial<Record<4 | 5 | 6 | 8 | 9 | 10, number>> = {};
  for (const r of rolls) {
    const full = { ...r, shooter };
    const before = puck;
    const beforeSettle = bets;
    const { bets: nb, delta, call } = settle(bets, puck, full, table, !custom);
    bets = nb;
    pnl += delta;
    puck = call.puck;
    const stepped = betsAfterRoll(id, bets, table, before, call, full, hits, custom ?? null, undefined, beforeSettle);
    pnl -= upFrontVigCharge(bets, stepped.bets, table);
    bets = stepped.bets;
    hits = stepped.hits;
    if (call.sevenOut) {
      shooter += 1;
      hits = {};
    }
  }
  return { pnl };
}

export function customIsValid(c: CustomStrategy | Omit<CustomStrategy, "id" | "createdAt">): string | null {
  const m = migrateCustom(c as CustomStrategy);
  if (!m.name.trim()) return "Name this strategy.";
  const bets = m.comeout.length + m.point.length;
  const legacy = m.pass || m.dont || m.field || (m.place && m.place.length > 0);
  if (!bets && !legacy && m.rules.length === 0) {
    return "Add a starting bet or an if/when rule, or use Track only.";
  }
  return null;
}
