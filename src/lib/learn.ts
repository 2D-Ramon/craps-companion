import { passOddsPays, placePays } from "./payouts";
import type { Box, Die } from "./types";

export const LEARN_SECTIONS = [
  { id: "basics", label: "Basics" },
  { id: "bets", label: "Bets & Payouts" },
  { id: "walkthrough", label: "Walkthrough" },
] as const;

export type LearnSectionId = (typeof LEARN_SECTIONS)[number]["id"];

export const LEARN_VIDEO = {
  id: "amr6AV_Ab9U",
  embedSrc: "https://www.youtube-nocookie.com/embed/amr6AV_Ab9U",
  watchUrl: "https://youtu.be/amr6AV_Ab9U?si=gdVEIxeTlGxBf53m",
  title: "How to Play Craps",
} as const;

export type LearnBet = {
  id: string;
  name: string;
  pays: string;
  edge: string;
  note: string;
};

/** Standard casino craps math. House-edge figures are the usual published rates. */
export const LEARN_BETS: LearnBet[] = [
  {
    id: "pass",
    name: "Pass Line",
    pays: "1:1",
    edge: "1.41%",
    note: "The main right-side bet. Wins on a come-out 7 or 11, loses on 2, 3, or 12. After a point is set, it wins if the point repeats before a 7.",
  },
  {
    id: "dont",
    name: "Don't Pass",
    pays: "1:1",
    edge: "1.36%",
    note: "The dark-side line bet. Wins on a come-out 2 or 3, loses on 7 or 11. A come-out 12 is a push (bar 12). After a point, it wins if a 7 shows before the point.",
  },
  {
    id: "odds",
    name: "Free Odds / Lay Odds",
    pays: "True odds",
    edge: "0%",
    note: "Taken behind Pass (or laid behind Don't Pass) after the point is set. Take odds pay 2:1 on 4 & 10, 3:2 on 5 & 9, and 6:5 on 6 & 8. Lay odds pay 1:2 on 4 & 10, 2:3 on 5 & 9, and 5:6 on 6 & 8. No house edge.",
  },
  {
    id: "place",
    name: "Place Bets",
    pays: "7:6 · 7:5 · 9:5",
    edge: "1.52% · 4.00% · 6.67%",
    note: "Bet that a box number hits before a 7. Place 6 & 8 pay 7:6 (1.52% edge). Place 5 & 9 pay 7:5 (4.00%). Place 4 & 10 pay 9:5 (6.67%). Usually off on the come-out unless you call them working.",
  },
  {
    id: "buy",
    name: "Buy Bets",
    pays: "True odds − 5% vig",
    edge: "Vig on the wager",
    note: "A Place bet paid at true odds. Buy 4 & 10 pay true 2:1, minus a 5% commission. Some tables take the vig only when the bet wins; others take it up front when you buy the number.",
  },
  {
    id: "lay",
    name: "Lay Bets",
    pays: "True lay odds − 5% vig",
    edge: "Vig on the win",
    note: "Bet that 7 shows before a box number. True lay odds are 1:2 on 4 & 10, 2:3 on 5 & 9, and 5:6 on 6 & 8, minus 5% vig on the amount you win.",
  },
  {
    id: "come",
    name: "Come / Don't Come",
    pays: "Same as the line",
    edge: "Same as Pass / Don't Pass",
    note: "A mini Pass or Don't Pass placed after the point is on. The next roll is that bet's own come-out: 7 or 11 / craps, or the number becomes its Come point.",
  },
  {
    id: "field",
    name: "Field",
    pays: "1:1; 2 & 12 extra",
    edge: "Varies by table",
    note: "One-roll bet that wins on 2, 3, 4, 9, 10, 11, or 12 and loses on 5, 6, 7, or 8. Most tables pay double on 2 and triple on 12; some pay double on both.",
  },
  {
    id: "hard",
    name: "Hard Ways",
    pays: "7:1 · 9:1",
    edge: "About 9–11%",
    note: "Hard 4 (2-2) and Hard 10 (5-5) pay 7:1. Hard 6 (3-3) and Hard 8 (4-4) pay 9:1. The bet loses on a 7 or on the easy (unequal) way of that total.",
  },
];

export type WalkRoll = {
  a: Die;
  b: Die;
  total: number;
  label: string;
  puckAfter?: "OFF" | `ON ${Box}`;
};

export type WalkBet = {
  name: string;
  amount: number;
};

export type WalkStep = {
  n: number;
  title: string;
  puck: "OFF" | `ON ${Box}`;
  rolls: WalkRoll[];
  bets: WalkBet[];
  result: number;
  resultLabel: string;
  why: string;
};

const PLACE_8_STAKE = 12;
const PLACE_8_WIN = placePays(8, PLACE_8_STAKE);
const PASS_STAKE = 10;
const ODDS_STAKE = 20;
const ODDS_WIN_ON_6 = passOddsPays(6, ODDS_STAKE);
const POINT_MADE_TOTAL = PASS_STAKE + ODDS_WIN_ON_6;

