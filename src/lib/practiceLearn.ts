import { LEARN_BETS } from "./learn";
import {
  buyPays,
  buyVig,
  dontOddsPays,
  fieldPays,
  hardPays,
  layPays,
  layVig,
  passOddsPays,
  placePays,
} from "./payouts";
import {
  CHIP_VALUES,
  PRACTICE_TABLE,
  buyMinBet,
  houseWorking,
  maxOdds,
  placeIncrement,
  spotAmount,
  spotLabel,
} from "./practice";
import type { Box, HardWay, PracticeSpot, PracticeState, Puck } from "./types";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const HARD: HardWay[] = [4, 6, 8, 10];
const BUY_BOXES: Box[] = [4, 5, 9, 10];
const LINE_SPOTS: PracticeSpot[] = ["pass", "come", "dont", "dc", "field"];

const LEARN_BY_ID = Object.fromEntries(LEARN_BETS.map((b) => [b.id, b]));

/** Every tappable bet zone on PracticeFelt. Buy 6/8, Big 6, and Big 8 are not on the felt. */
export const FELT_LEARN_SPOTS: PracticeSpot[] = [
  "pass",
  "passOdds",
  "dont",
  "dontOdds",
  "come",
  "dc",
  ...BOXES.flatMap((n) => [
    `place${n}` as PracticeSpot,
    `lay${n}` as PracticeSpot,
    `layOdds${n}` as PracticeSpot,
    `comeOn${n}` as PracticeSpot,
    `comeOdds${n}` as PracticeSpot,
    `dcOn${n}` as PracticeSpot,
    `dcOdds${n}` as PracticeSpot,
  ]),
  ...BUY_BOXES.map((n) => `buy${n}` as PracticeSpot),
  "field",
  ...HARD.map((n) => `hard${n}` as PracticeSpot),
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
];

export type LearnInspectKind = "spot" | "chip" | "puck" | "control" | "hops";

export type LearnInspect =
  | { kind: "spot"; spot: PracticeSpot }
  | { kind: "chip"; chip: number }
  | { kind: "puck" }
  | { kind: "control"; id: LearnControlId }
  | { kind: "hops" };

export type LearnControlId =
  | "place"
  | "remove"
  | "across"
  | "inside"
  | "outside"
  | "onoff"
  | "repeat"
  | "down"
  | "stats"
  | "bank";

export type LearnFact = { label: string; value: string };

export type LearnCard = {
  title: string;
  kicker: string;
  facts: LearnFact[];
  wins: string;
  loses: string;
  pushes: string;
  note: string;
};

export type LearnPlacePreview = {
  amount: number;
  vig: number;
  cost: number;
  legal: boolean;
  reason: string | null;
  button: string;
};

export type LearnChipInfo = {
  denom: number;
  name: string;
  color: string;
  blurb: string;
};

const CHIP_META: Record<number, { name: string; color: string; use: string }> = {
  1: {
    name: "White",
    color: "White",
    use: "the $1 chip — used to make exact odds, vig, and hop units",
  },
  5: {
    name: "Red",
    color: "Red",
    use: "standard table minimum unit on a $5 table",
  },
  10: {
    name: "Blue",
    color: "Blue",
    use: "two $5 units — common press size and $10 table minimum",
  },
  25: {
    name: "Green",
    color: "Green",
    use: "a $25 chip for bigger place, buy, and line bets",
  },
  100: {
    name: "Black",
    color: "Black",
    use: "a $100 chip for larger wagers once the point is working",
  },
  500: {
    name: "Purple",
    color: "Purple",
    use: "a $500 chip — the largest denomination in this rack",
  },
};

export const LEARN_CONTROLS: Record<LearnControlId, string> = {
  place: "PLACE adds the selected chip to the next felt tap.",
  remove: "REMOVE takes the selected chip amount off the next tapped bet.",
  across: "Across places the selected chip on 4, 5, 6, 8, 9, and 10.",
  inside: "Inside places the selected chip on 5, 6, 8, and 9.",
  outside: "Outside places the selected chip on 4, 5, 9, and 10.",
  onoff: "on/off cycles: tap bets on or off, then all on, then all off, then back to placing.",
  repeat: "Repeat puts the previous roll’s bets back on the layout.",
  down: "Down once, then tap a bet to take it down; Down again takes every bet down.",
  stats: "Stats opens the last-roll strip and glance percents.",
  bank: "Bank opens buy-in and table-minimum settings.",
};

function boxFrom(spot: string, prefix: string): Box {
  return Number(spot.slice(prefix.length)) as Box;
}

function hardFrom(spot: string): HardWay {
  return Number(spot.slice(4)) as HardWay;
}

function money(n: number): string {
  return `$${Math.round(n)}`;
}

function pct(n: number): string {
  return `${n.toFixed(2)}%`;
}

