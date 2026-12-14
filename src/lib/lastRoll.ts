import type { CustomStrategy, Puck, Roll, StrategyId, TableRules } from "./types";
import { settle, type SettleMark } from "./payouts";
import { afterRoll, type HitMap } from "./strategyEngine";
import {
  applyBuiltinStrategy,
  lookupCustom,
  reseedAfterSevenOut,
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

/**
 * The active strategy's net for the most recent roll.
 *
 * Replayed from the roll list the same way undo and edit-last-roll rebuild
 * the table: come-out seed, then each roll's settle, then the strategy.
 * Returns null when the session has no rolls yet — the table shows a dash.
 * A seven-out still has a roll, so the box shows that roll's loss even
 * though the next shooter has not thrown.
 */
export function lastRollNet(
  strategyId: StrategyId,
  table: TableRules,
  rolls: readonly Roll[],
  customs: CustomStrategy[] = [],
): number | null {
  if (rolls.length === 0) return null;
  const custom = lookupCustom(strategyId, customs);
  let puck: Puck = { on: false };
  let bets = seedBets(strategyId, table, custom, false);
  let shooter = 1;
  let hits: HitMap = {};
  let last = 0;
  for (const r of rolls) {
    const full: Roll = { ...r, shooter };
    const before = puck;
    const settled = settle(bets, puck, full, table);
    last = netFromMarks(settled.marks);
    bets = settled.bets;
    puck = settled.call.puck;
    if (custom) {
      const stepped = afterRoll(custom, table, bets, before, settled.call, full, hits);
      bets = stepped.bets;
      hits = stepped.hits;
    } else {
      bets = applyBuiltinStrategy(strategyId, bets, table, settled.call);
    }
    if (settled.call.sevenOut) {
      shooter += 1;
      hits = {};
      if (!custom) bets = reseedAfterSevenOut(strategyId, table, bets, custom);
    }
  }
  return last;
}