export const WALKTHROUGH_STEPS: WalkStep[] = [
  {
    n: 1,
    title: "Come-out setup",
    puck: "OFF",
    rolls: [],
    bets: [{ name: "Pass Line", amount: PASS_STAKE }],
    result: 0,
    resultLabel: "$0 — ready to roll",
    why: "The puck is OFF, so this is a come-out roll. A $10 Pass Line is working and waiting for the shooter.",
  },
  {
    n: 2,
    title: "Point is 6",
    puck: "ON 6",
    rolls: [{ a: 4, b: 2, total: 6, label: "Come-out" }],
    bets: [
      { name: "Pass Line", amount: PASS_STAKE },
      { name: "Free Odds", amount: ODDS_STAKE },
      { name: "Place 8", amount: PLACE_8_STAKE },
    ],
    result: 0,
    resultLabel: "$0 — point established",
    why: "A 6 is not a come-out winner or loser, so the puck flips ON 6. You add $20 Free Odds behind the Pass Line and a $12 Place 8.",
  },
  {
    n: 3,
    title: "Place 8 hits",
    puck: "ON 6",
    rolls: [{ a: 5, b: 3, total: 8, label: "Point phase" }],
    bets: [
      { name: "Pass Line", amount: PASS_STAKE },
      { name: "Free Odds", amount: ODDS_STAKE },
      { name: "Place 8", amount: PLACE_8_STAKE },
    ],
    result: PLACE_8_WIN,
    resultLabel: `+$${PLACE_8_WIN} Place 8`,
    why: `Place 8 pays 7:6, so $12 wins $${PLACE_8_WIN}. Pass and Odds stay up because the point is still 6.`,
  },
  {
    n: 4,
    title: "Point made",
    puck: "OFF",
    rolls: [{ a: 4, b: 2, total: 6, label: "Point phase" }],
    bets: [
      { name: "Pass Line", amount: PASS_STAKE },
      { name: "Free Odds", amount: ODDS_STAKE },
      { name: "Place 8 (off next come-out)", amount: PLACE_8_STAKE },
    ],
    result: POINT_MADE_TOTAL,
    resultLabel: `+$${POINT_MADE_TOTAL} Pass + Odds`,
    why: `The 6 repeats before a 7. Pass wins +$${PASS_STAKE} and $20 Odds on the 6 pay 6:5 (+$${ODDS_WIN_ON_6}), $${POINT_MADE_TOTAL} total. The puck flips OFF. Place 8 stays on the layout but is off for the next come-out.`,
  },
  {
    n: 5,
    title: "Yo — 11 on the come-out",
    puck: "OFF",
    rolls: [{ a: 6, b: 5, total: 11, label: "Come-out" }],
    bets: [
      { name: "Pass Line", amount: PASS_STAKE },
      { name: "Place 8 (off on come-out)", amount: PLACE_8_STAKE },
    ],
    result: PASS_STAKE,
    resultLabel: `+$${PASS_STAKE} Pass Line`,
    why: "A new come-out with the puck OFF. The $12 Place 8 is still on the layout from the last point, but it is OFF, so this 11 does not pay it. Eleven is a natural: Pass Line wins +$10 and the puck stays OFF.",
  },
  {
    n: 6,
    title: "Seven-out",
    puck: "OFF",
    rolls: [
      { a: 3, b: 1, total: 4, label: "Come-out — point 4", puckAfter: "ON 4" },
      { a: 4, b: 3, total: 7, label: "Point phase — 7-out", puckAfter: "OFF" },
    ],
    bets: [
      { name: "Pass Line", amount: PASS_STAKE },
      { name: "Place 8 (off on come-out)", amount: PLACE_8_STAKE },
    ],
    result: -PASS_STAKE,
    resultLabel: `-$${PASS_STAKE} Pass Line`,
    why: "The come-out 4 sets the point, so the puck flips ON 4. Place 8 stays OFF on that come-out. The next roll is 7: Pass Line loses, any working point bets lose, the puck flips OFF, and the dice pass.",
  },
];

export const WALKTHROUGH_STEP_COUNT = WALKTHROUGH_STEPS.length;

export function walkthroughStepLabel(n: number, total = WALKTHROUGH_STEP_COUNT): string {
  return `Step ${n} of ${total}`;
}

export function isLearnSectionId(value: string): value is LearnSectionId {
  return LEARN_SECTIONS.some((s) => s.id === value);
}

export type LearnLineBullet = {
  prefix?: string;
  strong: string;
  rest: string;
};

export type LearnShooterPhase = {
  kicker: string;
  puck: "Puck OFF" | "Puck ON";
  pass: LearnLineBullet[];
  dont: LearnLineBullet[];
};

/** Basics copy for "How a shooter's turn works" — Pass Line and Don't Pass. */
export const LEARN_SHOOTER_TURN = {
  lead: "Craps is two phases. The puck tells you which one you are in.",
  comeOut: {
    kicker: "Come-out roll",
    puck: "Puck OFF",
    pass: [
      { strong: "7 or 11", rest: " wins the Pass Line. The shooter keeps the dice." },
      {
        strong: "2, 3, or 12",
        rest: " is craps. Pass Line loses. The shooter still rolls again.",
      },
      {
        strong: "4, 5, 6, 8, 9, or 10",
        rest: " sets the Point. The puck flips ON that number.",
      },
    ],
    dont: [
      { strong: "2 or 3", rest: " wins Don't Pass." },
      { strong: "7 or 11", rest: " loses Don't Pass." },
      { strong: "12", rest: " is a push (bar 12)." },
      { strong: "4, 5, 6, 8, 9, or 10", rest: " sets the Point." },
    ],
  },
  point: {
    kicker: "Point phase",
    puck: "Puck ON",
    pass: [
      {
        strong: "Point",
        rest: " before a 7 and Pass Line wins. The puck flips OFF and a new come-out begins.",
        prefix: "Roll the ",
      },
      {
        strong: "7-out",
        rest: " ends the shooter's turn. Pass Line loses, the puck flips OFF, and the dice pass to the next shooter.",
        prefix: "A ",
      },
    ],
    dont: [
      {
        strong: "7",
        rest: " rolls before the Point (7-out).",
        prefix: "Don't Pass wins if a ",
      },
      {
        strong: "Point",
        rest: " repeats before a 7.",
        prefix: "Don't Pass loses if the ",
      },
    ],
  },
} as const;
