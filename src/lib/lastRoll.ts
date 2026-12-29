import type {
  CustomStrategy,
  OpenBets,
  Puck,
  PuckMark,
  Roll,
  Session,
  StrategyId,
  TableRules,
} from "./types";
import { emptyBets, settle, upFrontVigCharge, workingAmount, type SettleMark } from "./payouts";
import type { HitMap } from "./strategyEngine";
import {
  alignBetsToPuck,
  betsAfterRoll,
  lookupCustom,
  seedBets,
} from "./strategies";

/**
 * Net of one settle: wins paid minus stakes lost.
 *
 * This is what the felt cue line calls paid or lost. A paid mark adds its
 * win (the profit, not the stake). A lost mark subtracts the stake. A come
 * bet that only travels (`moved`) and odds put up when the point is set
 * (`odds`) move chips onto the layout and are not a win or a loss. Presses,
 * reseeds, and new bets run after settle and are not included.
 */
export function netFromMarks(marks: readonly SettleMark[]): number {
  let net = 0;
  for (const mark of marks) {
    if (mark.effect === "paid") net += mark.win ?? 0;
    else if (mark.effect === "lost") net -= mark.amount;
  }
  return net;
}

export type RollOrigin = {
  /** Puck at buy-in. Omitted means come-out, which is also how older saves replay. */
  startPuck?: Puck;
  /** Manual puck corrections. A mark replaces the puck before that roll index. */
  puckMarks?: readonly PuckMark[];
};

export type TableReplay = {
  puck: Puck;
  bets: OpenBets;
  pnl: number;
  shooterPnl: number;
  shooter: number;
  rolls: Roll[];
  /** Settle delta of the latest roll, or null when nothing has been rolled. */
  lastNet: number | null;
  hits: HitMap;
  lastShooter?: number;
  lastShooterPnl?: number;
};

function puckBefore(
  index: number,
  derived: Puck,
  marks: readonly PuckMark[] | undefined,
): Puck {
  if (!marks) return derived;
  let chosen: Puck | undefined;
  for (const mark of marks) {
    if (mark.atRoll === index) chosen = mark.puck;
  }
  return chosen ?? derived;
}

/**
 * Replay the rolls the way the live table settles them.
 *
 * Bets start from the seed for the puck in force before the first roll.
 * Come-out keeps line bets only. Point-on puts the strategy's place, buy,
 * lay, and field bets up. The puck starts at `startPuck`, then each manual
 * correction, then whatever the roll itself did. Undo and edit-last-roll
 * use this, so a session that opened on a point stays on that point.
 */
