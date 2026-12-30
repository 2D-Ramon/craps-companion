import type { Box, HardWay, OpenBets, Puck, Roll, TableRules, Total } from "./types";
import { applyRoll, isBox, type RollCall } from "./puck";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const HARDWAYS: HardWay[] = [4, 6, 8, 10];

/** Chips sitting on the layout. Pocket bank is total stack minus this. */
export function workingAmount(bets: OpenBets | null | undefined): number {
  if (!bets) return 0;
  let n =
    (bets.pass || 0) +
    (bets.passOdds || 0) +
    (bets.dont || 0) +
    (bets.dontOdds || 0) +
    (bets.come || 0) +
    (bets.dc || 0) +
    (bets.field || 0);
  for (const box of BOXES) {
    n += bets.place?.[box] || 0;
    n += bets.buy?.[box] || 0;
    n += bets.lay?.[box] || 0;
    n += bets.comeOn?.[box] || 0;
    n += bets.comeOddsOn?.[box] || 0;
    n += bets.dcOn?.[box] || 0;
    n += bets.dcOddsOn?.[box] || 0;
  }
  for (const h of HARDWAYS) n += bets.hard?.[h] || 0;
  return n;
}

export function emptyBets(): OpenBets {
  return {
    pass: 0,
    passOdds: 0,
    dont: 0,
    dontOdds: 0,
    place: {},
    buy: {},
    lay: {},
    field: 0,
    come: 0,
    comeOn: {},
    comeOddsOn: {},
    dc: 0,
    dcOn: {},
    dcOddsOn: {},
    hard: {},
  };
}

export function oddsMultiple(point: Box, table: TableRules): number {
  if (table.odds === "1x") return 1;
  if (table.odds === "10x") return 10;
  if (table.odds === "100x") return 100;
  if (point === 4 || point === 10) return 3;
  if (point === 5 || point === 9) return 4;
  return 5;
}

/**
 * Table max odds on this flat, in dollars.
 * Take odds use the table multiple (3-4-5x by point, or 1x / 10x / 100x).
 * Don't Pass lay odds use twice that multiple so the win matches take odds:
 * 6x the line on a 3-4-5x table, 2x on 1x, 20x on 10x, 200x on 100x.
 */
export function maxOddsAmount(
  flat: number,
  point: Box,
  table: TableRules,
  laying = false,
): number {
  if (flat <= 0) return 0;
  const take = oddsMultiple(point, table);
  if (!laying) return flat * take;
  if (table.odds === "3-4-5x") return flat * 6;
  return flat * take * 2;
}

export function passOddsPays(point: Box, amount: number): number {
  if (point === 4 || point === 10) return Math.floor(amount * 2);
  if (point === 5 || point === 9) return Math.floor((amount * 3) / 2);
  return Math.floor((amount * 6) / 5);
}

export function dontOddsPays(point: Box, amount: number): number {
  if (point === 4 || point === 10) return Math.floor(amount / 2);
  if (point === 5 || point === 9) return Math.floor((amount * 2) / 3);
  return Math.floor((amount * 5) / 6);
}

/** 5% commission, round up to a whole dollar (casinos do not take quarters). */
export function vigAmount(base: number): number {
  if (base <= 0) return 0;
  return Math.max(1, Math.ceil(base * 0.05 - 1e-9));
}

/** Buy vig is 5% of the wager. */
export function buyVig(amt: number): number {
  return vigAmount(amt);
}

/** Lay true-odds win (before vig). */
export function layWinAmount(box: Box, amt: number): number {
  const gross =
    box === 4 || box === 10 ? amt / 2 : box === 5 || box === 9 ? (amt * 2) / 3 : (amt * 5) / 6;
  return Math.max(0, Math.floor(gross));
}

/** Lay vig is 5% of the amount you would win, not the wager. */
export function layVig(box: Box, amt: number): number {
  return vigAmount(layWinAmount(box, amt));
}

function buyGross(box: Box, amt: number): number {
  if (box === 4 || box === 10) return amt * 2;
  if (box === 5 || box === 9) return (amt * 3) / 2;
  return (amt * 6) / 5;
}

/** Buy: true odds. If vig was not paid up front, subtract 5% of the wager. */
export function buyPays(box: Box, amt: number, vigUpFront = false): number {
  const win = Math.max(0, Math.floor(buyGross(box, amt)));
  if (vigUpFront) return win;
  return Math.max(0, win - buyVig(amt));
}

