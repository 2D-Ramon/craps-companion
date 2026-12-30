import type { Box, CustomStrategy, HardWay, OpenBets, Puck, Roll, TableRules } from "./types";
import { settle, type SettleMark } from "./payouts";
import { migrateCustom } from "./strategyEngine";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const HARDWAYS: HardWay[] = [4, 6, 8, 10];

/** Spots the live engine can hold. */
export const LAYOUT_SPOTS: readonly string[] = [
  "pass",
  "passOdds",
  "dont",
  "dontOdds",
  "come",
  "dc",
  "field",
  ...BOXES.flatMap((n) => [
    `place:${n}`,
    `buy:${n}`,
    `lay:${n}`,
    `comeOn:${n}`,
    `comeOdds:${n}`,
    `dcOn:${n}`,
    `dcOdds:${n}`,
  ]),
  ...HARDWAYS.map((n) => `hard:${n}`),
];

export type ChipCue = "placed" | "pressed" | "down" | "paid" | "lost" | "moved";

export function spotAmount(bets: OpenBets, spot: string): number {
  switch (spot) {
    case "pass":
      return bets.pass || 0;
    case "passOdds":
      return bets.passOdds || 0;
    case "dont":
      return bets.dont || 0;
    case "dontOdds":
      return bets.dontOdds || 0;
    case "come":
      return bets.come || 0;
    case "dc":
      return bets.dc || 0;
    case "field":
      return bets.field || 0;
    default: {
      const [kind, raw] = spot.split(":");
      const n = Number(raw) as Box;
      if (kind === "place") return bets.place?.[n] || 0;
      if (kind === "buy") return bets.buy?.[n] || 0;
      if (kind === "lay") return bets.lay?.[n] || 0;
      if (kind === "comeOn") return bets.comeOn?.[n] || 0;
      if (kind === "comeOdds") return bets.comeOddsOn?.[n] || 0;
      if (kind === "dcOn") return bets.dcOn?.[n] || 0;
      if (kind === "dcOdds") return bets.dcOddsOn?.[n] || 0;
      if (kind === "hard") return bets.hard?.[n as HardWay] || 0;
      return 0;
    }
  }
}

export function snapshotBets(bets: OpenBets): OpenBets {
  return {
    pass: bets.pass || 0,
    passOdds: bets.passOdds || 0,
    ...(bets.passOddsHeldOff ? { passOddsHeldOff: true } : {}),
    dont: bets.dont || 0,
    dontOdds: bets.dontOdds || 0,
    ...(bets.dontOddsHeldOff ? { dontOddsHeldOff: true } : {}),
    place: { ...(bets.place || {}) },
    buy: { ...(bets.buy || {}) },
    lay: { ...(bets.lay || {}) },
    field: bets.field || 0,
    come: bets.come || 0,
    comeOn: { ...(bets.comeOn || {}) },
    comeOddsOn: { ...(bets.comeOddsOn || {}) },
    dc: bets.dc || 0,
    dcOn: { ...(bets.dcOn || {}) },
    dcOddsOn: { ...(bets.dcOddsOn || {}) },
    hard: { ...(bets.hard || {}) },
  };
}

export function spotLabel(spot: string): string {
  switch (spot) {
    case "pass":
      return "Pass";
    case "passOdds":
      return "Odds";
    case "dont":
      return "Don't";
    case "dontOdds":
      return "Lay odds";
    case "come":
      return "Come";
    case "dc":
      return "Don't Come";
    case "field":
      return "Field";
    default: {
      const [kind, raw] = spot.split(":");
      if (kind === "place") return `Place ${raw}`;
      if (kind === "buy") return `Buy ${raw}`;
      if (kind === "lay") return `Lay ${raw}`;
      if (kind === "comeOn") return `Come ${raw}`;
      if (kind === "comeOdds") return `Come odds ${raw}`;
      if (kind === "dcOn") return `Don't Come ${raw}`;
      if (kind === "dcOdds") return `Don't Come odds ${raw}`;
      if (kind === "hard") return `Hard ${raw}`;
      return spot;
    }
  }
}

/**
 * Classify how chips moved on one roll.
 * Settlement marks come from settle(); later amount changes are the strategy
 * (press, reseed, a new come bet). This does not decide winners itself.
 */
export function cuesForRoll(
  before: OpenBets,
  after: OpenBets,
  puckBefore: Puck,
  roll: Roll,
  table: TableRules,
): Partial<Record<string, ChipCue>> {
  return presentRoll(before, after, puckBefore, roll, table).cues;
}

/** Cues plus the settlement marks, including the win settle actually added. */
export function presentRoll(
  before: OpenBets,
  after: OpenBets,
  puckBefore: Puck,
  roll: Roll,
  table: TableRules,
): { cues: Partial<Record<string, ChipCue>>; marks: SettleMark[] } {
  const { bets: settled, marks } = settle(before, puckBefore, roll, table);
  return { cues: cuesFromMarks(before, settled, after, marks), marks };
}

function paidWin(marks: SettleMark[] | undefined, spot: string): number | undefined {
  if (!marks) return undefined;
  let sum = 0;
  let found = false;
  for (const mark of marks) {
    if (mark.spot !== spot || mark.effect !== "paid" || mark.win == null) continue;
    sum += mark.win;
    found = true;
  }
  return found ? sum : undefined;
}

