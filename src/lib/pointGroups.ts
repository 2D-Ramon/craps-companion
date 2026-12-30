import { cleanOnPoints, rid, startBet } from "./strategyEngine";
import type { BetKind, Box, HardWay, StartBet } from "./types";

/** Box numbers that can be the table point. */
export const POINT_BOXES: Box[] = [4, 5, 6, 8, 9, 10];
export const PLACE_NUMBERS: Box[] = [4, 5, 6, 8, 9, 10];
export const BUY_NUMBERS: Box[] = [4, 5, 6, 8, 9, 10];
export const LAY_NUMBERS: Box[] = [4, 5, 6, 8, 9, 10];
export const HARD_NUMBERS: HardWay[] = [4, 6, 8, 10];

export type PointQuickKind = "place" | "buy" | "lay" | "field" | "come" | "dc" | "hard";

export type PointRuleBlock = {
  id: string;
  points: Box[];
  bets: StartBet[];
};

export type PointGroups = {
  anyPoint: StartBet[];
  blocks: PointRuleBlock[];
};

/** Sorted unique box numbers. Empty stays an empty array. */
export function canonicalOnPoints(raw?: readonly unknown[] | null): Box[] {
  return cleanOnPoints(raw) ?? [];
}

export function onPointsKey(raw?: readonly unknown[] | null): string {
  return canonicalOnPoints(raw).join(",");
}

/** Human header for an If-point block. */
export function pointRuleHeader(points?: readonly Box[] | null): string {
  const pts = canonicalOnPoints(points ?? []);
  if (!pts.length) return "Pick point(s)";
  if (pts.length === 1) return `If point is ${pts[0]}`;
  if (pts.length === 2) return `If point is ${pts[0]} or ${pts[1]}`;
  return `If point is ${pts.slice(0, -1).join(", ")}, or ${pts[pts.length - 1]}`;
}

export function numbersForQuickKind(kind: PointQuickKind): Box[] {
  if (kind === "place") return [...PLACE_NUMBERS];
  if (kind === "buy") return [...BUY_NUMBERS];
  if (kind === "lay") return [...LAY_NUMBERS];
  if (kind === "hard") return [...HARD_NUMBERS];
  return [];
}

function stripOnPoints(bet: StartBet): StartBet {
  if (bet.onPoints == null) return bet;
  const next = { ...bet };
  delete next.onPoints;
  return next;
}

function withOnPoints(bet: StartBet, points: Box[]): StartBet {
  if (!points.length) return stripOnPoints(bet);
  return { ...bet, onPoints: [...points] };
}

function stampBlockBets(block: PointRuleBlock): PointRuleBlock {
  const points = canonicalOnPoints(block.points);
  return {
    ...block,
    points,
    bets: block.bets.map((bet) => withOnPoints(bet, points)),
  };
}

/**
 * Split point-on bets into Any point (no filter) and If-point blocks that share
 * the same canonical onPoints set. First-seen group order is kept.
 */
export function groupPointBets(
  bets: StartBet[],
  blockId: (key: string) => string = (key) => `pts-${key}`,
): PointGroups {
  const anyPoint: StartBet[] = [];
  const order: string[] = [];
  const map = new Map<string, PointRuleBlock>();
  for (const bet of Array.isArray(bets) ? bets : []) {
    const points = canonicalOnPoints(bet.onPoints);
    if (!points.length) {
      anyPoint.push(stripOnPoints(bet));
      continue;
    }
    const key = points.join(",");
    let block = map.get(key);
    if (!block) {
      block = { id: blockId(key), points, bets: [] };
      map.set(key, block);
      order.push(key);
    }
    block.bets.push(withOnPoints(bet, points));
  }
  return { anyPoint, blocks: order.map((key) => map.get(key)!) };
}

/**
 * Flatten editor groups back to StartBet[]. Empty blocks, and blocks with no
 * points or no bets, are omitted. Any-point bets never carry onPoints.
 */
export function flattenPointGroups(groups: PointGroups): StartBet[] {
  const out: StartBet[] = [];
  for (const bet of groups.anyPoint ?? []) {
    out.push(stripOnPoints(bet));
  }
  for (const block of groups.blocks ?? []) {
    const points = canonicalOnPoints(block.points);
    if (!points.length || !block.bets.length) continue;
    for (const bet of block.bets) {
      out.push(withOnPoints(bet, points));
    }
  }
  return out;
}

export function emptyPointGroups(): PointGroups {
  return { anyPoint: [], blocks: [] };
}