function fieldEdge(): string {
  // 2 pays 2:1, 12 pays 3:1, other field numbers 1:1. 16 ways win, 20 lose.
  const ev =
    (1 * 2 + 2 * 1 + 3 * 1 + 4 * 1 + 3 * 1 + 2 * 1 + 1 * 3 - 20) / 36;
  return pct((-ev) * 100);
}

function oneRollEdge(winPays: number, ways: number): string {
  const ev = (ways * winPays + (36 - ways) * -1) / 36;
  return pct((-ev) * 100);
}

function hornEdge(): string {
  // $4 horn: $1 each on 2, 3, 11, 12.
  const ev = (1 * 27 + 1 * 27 + 2 * 12 + 2 * 12 + 30 * -4) / 36;
  return pct(((-ev) / 4) * 100);
}

function ceEdge(): string {
  const ev = (4 * 6 + 2 * 14 + 30 * -2) / 36;
  return pct(((-ev) / 2) * 100);
}

function threeWayEdge(): string {
  const ev = (1 * 28 + 1 * 28 + 2 * 13 + 32 * -3) / 36;
  return pct(((-ev) / 3) * 100);
}

function worldEdge(): string {
  // $5 world: $1 horn numbers + $1 any 7.
  const ev =
    (1 * (30 - 4) + 1 * (30 - 4) + 2 * (15 - 4) + 2 * (15 - 4) + 6 * (4 - 4) + 24 * -5) /
    36;
  return pct(((-ev) / 5) * 100);
}

function hornHighEdge(high: 2 | 3 | 11 | 12): string {
  const highPays = high === 2 || high === 12 ? 30 : 15;
  let ev = 0;
  for (const [total, ways] of [
    [2, 1],
    [3, 2],
    [11, 2],
    [12, 1],
  ] as const) {
    if (total === high) ev += ways * (2 * highPays - 3);
    else {
      const pay = total === 2 || total === 12 ? 30 : 15;
      ev += ways * (pay - 4);
    }
  }
  ev += 30 * -5;
  return pct(((-ev / 36) / 5) * 100);
}

function placeEdge(box: Box): string {
  if (box === 6 || box === 8) return LEARN_BY_ID.place.edge.split(" · ")[0] ?? "1.52%";
  if (box === 5 || box === 9) return "4.00%";
  return "6.67%";
}

function placePaysLabel(box: Box): string {
  if (box === 4 || box === 10) return "9:5";
  if (box === 5 || box === 9) return "7:5";
  return "7:6";
}

function takeOddsLabel(box: Box): string {
  if (box === 4 || box === 10) return "2:1";
  if (box === 5 || box === 9) return "3:2";
  return "6:5";
}

function layOddsLabel(box: Box): string {
  if (box === 4 || box === 10) return "1:2";
  if (box === 5 || box === 9) return "2:3";
  return "5:6";
}

function workingLabel(spot: PracticeSpot, puckOn: boolean): string {
  if (!houseWorking(spot, puckOn) && !puckOn) {
    return "Off on the come-out unless you call it working";
  }
  if (houseWorking(spot, puckOn)) return "Working now";
  return puckOn ? "Working while the puck is on" : "Off on the come-out unless called working";
}

function samplePlaceWin(box: Box, amount: number): string {
  return `${money(amount)} wins ${money(placePays(box, amount))}`;
}

export function chipLearnInfo(chip: number): LearnChipInfo {
  const denom = CHIP_VALUES.includes(chip as (typeof CHIP_VALUES)[number])
    ? chip
    : 5;
  const meta = CHIP_META[denom] ?? CHIP_META[5];
  return {
    denom,
    name: meta.name,
    color: meta.color,
    blurb: `$${denom} ${meta.color} chip — ${meta.use}.`,
  };
}

export function puckLearnSentence(puck: Puck): string {
  if (!puck.on) return "Puck OFF = Come-out roll.";
  return `Puck ON ${puck.point} = Point is ${puck.point}.`;
}

export function learnTapPlacesBet(learnOn: boolean): boolean {
  return !learnOn;
}

export function learnTapInspects(learnOn: boolean): boolean {
  return learnOn;
}

/** Learn inspects felt taps only in normal PLACE mode. REMOVE and on/off act immediately. */
export function learnFeltTapInspects(
  learnOn: boolean,
  take: boolean,
  offMode: boolean,
): boolean {
  return learnOn && !take && !offMode;
}

export const HOPS_ONOFF_NOTE = "Hop bets are one-roll and stay working.";

/**
 * HOPS opens the hop window in REMOVE/Down so chips can come off cleanly.
 * In PLACE with Learn on, the tap inspects first.
 * on/off never opens the window: hops are one-roll and stay working.
 */
export function learnHopsTapOpensModal(
  learnOn: boolean,
  take: boolean,
  offMode: boolean,
): boolean {
  if (offMode) return false;
  if (!learnOn) return true;
  return take;
}

export function hopsOnOffTapNote(offMode: boolean): string | null {
  return offMode ? HOPS_ONOFF_NOTE : null;
}