/** Lay: true odds. If vig was not paid up front, subtract 5% of the win. */
export function layPays(box: Box, amt: number, vigUpFront = false): number {
  const win = layWinAmount(box, amt);
  if (vigUpFront) return win;
  return Math.max(0, win - layVig(box, amt));
}

/** Buy vig timing. Older saves only have `vigUpFront`. */
export function buyVigIsUpFront(table: TableRules): boolean {
  return Boolean(table.buyVigUpFront ?? table.vigUpFront);
}

/** Lay vig timing. Older saves only have `vigUpFront`. */
export function layVigIsUpFront(table: TableRules): boolean {
  return Boolean(table.layVigUpFront ?? table.vigUpFront);
}

/**
 * Write independent Buy/Lay vig flags and keep the legacy `vigUpFront` boolean
 * populated. Mixed tables store `vigUpFront: false` so old readers stay on-win
 * unless a new flag is present.
 */
export function tableRulesWithVigs(
  base: Omit<TableRules, "vigUpFront" | "buyVigUpFront" | "layVigUpFront">,
  buyVigUpFront: boolean,
  layVigUpFront: boolean,
): TableRules {
  return {
    ...base,
    buyVigUpFront,
    layVigUpFront,
    vigUpFront: buyVigUpFront && layVigUpFront,
  };
}

/**
 * 5% vig charged when a buy or lay stake goes up and that vig is paid up front.
 * Taking a bet down does not refund vig the house already collected.
 */
export function upFrontVigCharge(
  before: OpenBets | null | undefined,
  after: OpenBets | null | undefined,
  table: TableRules,
): number {
  let charge = 0;
  if (buyVigIsUpFront(table)) {
    for (const box of BOXES) {
      const prev = before?.buy?.[box] || 0;
      const next = after?.buy?.[box] || 0;
      if (next > prev) charge += Math.max(0, buyVig(next) - buyVig(prev));
    }
  }
  if (layVigIsUpFront(table)) {
    for (const box of BOXES) {
      const prev = before?.lay?.[box] || 0;
      const next = after?.lay?.[box] || 0;
      if (next > prev) charge += Math.max(0, layVig(box, next) - layVig(box, prev));
    }
  }
  return charge;
}

/** Pocket cost to raise one buy or lay, including up-front vig when that table takes it. */
export function upFrontPutCost(
  kind: "buy" | "lay",
  box: Box,
  from: number,
  to: number,
  table: TableRules,
): number {
  const extra = Math.max(0, to - from);
  if (kind === "buy" && buyVigIsUpFront(table)) {
    return extra + Math.max(0, buyVig(to) - buyVig(from));
  }
  if (kind === "lay" && layVigIsUpFront(table)) {
    return extra + Math.max(0, layVig(box, to) - layVig(box, from));
  }
  return extra;
}

/** Hard 4 and 10 pay 7:1. Hard 6 and 8 pay 9:1. The bet stays up. */
export function hardPays(n: HardWay, amount: number): number {
  if (amount <= 0) return 0;
  return amount * (n === 4 || n === 10 ? 7 : 9);
}

/**
 * What a hardway does on this roll.
 * A total with no dice pair cannot tell hard from easy, so the bet stays up.
 * A 7 loses every hardway. Any other total leaves that hardway alone.
 */
export function hardRollResult(roll: Roll, n: HardWay): "win" | "lose" | "stay" {
  if (roll.total === 7) return "lose";
  if (roll.total !== n) return "stay";
  if (roll.a == null || roll.b == null) return "stay";
  return roll.a === roll.b ? "win" : "lose";
}

export function placePays(box: Box, amount: number): number {
  if (box === 4 || box === 10) return Math.floor((amount * 9) / 5);
  if (box === 5 || box === 9) return Math.floor((amount * 7) / 5);
  return Math.floor((amount * 7) / 6);
}

/**
 * Live-table Field pays checkbox.
 * Unchecked keeps the standard 2x on 2 and 3x on 12.
 * Checked pays 2x on both 2 and 12.
 */
export function liveTableFieldPays(bothDouble: boolean): {
  fieldTwo: 2;
  fieldTwelve: 2 | 3;
} {
  return bothDouble ? { fieldTwo: 2, fieldTwelve: 2 } : { fieldTwo: 2, fieldTwelve: 3 };
}