/** True when a block already has bets but no point is selected. */
export function blockMissingPoints(block: PointRuleBlock): boolean {
  return block.bets.length > 0 && canonicalOnPoints(block.points).length === 0;
}

/** Populated If-point blocks that still have no selected points. */
export function blocksMissingPoints(groups: PointGroups): PointRuleBlock[] {
  return (groups.blocks ?? []).filter(blockMissingPoints);
}

export function hasPopulatedBlockWithoutPoints(groups: PointGroups): boolean {
  return blocksMissingPoints(groups).length > 0;
}

export const MISSING_POINTS_SAVE_ERROR =
  "Pick at least one point for every If point is... block that has bets.";

export function addPointBlock(groups: PointGroups, id = rid()): PointGroups {
  return {
    anyPoint: groups.anyPoint,
    blocks: [...groups.blocks, { id, points: [], bets: [] }],
  };
}

export function removePointBlock(groups: PointGroups, blockId: string): PointGroups {
  return {
    anyPoint: groups.anyPoint,
    blocks: groups.blocks.filter((block) => block.id !== blockId),
  };
}

export function setBlockPoints(groups: PointGroups, blockId: string, points: Box[]): PointGroups {
  const nextPoints = canonicalOnPoints(points);
  return {
    anyPoint: groups.anyPoint,
    blocks: groups.blocks.map((block) =>
      block.id === blockId ? stampBlockBets({ ...block, points: nextPoints }) : block,
    ),
  };
}

export function toggleBlockPoint(groups: PointGroups, blockId: string, n: Box): PointGroups {
  const block = groups.blocks.find((item) => item.id === blockId);
  if (!block) return groups;
  const has = canonicalOnPoints(block.points).includes(n);
  const points = has ? block.points.filter((x) => x !== n) : [...block.points, n];
  return setBlockPoints(groups, blockId, points);
}

function sameBetSlot(a: StartBet, kind: BetKind, number?: Box): boolean {
  return a.kind === kind && (number == null ? a.number == null : a.number === number);
}

export function makePointBet(
  kind: BetKind,
  tableMin: number,
  extra: Partial<StartBet> = {},
): StartBet {
  return startBet(kind, "point", {
    dollars: extra.dollars ?? tableMin,
    workingComeout: extra.workingComeout ?? false,
    ...extra,
  });
}

export function addBetToAny(
  groups: PointGroups,
  kind: BetKind,
  tableMin: number,
  extra: Partial<StartBet> = {},
): PointGroups {
  const bet = makePointBet(kind, tableMin, extra);
  return { ...groups, anyPoint: [...groups.anyPoint, stripOnPoints(bet)] };
}

export function addBetToBlock(
  groups: PointGroups,
  blockId: string,
  kind: BetKind,
  tableMin: number,
  extra: Partial<StartBet> = {},
): PointGroups {
  return {
    anyPoint: groups.anyPoint,
    blocks: groups.blocks.map((block) => {
      if (block.id !== blockId) return block;
      if (block.bets.some((bet) => sameBetSlot(bet, kind, extra.number))) return block;
      const points = canonicalOnPoints(block.points);
      const bet = makePointBet(kind, tableMin, {
        ...extra,
        onPoints: points.length ? points : undefined,
      });
      return { ...block, bets: [...block.bets, bet] };
    }),
  };
}

function patchBet(bet: StartBet, patch: Partial<StartBet>): StartBet {
  const next = { ...bet, ...patch };
  if (patch.onPoints === undefined && "onPoints" in patch) delete next.onPoints;
  return next;
}

export function updateGroupedBet(
  groups: PointGroups,
  betId: string,
  patch: Partial<StartBet>,
): PointGroups {
  return {
    anyPoint: groups.anyPoint.map((bet) => (bet.id === betId ? stripOnPoints(patchBet(bet, patch)) : bet)),
    blocks: groups.blocks.map((block) => ({
      ...block,
      bets: block.bets.map((bet) =>
        bet.id === betId ? withOnPoints(patchBet(bet, patch), canonicalOnPoints(block.points)) : bet,
      ),
    })),
  };
}

export function removeGroupedBet(groups: PointGroups, betId: string): PointGroups {
  return {
    anyPoint: groups.anyPoint.filter((bet) => bet.id !== betId),
    blocks: groups.blocks.map((block) => ({
      ...block,
      bets: block.bets.filter((bet) => bet.id !== betId),
    })),
  };
}

export function replaceAnyPoint(groups: PointGroups, anyPoint: StartBet[]): PointGroups {
  return {
    ...groups,
    anyPoint: anyPoint.map(stripOnPoints),
  };
}