export function learnHopsCard(): LearnCard {
  return {
    title: "Hop Bets",
    kicker: "One-roll hops",
    facts: [
      { label: "Easy hops", value: "15:1 · 11.11% house edge" },
      { label: "Hard hops", value: "30:1 · 13.89% house edge" },
      { label: "Min / increment", value: "$1 · next selected chip" },
      { label: "Works", value: "One-roll bet on the next throw" },
    ],
    wins: "The next roll matches that exact dice pair, either order (3-4 wins on 3-4 or 4-3).",
    loses: "Any other pair. The hop comes down after the roll.",
    pushes: "None. One-roll bet.",
    note: "Easy hops are two-way pairs such as 1-3 or 3-4. Hard hops are 2-2, 3-3, 4-4, and 5-5. Open the Hop Bets window to place or take down each pair.",
  };
}

/** PLACE/REMOVE HUD toggle closes the info box so the felt stays clear. */
export function learnInspectAfterHudModeToggle(): null {
  return null;
}

/** Keep an open bet card when a chip is tapped so Place $X can live-update. */
export function learnInspectAfterChipTap(
  current: LearnInspect | null,
  chip: number,
): LearnInspect {
  if (current?.kind === "spot" || current?.kind === "hops") return current;
  return { kind: "chip", chip };
}

function minBetLabel(spot: PracticeSpot, tableMin: number): string {
  const min = Math.max(1, Math.round(tableMin));
  if (spot.startsWith("place")) {
    const box = boxFrom(spot, "place");
    const unit = placeIncrement(box, min);
    if (box === 6 || box === 8) return `${money(unit)} (${money(6)} units)`;
    return money(unit);
  }
  if (spot.startsWith("buy")) {
    return money(buyMinBet(boxFrom(spot, "buy"), min));
  }
  if (spot.startsWith("lay") && !spot.startsWith("layOdds")) {
    return money(min);
  }
  if (LINE_SPOTS.includes(spot) || spot === "field") return money(min);
  return money(1);
}

function nextPlaceAmount(
  spot: PracticeSpot,
  chip: number,
  tableMin: number,
  have: number,
): number {
  const min = Math.max(1, Math.round(tableMin));
  let amt = Math.max(1, Math.round(chip));
  if (spot.startsWith("place")) {
    const box = boxFrom(spot, "place");
    amt = placeIncrement(box, chip);
    if (!have) amt = Math.max(amt, placeIncrement(box, min));
    return amt;
  }
  if (spot.startsWith("buy") && !have) {
    return Math.max(amt, buyMinBet(boxFrom(spot, "buy"), min));
  }
  if (
    !have &&
    ((spot.startsWith("lay") && !spot.startsWith("layOdds")) || LINE_SPOTS.includes(spot))
  ) {
    return Math.max(amt, min);
  }
  return amt;
}

function incrementLabel(
  spot: PracticeSpot,
  chip: number,
  tableMin: number,
  have: number,
): string {
  const amt = nextPlaceAmount(spot, chip, tableMin, have);
  if (spot.startsWith("place")) {
    const box = boxFrom(spot, "place");
    if (box === 6 || box === 8) return `${money(amt)} (Place 6/8 in $6 units)`;
  }
  return money(amt);
}