export function cuesFromMarks(
  before: OpenBets,
  settled: OpenBets,
  after: OpenBets,
  marks: SettleMark[],
): Partial<Record<string, ChipCue>> {
  const paid = new Set(marks.filter((m) => m.effect === "paid").map((m) => m.spot));
  const lost = new Set(marks.filter((m) => m.effect === "lost").map((m) => m.spot));
  const movedTo = new Set(
    marks.filter((m) => m.effect === "moved" && m.to).map((m) => m.to as string),
  );
  const movedFrom = new Set(marks.filter((m) => m.effect === "moved").map((m) => m.spot));
  const cues: Partial<Record<string, ChipCue>> = {};

  for (const spot of LAYOUT_SPOTS) {
    const b = spotAmount(before, spot);
    const s = spotAmount(settled, spot);
    const a = spotAmount(after, spot);

    if (movedTo.has(spot) && a > 0 && !paid.has(spot)) {
      cues[spot] = a > s ? "pressed" : "moved";
      continue;
    }
    if (paid.has(spot)) {
      cues[spot] = a > b && b > 0 ? "pressed" : "paid";
      continue;
    }
    if (lost.has(spot)) {
      cues[spot] = "lost";
      continue;
    }
    if (a > b && b > 0) {
      cues[spot] = "pressed";
      continue;
    }
    if (a > 0 && (b === 0 || (s === 0 && b > 0))) {
      cues[spot] = "placed";
      continue;
    }
    if (b > a) {
      if (movedFrom.has(spot) && a === 0) continue;
      cues[spot] = "down";
    }
  }
  return cues;
}

const CUE_RANK: Record<ChipCue, number> = {
  pressed: 0,
  paid: 1,
  lost: 2,
  moved: 3,
  placed: 4,
  down: 5,
};

/** One line for the roll that just happened. A paid amount is the win settle added. */
export function cueLine(
  cues: Partial<Record<string, ChipCue>>,
  before: OpenBets,
  after: OpenBets,
  marks?: SettleMark[],
): string {
  return Object.entries(cues)
    .filter((entry): entry is [string, ChipCue] => Boolean(entry[1]))
    .sort((a, b) => CUE_RANK[a[1]] - CUE_RANK[b[1]] || a[0].localeCompare(b[0]))
    .map(([spot, cue]) => {
      const label = spotLabel(spot);
      const now = spotAmount(after, spot);
      const was = spotAmount(before, spot);
      const win = paidWin(marks, spot);
      if (cue === "pressed") {
        return win != null
          ? `${label} paid $${Math.round(win)}, pressed to $${Math.round(now)}`
          : `${label} pressed to $${Math.round(now)}`;
      }
      if (cue === "paid") return `${label} paid $${Math.round(win ?? was)}`;
      if (cue === "lost" && now > 0) return `${label} lost, up again $${Math.round(now)}`;
      if (cue === "lost") return `${label} lost`;
      if (cue === "moved") return `${label} $${Math.round(now)}`;
      if (cue === "placed") return `${label} $${Math.round(now)}`;
      if (cue === "down" && now > 0) return `${label} down to $${Math.round(now)}`;
      return `${label} down`;
    })
    .join(" · ");
}

export function leavingAmounts(
  before: OpenBets,
  after: OpenBets,
  cues: Partial<Record<string, ChipCue>>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [spot, cue] of Object.entries(cues)) {
    if (cue !== "lost" && cue !== "paid" && cue !== "down") continue;
    const now = spotAmount(after, spot);
    const was = spotAmount(before, spot);
    if (now === 0 && was > 0) out[spot] = was;
  }
  return out;
}

export function layoutSummary(bets: OpenBets, puck: Puck): string {
  const bits: string[] = [];
  if (bets.pass) bits.push(`Pass $${Math.round(bets.pass)}`);
  if (bets.passOdds) bits.push(`odds $${Math.round(bets.passOdds)}`);
  if (bets.dont) bits.push(`Don't $${Math.round(bets.dont)}`);
  if (bets.dontOdds) bits.push(`lay odds $${Math.round(bets.dontOdds)}`);
  if (bets.come) bits.push(`Come $${Math.round(bets.come)}`);
  if (bets.dc) bits.push(`Don't Come $${Math.round(bets.dc)}`);
  for (const n of BOXES) {
    if (bets.place?.[n]) bits.push(`Place ${n} $${Math.round(bets.place[n])}`);
    if (bets.buy?.[n]) bits.push(`Buy ${n} $${Math.round(bets.buy[n])}`);
    if (bets.lay?.[n]) bits.push(`Lay ${n} $${Math.round(bets.lay[n])}`);
    const comeFlat = bets.comeOn?.[n] ?? 0;
    if (comeFlat) bits.push(`Come ${n} $${Math.round(comeFlat)}`);
    const comeOdds = bets.comeOddsOn?.[n] ?? 0;
    if (comeOdds) bits.push(`odds ${n} $${Math.round(comeOdds)}`);
    const dcFlat = bets.dcOn?.[n] ?? 0;
    if (dcFlat) bits.push(`Don't Come ${n} $${Math.round(dcFlat)}`);
    const dcOdds = bets.dcOddsOn?.[n] ?? 0;
    if (dcOdds) bits.push(`lay odds ${n} $${Math.round(dcOdds)}`);
  }
  for (const n of HARDWAYS) {
    if (bets.hard?.[n]) bits.push(`Hard ${n} $${Math.round(bets.hard[n])}`);
  }
  if (bets.field) bits.push(`Field $${Math.round(bets.field)}`);
  const where = puck.on ? `Point ${puck.point}` : "Come-out";
  if (!bits.length) return `${where}. No chips on the layout.`;
  return `${where}. ${bits.join(" · ")}`;
}

/**
 * Come and hard ways are placed by the live engine now.
 * The note stays so older callers can ask; it no longer warns about those bets.
 */
export function layoutGapNote(custom: CustomStrategy | null): string | null {
  if (!custom) return null;
  migrateCustom(custom);
  return null;
}