export function replayTable(input: {
  strategyId: StrategyId;
  table: TableRules;
  rolls: readonly Roll[];
  customs?: CustomStrategy[];
  startPuck?: Puck;
  puckMarks?: readonly PuckMark[];
  /** Buy-in, when known, caps custom odds by the remaining pocket. */
  buyIn?: number;
}): TableReplay {
  const { strategyId, table, rolls, customs = [], startPuck, puckMarks, buyIn } = input;
  const custom = lookupCustom(strategyId, customs);
  let puck: Puck = puckBefore(0, startPuck ?? { on: false }, puckMarks);
  let bets = seedBets(strategyId, table, custom, puck.on, puck.on ? puck.point : undefined);
  let pnl = -upFrontVigCharge(emptyBets(), bets, table);
  let shooterPnl = pnl;
  let shooter = 1;
  let hits: HitMap = {};
  let lastShooter: number | undefined;
  let lastShooterPnl: number | undefined;
  let lastNet: number | null = null;
  const stamped: Roll[] = [];
  for (let i = 0; i < rolls.length; i++) {
    const r = rolls[i];
    const marked = puckBefore(i, puck, puckMarks);
    if (marked.on !== puck.on) {
      const aligned = alignBetsToPuck(
        strategyId,
        bets,
        table,
        marked.on,
        custom,
        marked.on ? marked.point : undefined,
      );
      const vig = upFrontVigCharge(bets, aligned, table);
      pnl -= vig;
      shooterPnl -= vig;
      bets = aligned;
    }
    puck = marked;
    const full: Roll = { ...r, shooter };
    const before = puck;
    const beforeSettle = bets;
    const settled = settle(bets, puck, full, table, !custom);
    lastNet = settled.delta;
    bets = settled.bets;
    pnl += settled.delta;
    shooterPnl += settled.delta;
    const cash =
      custom && buyIn != null ? Math.max(0, buyIn + pnl - workingAmount(bets)) : undefined;
    const stepped = betsAfterRoll(
      strategyId,
      bets,
      table,
      before,
      settled.call,
      full,
      hits,
      custom,
      cash,
      beforeSettle,
    );
    bets = stepped.bets;
    hits = stepped.hits;
    const placedVig = upFrontVigCharge(settled.bets, bets, table);
    pnl -= placedVig;
    shooterPnl -= placedVig;
    puck = settled.call.puck;
    if (settled.call.sevenOut) {
      lastShooter = shooter;
      lastShooterPnl = shooterPnl;
      shooter += 1;
      shooterPnl = 0;
      hits = {};
    }
    stamped.push(full);
  }
  const endPuck = puckBefore(rolls.length, puck, puckMarks);
  if (endPuck.on !== puck.on) {
    const aligned = alignBetsToPuck(
      strategyId,
      bets,
      table,
      endPuck.on,
      custom,
      endPuck.on ? endPuck.point : undefined,
    );
    const vig = upFrontVigCharge(bets, aligned, table);
    pnl -= vig;
    shooterPnl -= vig;
    bets = aligned;
  }
  puck = endPuck;
  return {
    puck,
    bets,
    pnl,
    shooterPnl,
    shooter,
    rolls: stamped,
    lastNet,
    hits,
    lastShooter,
    lastShooterPnl,
  };
}

/** Rebuild a session from its rolls and puck marks. Undo, edit, reload, and History share this. */
export function rebuildSession(
  base: Session,
  rolls: readonly Roll[],
  customs: CustomStrategy[] = [],
): Session {
  const played = replayTable({
    strategyId: base.strategyId,
    table: base.table,
    rolls,
    customs,
    startPuck: base.startPuck,
    puckMarks: base.puckMarks,
    buyIn: base.buyIn,
  });
  return {
    ...base,
    rolls: played.rolls,
    puck: played.puck,
    bets: played.bets,
    pnl: played.pnl,
    shooterPnl: played.shooterPnl,
    shooter: played.shooter,
    bankroll: base.buyIn + played.pnl,
    hitCounts: played.hits,
    lastShooter: played.lastShooter,
    lastShooterPnl: played.lastShooterPnl,
    puckMarks: (base.puckMarks ?? []).filter((m) => m.atRoll <= rolls.length),
  };
}

/**
 * Replace the puck correction at the current roll index, then rebuild.
 * A second "Set the puck" at the same index overwrites the mistaken mark
 * instead of charging up-front vig again on top of the live stack.
 */
export function correctSessionPuck(
  session: Session,
  on: boolean,
  point: 4 | 5 | 6 | 8 | 9 | 10 | undefined,
  customs: CustomStrategy[] = [],
): Session {
  const puck: Puck = on && point ? { on: true, point } : { on: false };
  const puckMarks = [
    ...(session.puckMarks ?? []).filter((m) => m.atRoll !== session.rolls.length),
    { atRoll: session.rolls.length, puck },
  ];
  return rebuildSession({ ...session, puckMarks }, session.rolls, customs);
}

/**
 * The active strategy's net for the most recent roll.
 *
 * This is `settle`'s delta for that roll: paid wins minus lost stakes.
 * Returns null when the session has no rolls yet — the table shows a dash.
 * A seven-out still has a roll, so the box shows that roll's loss even
 * though the next shooter has not thrown.
 */
export function lastRollNet(
  strategyId: StrategyId,
  table: TableRules,
  rolls: readonly Roll[],
  customs: CustomStrategy[] = [],
  origin: RollOrigin = {},
): number | null {
  return replayTable({ strategyId, table, rolls, customs, ...origin }).lastNet;
}