export function learnSpotCard(
  spot: PracticeSpot,
  state: Pick<PracticeState, "puck" | "tableMin" | "chip" | "bets">,
): LearnCard {
  const min = state.tableMin || 5;
  const chip = state.chip || 5;
  const have = spotAmount(state.bets, spot);
  const puckOn = Boolean(state.puck.on);
  const title = displayName(spot);
  const facts: LearnFact[] = [
    {
      label: "Min / increment",
      value: `${minBetLabel(spot, min)} · next ${incrementLabel(spot, chip, min, have)}`,
    },
  ];

  if (spot === "pass") {
    facts.push(
      { label: "Pays", value: LEARN_BY_ID.pass.pays },
      { label: "House edge", value: LEARN_BY_ID.pass.edge },
      { label: "Works", value: "Always working. Come-out and point." },
    );
    return {
      title,
      kicker: "Line bet",
      facts,
      wins: "Come-out 7 or 11. After a point, the point before a 7.",
      loses: "Come-out 2, 3, or 12. After a point, a 7 before the point.",
      pushes: "None.",
      note: LEARN_BY_ID.pass.note,
    };
  }

  if (spot === "dont") {
    facts.push(
      { label: "Pays", value: LEARN_BY_ID.dont.pays },
      { label: "House edge", value: LEARN_BY_ID.dont.edge },
      { label: "Works", value: "Always working. Place only on the come-out." },
    );
    return {
      title,
      kicker: "Line bet",
      facts,
      wins: "Come-out 2 or 3. After a point, a 7 before the point.",
      loses: "Come-out 7 or 11. After a point, the point before a 7.",
      pushes: "Come-out 12 (bar 12).",
      note: LEARN_BY_ID.dont.note,
    };
  }

  if (spot === "passOdds") {
    const point = state.puck.on ? state.puck.point : null;
    const pays = point ? takeOddsLabel(point) : "True odds 2:1 / 3:2 / 6:5";
    const sample = point ? passOddsPays(point, 10) : null;
    facts.push(
      { label: "Pays", value: pays },
      { label: "House edge", value: LEARN_BY_ID.odds.edge },
      { label: "Works", value: workingLabel("passOdds", puckOn) },
    );
    if (sample != null && point) {
      facts.push({ label: "Example", value: `$10 odds on ${point} win ${money(sample)}` });
    }
    return {
      title: "Pass Odds",
      kicker: "Free odds",
      facts,
      wins: "Point repeats before a 7. Paid at true odds.",
      loses: "A 7 before the point, if the odds are working.",
      pushes: "If odds are off, a 7 returns the odds stake.",
      note: LEARN_BY_ID.odds.note,
    };
  }

  if (spot === "dontOdds") {
    const point = state.puck.on ? state.puck.point : null;
    const pays = point ? layOddsLabel(point) : "True lay odds 1:2 / 2:3 / 5:6";
    facts.push(
      { label: "Pays", value: pays },
      { label: "House edge", value: LEARN_BY_ID.odds.edge },
      { label: "Works", value: workingLabel("dontOdds", puckOn) },
    );
    if (point) {
      facts.push({
        label: "Example",
        value: `$12 lay odds on ${point} win ${money(dontOddsPays(point, 12))}`,
      });
    }
    return {
      title: "Don't Odds",
      kicker: "Lay odds",
      facts,
      wins: "A 7 before the point. Paid at true lay odds.",
      loses: "The point before a 7, if the odds are working.",
      pushes: "If odds are off, the point returns the odds stake.",
      note: LEARN_BY_ID.odds.note,
    };
  }

  if (spot === "come") {
    facts.push(
      { label: "Pays", value: "1:1" },
      { label: "House edge", value: LEARN_BY_ID.pass.edge },
      { label: "Works", value: "Always working. Place only after a point is on." },
    );
    return {
      title: "Come",
      kicker: "Come bet",
      facts,
      wins: "Next roll 7 or 11. After it moves to a number, that number before 7.",
      loses: "Next roll 2, 3, or 12. After it moves, a 7 before its number.",
      pushes: "None.",
      note: LEARN_BY_ID.come.note,
    };
  }

  if (spot === "dc") {
    facts.push(
      { label: "Pays", value: "1:1" },
      { label: "House edge", value: LEARN_BY_ID.dont.edge },
      { label: "Works", value: "Always working. Place only after a point is on." },
    );
    return {
      title: "Don't Come",
      kicker: "Don't come",
      facts,
      wins: "Next roll 2 or 3. After it moves, a 7 before its number.",
      loses: "Next roll 7 or 11. After it moves, the number before 7.",
      pushes: "Next roll 12 (bar 12).",
      note: LEARN_BY_ID.come.note,
    };
  }

  if (spot.startsWith("place")) {
    const box = boxFrom(spot, "place");
    const unit = placeIncrement(box, min);
    facts.push(
      { label: "Pays", value: `${placePaysLabel(box)} · ${samplePlaceWin(box, unit)}` },
      { label: "House edge", value: placeEdge(box) },
      { label: "Works", value: workingLabel(spot, puckOn) },
    );
    return {
      title: `Place ${box}`,
      kicker: "Place bet",
      facts,
      wins: `${box} before a 7, while the bet is working.`,
      loses: "A 7 while the bet is working.",
      pushes: "Any other total. Off come-out rolls neither win nor lose.",
      note: LEARN_BY_ID.place.note,
    };
  }

  if (spot.startsWith("buy")) {
    const box = boxFrom(spot, "buy");
    const stake = buyMinBet(box, min);
    facts.push(
      { label: "Pays", value: `${takeOddsLabel(box)} true odds` },
      { label: "Vig", value: `5% of the wager, up front (${money(buyVig(stake))} on ${money(stake)})` },
      { label: "House edge", value: "About 5% with vig up front" },
      { label: "Works", value: workingLabel(spot, puckOn) },
      { label: "Example", value: `${money(stake)} buy wins ${money(buyPays(box, stake, true))}` },
    );
    return {
      title: `Buy ${box}`,
      kicker: "Buy bet",
      facts,
      wins: `${box} before a 7, paid at true odds.`,
      loses: "A 7 while working. Vig is already paid.",
      pushes: "Any other total.",
      note: LEARN_BY_ID.buy.note,
    };
  }

  if (spot.startsWith("layOdds")) {
    const box = boxFrom(spot, "layOdds");
    facts.push(
      { label: "Pays", value: layOddsLabel(box) },
      { label: "House edge", value: "0%" },
      { label: "Works", value: "Only while that lay bet is working" },
    );
    return {
      title: `Lay Odds ${box}`,
      kicker: "Lay odds",
      facts,
      wins: `A 7 before ${box}. Paid at true lay odds.`,
      loses: `${box} before a 7, if working.`,
      pushes: "If the lay is off, odds stay off with it.",
      note: LEARN_BY_ID.odds.note,
    };
  }

  if (spot.startsWith("lay")) {
    const box = boxFrom(spot, "lay");
    const stake = Math.max(min, 6);
    facts.push(
      { label: "Pays", value: `${layOddsLabel(box)} true lay odds` },
      { label: "Vig", value: `5% of the win, up front (${money(layVig(box, stake))} on ${money(stake)})` },
      { label: "House edge", value: "Vig on the win" },
      { label: "Works", value: workingLabel(spot, puckOn) },
      { label: "Example", value: `${money(stake)} lay wins ${money(layPays(box, stake, true))}` },
    );
    return {
      title: `Lay ${box}`,
      kicker: "Lay bet",
      facts,
      wins: `A 7 before ${box}.`,
      loses: `${box} before a 7, while working.`,
      pushes: "Any other total.",
      note: LEARN_BY_ID.lay.note,
    };
  }

  if (spot.startsWith("comeOn")) {
    const box = boxFrom(spot, "comeOn");
    facts.push(
      { label: "Pays", value: "1:1" },
      { label: "House edge", value: LEARN_BY_ID.pass.edge },
      { label: "Works", value: "Always working once the come bet has moved here." },
    );
    return {
      title: `Come ${box}`,
      kicker: "Come point",
      facts,
      wins: `${box} before a 7.`,
      loses: `A 7 before ${box}.`,
      pushes: "Any other total.",
      note: "Come bets travel here from the COME box. Then you may take odds behind them.",
    };
  }

  if (spot.startsWith("comeOdds")) {
    const box = boxFrom(spot, "comeOdds");
    facts.push(
      { label: "Pays", value: takeOddsLabel(box) },
      { label: "House edge", value: "0%" },
      { label: "Works", value: workingLabel(spot, puckOn) },
      { label: "Example", value: `$10 come odds win ${money(passOddsPays(box, 10))}` },
    );
    return {
      title: `Come Odds ${box}`,
      kicker: "Come odds",
      facts,
      wins: `${box} before a 7, if working.`,
      loses: `A 7 before ${box}, if working.`,
      pushes: "Off come-out: a 7 returns the odds.",
      note: LEARN_BY_ID.odds.note,
    };
  }

  if (spot.startsWith("dcOn")) {
    const box = boxFrom(spot, "dcOn");
    facts.push(
      { label: "Pays", value: "1:1" },
      { label: "House edge", value: LEARN_BY_ID.dont.edge },
      { label: "Works", value: "Always working once the don't-come bet has moved here." },
    );
    return {
      title: `Don't Come ${box}`,
      kicker: "DC point",
      facts,
      wins: `A 7 before ${box}.`,
      loses: `${box} before a 7.`,
      pushes: "Any other total.",
      note: "Don't-come bets travel here from the Don't Come bar.",
    };
  }

  if (spot.startsWith("dcOdds")) {
    const box = boxFrom(spot, "dcOdds");
    facts.push(
      { label: "Pays", value: layOddsLabel(box) },
      { label: "House edge", value: "0%" },
      { label: "Works", value: workingLabel(spot, puckOn) },
      { label: "Example", value: `$12 DC odds win ${money(dontOddsPays(box, 12))}` },
    );
    return {
      title: `DC Odds ${box}`,
      kicker: "Don't come odds",
      facts,
      wins: `A 7 before ${box}, if working.`,
      loses: `${box} before a 7, if working.`,
      pushes: "Off come-out: the number returns the odds.",
      note: LEARN_BY_ID.odds.note,
    };
  }

  if (spot === "field") {
    facts.push(
      { label: "Pays", value: "1:1; 2 pays 2:1; 12 pays 3:1" },
      { label: "House edge", value: fieldEdge() },
      { label: "Works", value: workingLabel("field", puckOn) },
      {
        label: "Example",
        value: `$5 on 2 wins ${money(fieldPays(2, 5, PRACTICE_TABLE))}; $5 on 12 wins ${money(fieldPays(12, 5, PRACTICE_TABLE))}`,
      },
    );
    return {
      title: "Field",
      kicker: "One-roll",
      facts,
      wins: "2, 3, 4, 9, 10, 11, or 12.",
      loses: "5, 6, 7, or 8.",
      pushes: "None.",
      note: LEARN_BY_ID.field.note,
    };
  }

  if (spot.startsWith("hard")) {
    const n = hardFrom(spot);
    const pays = n === 4 || n === 10 ? "7:1" : "9:1";
    const edge = n === 4 || n === 10 ? "11.11%" : "9.09%";
    facts.push(
      { label: "Pays", value: `${pays} · ${money(5)} wins ${money(hardPays(n, 5))}` },
      { label: "House edge", value: edge },
      { label: "Works", value: workingLabel(spot, puckOn) },
    );
    return {
      title: `Hard ${n}`,
      kicker: "Hard way",
      facts,
      wins: `Hard ${n} (both dice the same) before a 7 or the easy ${n}.`,
      loses: `A 7, or ${n} the easy way.`,
      pushes: "Any other total. The bet stays up after a win.",
      note: LEARN_BY_ID.hard.note,
    };
  }

  if (spot === "any7") {
    facts.push(
      { label: "Pays", value: "4:1" },
      { label: "House edge", value: oneRollEdge(4, 6) },
      { label: "Works", value: workingLabel("any7", puckOn) },
    );
    return {
      title: "Any 7",
      kicker: "Proposition",
      facts,
      wins: "Next roll is 7.",
      loses: "Any other total.",
      pushes: "None. One-roll bet.",
      note: "True odds are 5:1. The table pays 4:1.",
    };
  }

  if (spot === "anyCraps") {
    facts.push(
      { label: "Pays", value: "7:1" },
      { label: "House edge", value: oneRollEdge(7, 4) },
      { label: "Works", value: workingLabel("anyCraps", puckOn) },
    );
    return {
      title: "Any Craps",
      kicker: "Proposition",
      facts,
      wins: "Next roll is 2, 3, or 12.",
      loses: "Any other total.",
      pushes: "None. One-roll bet.",
      note: "True odds are 8:1. The table pays 7:1.",
    };
  }

  if (spot === "yo" || spot === "three") {
    const n = spot === "yo" ? 11 : 3;
    facts.push(
      { label: "Pays", value: "15:1" },
      { label: "House edge", value: oneRollEdge(15, 2) },
      { label: "Works", value: workingLabel(spot, puckOn) },
    );
    return {
      title: spot === "yo" ? "Yo 11" : "Horn 3",
      kicker: "Proposition",
      facts,
      wins: `Next roll is ${n}.`,
      loses: "Any other total.",
      pushes: "None. One-roll bet.",
      note: `A two-way ${n} pays 15:1.`,
    };
  }

  if (spot === "two" || spot === "twelve") {
    const n = spot === "two" ? 2 : 12;
    facts.push(
      { label: "Pays", value: "30:1" },
      { label: "House edge", value: oneRollEdge(30, 1) },
      { label: "Works", value: workingLabel(spot, puckOn) },
    );
    return {
      title: n === 2 ? "Aces (2)" : "Boxcars (12)",
      kicker: "Proposition",
      facts,
      wins: `Next roll is ${n}.`,
      loses: "Any other total.",
      pushes: "None. One-roll bet.",
      note: `A one-way ${n} pays 30:1.`,
    };
  }

  if (spot === "horn") {
    facts.push(
      { label: "Pays", value: "Split on 2, 3, 11, 12 · 30:1 / 15:1" },
      { label: "House edge", value: hornEdge() },
      { label: "Works", value: workingLabel("horn", puckOn) },
      { label: "Increment", value: "$4 units (one chip on each horn number)" },
    );
    return {
      title: "Horn",
      kicker: "Proposition",
      facts,
      wins: "2 or 12 pays 30:1 on that unit; 3 or 11 pays 15:1. The other three units lose.",
      loses: "Any total other than 2, 3, 11, or 12.",
      pushes: "None.",
      note: "A horn is four hop bets in one.",
    };
  }

  if (spot === "ce") {
    facts.push(
      { label: "Pays", value: "Half any craps (7:1), half yo (15:1)" },
      { label: "House edge", value: ceEdge() },
      { label: "Works", value: workingLabel("ce", puckOn) },
      { label: "Increment", value: "$2 units" },
    );
    return {
      title: "C & E",
      kicker: "Proposition",
      facts,
      wins: "Craps (2, 3, 12) pays the C half; 11 pays the E half.",
      loses: "Any other total. The losing half is always lost.",
      pushes: "None.",
      note: "C & E is craps and eleven.",
    };
  }

  if (spot === "threeWay") {
    facts.push(
      { label: "Pays", value: "2 and 12 pay 30:1; 3 pays 15:1" },
      { label: "House edge", value: threeWayEdge() },
      { label: "Works", value: workingLabel("threeWay", puckOn) },
      { label: "Increment", value: "$3 units" },
    );
    return {
      title: "3-Way Craps",
      kicker: "Proposition",
      facts,
      wins: "2, 3, or 12. The winning unit pays; the other two lose.",
      loses: "Any other total.",
      pushes: "None.",
      note: "Three one-roll craps hops in one bet.",
    };
  }

  if (spot === "world") {
    facts.push(
      { label: "Pays", value: "Horn numbers plus Any 7" },
      { label: "House edge", value: worldEdge() },
      { label: "Works", value: workingLabel("world", puckOn) },
      { label: "Increment", value: "$5 units" },
    );
    return {
      title: "World",
      kicker: "Proposition",
      facts,
      wins: "2, 3, 11, 12, or 7. The winning unit pays; the other four lose.",
      loses: "4, 5, 6, 8, 9, or 10.",
      pushes: "A 7 pays 4:1 on one unit and loses the other four, net $0 on a $5 world.",
      note: "World is a horn plus any seven.",
    };
  }

  if (spot.startsWith("hornHigh")) {
    const high = Number(spot.replace("hornHigh", "")) as 2 | 3 | 11 | 12;
    facts.push(
      { label: "Pays", value: `Horn with extra on ${high}` },
      { label: "House edge", value: hornHighEdge(high) },
      { label: "Works", value: workingLabel(spot, puckOn) },
      { label: "Increment", value: "$5 units (2 on the high number)" },
    );
    return {
      title: `Horn High ${high}`,
      kicker: "Proposition",
      facts,
      wins: `${high} pays two units; other horn numbers pay one unit.`,
      loses: "Any total other than 2, 3, 11, or 12.",
      pushes: "None.",
      note: `Horn high ${high} puts two of five units on ${high}.`,
    };
  }

  facts.push(
    { label: "Pays", value: "See felt" },
    { label: "House edge", value: "—" },
    { label: "Works", value: workingLabel(spot, puckOn) },
  );
  return {
    title,
    kicker: "Bet",
    facts,
    wins: "See table rules.",
    loses: "See table rules.",
    pushes: "See table rules.",
    note: spotLabel(spot),
  };
}