/** Profit on a winning field bet. Standard: 1x on 3/4/9/10/11, 2x on 2, 3x on 12. */
export function fieldPays(total: Total, amount: number, table: TableRules): number {
  if (total === 2) return amount * table.fieldTwo;
  if (total === 12) return amount * table.fieldTwelve;
  if (total === 3 || total === 4 || total === 9 || total === 10 || total === 11) return amount;
  return 0;
}

/** What settle already did to one spot. Display only — money math does not read this. */
export type SettleEffect = "paid" | "lost" | "moved" | "odds";

export type SettleMark = {
  spot: string;
  effect: SettleEffect;
  /** Stake that was on the spot. */
  amount: number;
  /** Profit settle added for a paid bet. Not the stake. */
  win?: number;
  /** Come flat traveled here. Set when effect is "moved". */
  to?: string;
};

function note(
  marks: SettleMark[],
  spot: string,
  effect: SettleEffect,
  amount: number,
  to?: string,
  win?: number,
) {
  if (!amount) return;
  const mark: SettleMark = { spot, effect, amount };
  if (to) mark.to = to;
  if (win != null) mark.win = win;
  marks.push(mark);
}

/** Come bets: flats always work. Odds win or lose only while the puck is on. */
function resolveCome(
  next: OpenBets,
  come: number,
  rollTotal: Total,
  oddsWorking: boolean,
  marks: SettleMark[],
): number {
  let delta = 0;
  if (rollTotal === 7) {
    for (const n of BOXES) {
      const flat = next.comeOn[n] ?? 0;
      const odds = next.comeOddsOn[n] ?? 0;
      if (flat) {
        delta -= flat;
        note(marks, `comeOn:${n}`, "lost", flat);
      }
      if (oddsWorking && odds) {
        delta -= odds;
        note(marks, `comeOdds:${n}`, "lost", odds);
      }
    }
    next.comeOn = {};
    next.comeOddsOn = {};
  } else if (isBox(rollTotal)) {
    const flat = next.comeOn[rollTotal] ?? 0;
    const odds = next.comeOddsOn[rollTotal] ?? 0;
    if (flat) {
      delta += flat;
      note(marks, `comeOn:${rollTotal}`, "paid", flat, undefined, flat);
      if (oddsWorking && odds) {
        const pay = passOddsPays(rollTotal, odds);
        delta += pay;
        note(marks, `comeOdds:${rollTotal}`, "paid", odds, undefined, pay);
      }
      delete next.comeOn[rollTotal];
      delete next.comeOddsOn[rollTotal];
    }
  }

  if (come) {
    if (rollTotal === 7 || rollTotal === 11) {
      delta += come;
      note(marks, "come", "paid", come, undefined, come);
    } else if (rollTotal === 2 || rollTotal === 3 || rollTotal === 12) {
      delta -= come;
      note(marks, "come", "lost", come);
    } else if (isBox(rollTotal)) {
      next.comeOn[rollTotal] = (next.comeOn[rollTotal] ?? 0) + come;
      note(marks, "come", "moved", come, `comeOn:${rollTotal}`);
    }
  }
  next.come = 0;
  return delta;
}

/**
 * Don't Come: flats always work. Lay odds win or lose only while the puck is on.
 * Come-out 2 or 3 wins, 7 or 11 loses, 12 pushes. A box number is that bet's point.
 * After it travels, 7 wins and the number loses.
 */
function resolveDc(
  next: OpenBets,
  dc: number,
  rollTotal: Total,
  oddsWorking: boolean,
  marks: SettleMark[],
): number {
  let delta = 0;
  const dcOn = { ...(next.dcOn ?? {}) };
  const dcOddsOn = { ...(next.dcOddsOn ?? {}) };
  if (rollTotal === 7) {
    for (const n of BOXES) {
      const flat = dcOn[n] ?? 0;
      const odds = dcOddsOn[n] ?? 0;
      if (flat) {
        delta += flat;
        note(marks, `dcOn:${n}`, "paid", flat, undefined, flat);
      }
      if (oddsWorking && odds) {
        const pay = dontOddsPays(n, odds);
        delta += pay;
        note(marks, `dcOdds:${n}`, "paid", odds, undefined, pay);
      }
    }
    next.dcOn = {};
    next.dcOddsOn = {};
  } else if (isBox(rollTotal)) {
    const flat = dcOn[rollTotal] ?? 0;
    const odds = dcOddsOn[rollTotal] ?? 0;
    if (flat) {
      delta -= flat;
      note(marks, `dcOn:${rollTotal}`, "lost", flat);
      if (oddsWorking && odds) {
        delta -= odds;
        note(marks, `dcOdds:${rollTotal}`, "lost", odds);
      }
      delete dcOn[rollTotal];
      delete dcOddsOn[rollTotal];
      next.dcOn = dcOn;
      next.dcOddsOn = dcOddsOn;
    }
  }

  if (dc) {
    if (rollTotal === 7 || rollTotal === 11) {
      delta -= dc;
      note(marks, "dc", "lost", dc);
      next.dc = 0;
    } else if (rollTotal === 2 || rollTotal === 3) {
      delta += dc;
      note(marks, "dc", "paid", dc, undefined, dc);
      next.dc = 0;
    } else if (rollTotal === 12) {
      next.dc = dc;
    } else if (isBox(rollTotal)) {
      next.dcOn = { ...(next.dcOn ?? {}) };
      next.dcOn[rollTotal] = (next.dcOn[rollTotal] ?? 0) + dc;
      note(marks, "dc", "moved", dc, `dcOn:${rollTotal}`);
      next.dc = 0;
    } else {
      next.dc = 0;
    }
  } else {
    next.dc = 0;
  }
  return delta;
}

/** Hardways on the layout. Off hardways are not on the layout, so they are skipped. */
function resolveHard(next: OpenBets, roll: Roll, marks: SettleMark[]): number {
  let delta = 0;
  const hard = { ...(next.hard ?? {}) };
  for (const n of HARDWAYS) {
    const amt = hard[n] ?? 0;
    if (!amt) continue;
    const result = hardRollResult(roll, n);
    if (result === "stay") continue;
    if (result === "win") {
      const pay = hardPays(n, amt);
      delta += pay;
      note(marks, `hard:${n}`, "paid", amt, undefined, pay);
      continue;
    }
    delta -= amt;
    note(marks, `hard:${n}`, "lost", amt);
    delete hard[n];
  }
  next.hard = hard;
  return delta;
}