function displayName(spot: PracticeSpot): string {
  const named: Partial<Record<PracticeSpot, string>> = {
    pass: "Pass Line",
    dont: "Don't Pass",
    come: "Come",
    dc: "Don't Come",
    passOdds: "Pass Odds",
    dontOdds: "Don't Odds",
    field: "Field",
    any7: "Any 7",
    anyCraps: "Any Craps",
    yo: "Yo 11",
    two: "Aces (2)",
    three: "Horn 3",
    twelve: "Boxcars (12)",
    horn: "Horn",
    ce: "C & E",
    threeWay: "3-Way Craps",
    world: "World",
    hornHigh2: "Horn High 2",
    hornHigh3: "Horn High 3",
    hornHigh11: "Horn High 11",
    hornHigh12: "Horn High 12",
  };
  if (named[spot]) return named[spot]!;
  if (spot.startsWith("comeOn")) return `Come ${spot.slice(6)}`;
  if (spot.startsWith("dcOn")) return `Don't Come ${spot.slice(4)}`;
  return spotLabel(spot);
}

export function previewLearnPlace(
  state: PracticeState,
  spot: PracticeSpot,
): LearnPlacePreview {
  const chip = Math.max(state.chip, 1);
  const have = spotAmount(state.bets, spot);
  const min = state.tableMin || 5;
  const fail = (reason: string, amount = 0, vig = 0): LearnPlacePreview => ({
    amount,
    vig,
    cost: amount + vig,
    legal: false,
    reason,
    button: amount ? `Place ${money(amount)}` : "Place",
  });

  if (state.paused) return fail("Paused — resume or end game.");
  if (spot.startsWith("layOdds") && !state.bets.lay[boxFrom(spot, "layOdds")]) {
    return fail("Lay odds only with a lay bet on that number.");
  }
  if (spot === "passOdds" && (!state.puck.on || !state.bets.pass)) {
    return fail("Pass odds only with a pass bet and a point on.");
  }
  if (spot === "dontOdds" && (!state.puck.on || !state.bets.dont)) {
    return fail("Don't odds only with a don't pass bet and a point on.");
  }
  if (spot.startsWith("comeOdds") && !state.bets.comeOn[boxFrom(spot, "comeOdds")]) {
    return fail("Come odds after the come bet moves here — tap C ODDS.");
  }
  if (spot.startsWith("dcOdds") && !state.bets.dcOn[boxFrom(spot, "dcOdds")]) {
    return fail("Don't come odds after the DC bet moves here — tap DC ODDS.");
  }
  if (spot === "dont" && state.puck.on) {
    return fail("Don't Pass only on the come-out. Puck is on.");
  }
  if (spot === "buy6" || spot === "buy8") {
    return fail("No buy on 6 or 8 — place them (7:6 is better).");
  }
  if ((spot === "come" || spot === "dc") && !state.puck.on) {
    return fail("Come / Don't Come after a point is on.");
  }
  if (spot.startsWith("comeOn") && !state.bets.comeOn[boxFrom(spot, "comeOn")]) {
    return fail("Come bets move here from the COME box. Then tap C ODDS.");
  }
  if (spot.startsWith("dcOn") && !state.bets.dcOn[boxFrom(spot, "dcOn")]) {
    return fail("Don't come bets move here from the Don't Come bar. Then tap DC ODDS.");
  }

  let amt = Math.max(1, Math.round(chip));
  if (spot.startsWith("place")) {
    const box = boxFrom(spot, "place");
    amt = placeIncrement(box, chip);
    if (!have) amt = Math.max(amt, placeIncrement(box, min));
  } else if (spot.startsWith("buy")) {
    const box = boxFrom(spot, "buy");
    if (!have) amt = Math.max(amt, buyMinBet(box, min));
  } else if (
    !have &&
    ((spot.startsWith("lay") && !spot.startsWith("layOdds")) || LINE_SPOTS.includes(spot))
  ) {
    amt = Math.max(amt, min);
  }

  if (spot === "passOdds" && state.puck.on) {
    const cap = maxOdds(state.puck.point, state.bets.pass, false);
    const room = cap - have;
    if (room <= 0) return fail("Max 3-4-5x pass odds.");
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("comeOdds")) {
    const box = boxFrom(spot, "comeOdds");
    const cap = maxOdds(box, state.bets.comeOn[box] || 0, false);
    const room = cap - have;
    if (room <= 0) return fail("Max 3-4-5x come odds on that number.");
    amt = Math.min(amt, room);
  }
  if (spot === "dontOdds" && state.puck.on) {
    const cap = maxOdds(state.puck.point, state.bets.dont, true);
    const room = cap - have;
    if (room <= 0) return fail("Max 3-4-5x don't odds.");
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("dcOdds")) {
    const box = boxFrom(spot, "dcOdds");
    const cap = maxOdds(box, state.bets.dcOn[box] || 0, true);
    const room = cap - have;
    if (room <= 0) return fail("Max 3-4-5x don't come odds on that number.");
    amt = Math.min(amt, room);
  }
  if (spot.startsWith("layOdds")) {
    const box = boxFrom(spot, "layOdds");
    const cap = maxOdds(box, state.bets.lay[box] || 0, true);
    const room = cap - have;
    if (room <= 0) return fail("Max 3-4-5x lay odds on that number.");
    amt = Math.min(amt, room);
  }

  let vig = 0;
  if (spot.startsWith("buy")) {
    vig = Math.max(0, buyVig(have + amt) - buyVig(have));
  } else if (spot.startsWith("lay") && !spot.startsWith("layOdds")) {
    vig = Math.max(0, layVig(boxFrom(spot, "lay"), have + amt) - layVig(boxFrom(spot, "lay"), have));
  }
  const cost = amt + vig;
  if (state.bank < cost) {
    return fail(
      vig ? `Need ${money(cost)} (includes ${money(vig)} vig).` : "Not enough bank.",
      amt,
      vig,
    );
  }
  return {
    amount: amt,
    vig,
    cost,
    legal: true,
    reason: vig ? `Includes ${money(vig)} vig.` : null,
    button: `Place ${money(amt)}`,
  };
}