export function settle(
  bets: OpenBets,
  puck: Puck,
  roll: Roll,
  table: TableRules,
  /** Built-in strategies take max odds here. Custom plans place their own amount after settle. */
  autoLineOdds = true,
): { bets: OpenBets; delta: number; call: RollCall; marks: SettleMark[] } {
  const call = applyRoll(puck, roll.total);
  let delta = 0;
  const marks: SettleMark[] = [];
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
  const come = bets.come ?? 0;
  const dc = bets.dc ?? 0;
  const buyFront = buyVigIsUpFront(table);
  const layFront = layVigIsUpFront(table);

  delta += resolveHard(next, roll, marks);

  if (bets.field) {
    const win = fieldPays(roll.total, bets.field, table);
    if (win) {
      delta += win;
      note(marks, "field", "paid", bets.field, undefined, win);
    } else if (roll.total === 5 || roll.total === 6 || roll.total === 7 || roll.total === 8) {
      delta -= bets.field;
      note(marks, "field", "lost", bets.field);
    }
  }

  if (!puck.on) {
    if (call.natural) {
      delta += bets.pass;
      delta -= bets.dont;
      note(marks, "pass", "paid", bets.pass, undefined, bets.pass);
      note(marks, "dont", "lost", bets.dont);
      if (roll.total === 7) {
        for (const k of Object.keys(next.buy)) {
          const box = Number(k) as Box;
          const amt = next.buy[box] ?? 0;
          delta -= amt;
          note(marks, `buy:${box}`, "lost", amt);
        }
        for (const k of Object.keys(next.lay)) {
          const box = Number(k) as Box;
          const amt = next.lay[box] ?? 0;
          const pay = layPays(box, amt, layFront);
          if (amt) delta += pay;
          note(marks, `lay:${box}`, "paid", amt, undefined, pay);
        }
        next.buy = {};
        next.lay = {};
      }
    } else if (call.craps) {
      if (roll.total === 12) {
        delta -= bets.pass;
        note(marks, "pass", "lost", bets.pass);
      } else {
        delta -= bets.pass;
        delta += bets.dont;
        note(marks, "pass", "lost", bets.pass);
        note(marks, "dont", "paid", bets.dont, undefined, bets.dont);
      }
    } else if (call.puck.on && autoLineOdds) {
      const point = call.puck.point;
      const mult = oddsMultiple(point, table);
      if (bets.pass && !bets.passOdds) {
        next.passOdds = bets.pass * mult;
        note(marks, "passOdds", "odds", next.passOdds);
      }
      if (bets.dont && !bets.dontOdds) {
        next.dontOdds = maxOddsAmount(bets.dont, point, table, true);
        note(marks, "dontOdds", "odds", next.dontOdds);
      }
    }
    delta += resolveCome(next, come, roll.total, false, marks);
    delta += resolveDc(next, dc, roll.total, false, marks);
    return { bets: next, delta, call, marks };
  }

  const point = puck.point;
  delta += resolveCome(next, come, roll.total, true, marks);
  delta += resolveDc(next, dc, roll.total, true, marks);
  if (call.pointMade) {
    const passWin = bets.pass;
    const oddsWin = passOddsPays(point, bets.passOdds);
    delta += passWin;
    delta += oddsWin;
    delta -= bets.dont;
    delta -= bets.dontOdds;
    note(marks, "pass", "paid", bets.pass, undefined, passWin);
    note(marks, "passOdds", "paid", bets.passOdds, undefined, oddsWin);
    note(marks, "dont", "lost", bets.dont);
    note(marks, "dontOdds", "lost", bets.dontOdds);
    next.passOdds = 0;
    next.dontOdds = 0;
    delete next.passOddsHeldOff;
    delete next.dontOddsHeldOff;
    const hit = next.place[point];
    if (hit) {
      const pay = placePays(point, hit);
      delta += pay;
      note(marks, `place:${point}`, "paid", hit, undefined, pay);
    }
    const buyHit = next.buy[point];
    if (buyHit) {
      const pay = buyPays(point, buyHit, buyFront);
      delta += pay;
      note(marks, `buy:${point}`, "paid", buyHit, undefined, pay);
    }
    const layHit = next.lay[point];
    if (layHit) {
      delta -= layHit;
      note(marks, `lay:${point}`, "lost", layHit);
      delete next.lay[point];
    }
  } else if (call.sevenOut) {
    const dontWin = bets.dont;
    const dontOddsWin = dontOddsPays(point, bets.dontOdds);
    delta -= bets.pass;
    delta -= bets.passOdds;
    delta += dontWin;
    delta += dontOddsWin;
    note(marks, "pass", "lost", bets.pass);
    note(marks, "passOdds", "lost", bets.passOdds);
    note(marks, "dont", "paid", bets.dont, undefined, dontWin);
    note(marks, "dontOdds", "paid", bets.dontOdds, undefined, dontOddsWin);
    next.passOdds = 0;
    next.dontOdds = 0;
    delete next.passOddsHeldOff;
    delete next.dontOddsHeldOff;
    for (const k of Object.keys(next.place)) {
      const box = Number(k) as Box;
      const amt = next.place[box] ?? 0;
      delta -= amt;
      note(marks, `place:${box}`, "lost", amt);
    }
    next.place = {};
    for (const k of Object.keys(next.buy)) {
      const box = Number(k) as Box;
      const amt = next.buy[box] ?? 0;
      delta -= amt;
      note(marks, `buy:${box}`, "lost", amt);
    }
    next.buy = {};
    for (const k of Object.keys(next.lay)) {
      const box = Number(k) as Box;
      const amt = next.lay[box] ?? 0;
      const pay = layPays(box, amt, layFront);
      if (amt) delta += pay;
      note(marks, `lay:${box}`, "paid", amt, undefined, pay);
    }
    next.lay = {};
  } else {
    const box = roll.total;
    if (box === 4 || box === 5 || box === 6 || box === 8 || box === 9 || box === 10) {
      const amt = next.place[box];
      if (amt) {
        const pay = placePays(box, amt);
        delta += pay;
        note(marks, `place:${box}`, "paid", amt, undefined, pay);
      }
      const buyAmt = next.buy[box];
      if (buyAmt) {
        const pay = buyPays(box, buyAmt, buyFront);
        delta += pay;
        note(marks, `buy:${box}`, "paid", buyAmt, undefined, pay);
      }
      const layAmt = next.lay[box];
      if (layAmt) {
        delta -= layAmt;
        note(marks, `lay:${box}`, "lost", layAmt);
        delete next.lay[box];
      }
    }
  }

  return { bets: next, delta, call, marks };
}