export function learnCardForInspect(
  inspect: LearnInspect,
  state: PracticeState,
): LearnCard {
  if (inspect.kind === "chip") {
    const info = chipLearnInfo(inspect.chip);
    return {
      title: `$${info.denom} ${info.color} chip`,
      kicker: "Chip rack",
      facts: [
        { label: "Value", value: money(info.denom) },
        { label: "Color", value: info.color },
        { label: "Selected", value: state.chip === info.denom ? "Yes" : "Tap to select" },
      ],
      wins: info.blurb,
      loses: "Selecting a chip does not place a bet.",
      pushes: "Tap a felt zone to inspect it, then Place if you want the bet.",
      note: info.blurb,
    };
  }
  if (inspect.kind === "puck") {
    const sentence = puckLearnSentence(state.puck);
    return {
      title: state.puck.on ? `Puck ON ${state.puck.point}` : "Puck OFF",
      kicker: "Puck",
      facts: [
        { label: "State", value: state.puck.on ? `POINT ${state.puck.point}` : "COME OUT" },
      ],
      wins: sentence,
      loses: state.puck.on
        ? "A 7 before the point is a seven-out."
        : "Come-out 2, 3, or 12 is craps for Pass.",
      pushes: "Don't Pass come-out 12 is a push.",
      note: sentence,
    };
  }
  if (inspect.kind === "hops") {
    return learnHopsCard();
  }
  if (inspect.kind === "control") {
    const sentence = LEARN_CONTROLS[inspect.id];
    return {
      title: inspect.id === "onoff" ? "On / off" : inspect.id[0].toUpperCase() + inspect.id.slice(1),
      kicker: "Control",
      facts: [{ label: "Does", value: sentence }],
      wins: sentence,
      loses: "This control does not settle dice by itself.",
      pushes: "Roll, Undo, and Clear still work as usual.",
      note: sentence,
    };
  }
  return learnSpotCard(inspect.spot, state);
}

export function isFeltLearnSpot(spot: string): spot is PracticeSpot {
  return (FELT_LEARN_SPOTS as string[]).includes(spot);
}
