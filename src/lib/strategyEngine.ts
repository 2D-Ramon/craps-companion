import type {
  ActionKind,
  BetKind,
  BetPhase,
  Box,
  CustomStrategy,
  HardWay,
  HitsCountOnly,
  HitsMode,
  CountTotal,
  OddsByPoint,
  OddsPair,
  OpenBets,
  Puck,
  Roll,
  RuleHitProgress,
  SessionHitCounts,
  StartBet,
  PutUpBetSpec,
  StrategyAction,
  StrategyRule,
  StrategyWhen,
  TableRules,
  WhenKind,
} from "./types";
import {
  emptyBets,
  fieldPays,
  hardRollResult,
  maxOddsAmount,
  upFrontPutCost,
  upFrontVigCharge,
  workingAmount,
} from "./payouts";
import { flattenPointGroups, groupPointBets } from "./pointGroups";
import type { RollCall } from "./puck";
import {
  actionBoxes as numberedActionBoxes,
  cleanAmountsByPair,
  cleanPointOddsAmounts,
  cleanPressAmountsByNumber,
  cleanPressTimes,
  cleanPutUpBets,
  isNumberedTarget,
  isPointDoKind,
  lineSideOf,
  oddsAdjustOf,
  pairAmountsLabel,
  pointBetKindOf,
  pressNumberAmountsLabel,
  pressTimesLabel,
  prunePressAmounts,
  putUpBetsFromAction,
  putUpBetsLabel,
  putUpTargetOf,
  ruleActions,
  usesPerNumberPress,
  withRuleActions,
} from "./ruleActions";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const HARDWAYS: HardWay[] = [4, 6, 8, 10];

export function isHardWay(n: number | undefined): n is HardWay {
  return n === 4 || n === 6 || n === 8 || n === 10;
}

export function rid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* ignore */
  }
  return `r-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function emptyCustom(name = ""): Omit<CustomStrategy, "id" | "createdAt"> {
  return {
    name,
    instructions: [],
    comeout: [],
    point: [],
    rules: [],
    pass: false,
    dont: false,
    field: false,
    place: [],
  };
}

export function oddsPairFor(point: Box): OddsPair {
  if (point === 4 || point === 10) return "4/10";
  if (point === 5 || point === 9) return "5/9";
  return "6/8";
}

/** Keep only real pair amounts. Missing or 0 stays empty so that pair takes no odds. */
export function cleanOddsByPoint(raw: unknown): OddsByPoint | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const src = raw as Record<string, unknown>;
  const next: OddsByPoint = {};
  for (const key of ["4/10", "5/9", "6/8"] as OddsPair[]) {
    const n = Number(src[key]);
    if (Number.isFinite(n) && n > 0) next[key] = Math.round(n);
  }
  return next;
}

/** Sorted unique box numbers. Empty or missing stays undefined so Any keeps working. */
export function cleanOnPoints(raw: unknown): Box[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const next = BOXES.filter((n) => raw.map(Number).includes(n));
  return next.length ? next : undefined;
}

function cleanStartBet(b: StartBet): StartBet {
  const oddsByPoint = b.oddsByPoint == null ? b.oddsByPoint : cleanOddsByPoint(b.oddsByPoint) ?? {};
  const onPoints = cleanOnPoints(b.onPoints);
  if (oddsByPoint === b.oddsByPoint && onPoints === b.onPoints) return b;
  const next = { ...b };
  if (b.oddsByPoint != null) next.oddsByPoint = oddsByPoint;
  if (onPoints) next.onPoints = onPoints;
  else delete next.onPoints;
  return next;
}

export function cleanAction(raw: StrategyAction): StrategyAction {
  const dollars =
    raw.kind === "putUp" && raw.dollars != null && Number(raw.dollars) > 0
      ? Math.round(Number(raw.dollars))
      : undefined;
  const pressAmount =
    raw.kind === "press" && raw.pressAmount != null && Number.isFinite(Number(raw.pressAmount))
      ? Math.max(0, Math.round(Number(raw.pressAmount)))
      : undefined;
  const pressAmountsByNumber =
    raw.kind === "press" && raw.pressAmountsByNumber != null
      ? cleanPressAmountsByNumber(raw.pressAmountsByNumber) ?? {}
      : undefined;
  const pressTimes = raw.kind === "press" ? cleanPressTimes(raw.pressTimes) : undefined;
  const action = { ...raw };
  if (dollars) action.dollars = dollars;
  else delete action.dollars;
  if (raw.kind === "press" && pressAmount != null) action.pressAmount = pressAmount;
  else delete action.pressAmount;
  if (raw.kind === "press" && pressAmountsByNumber != null) action.pressAmountsByNumber = pressAmountsByNumber;
  else delete action.pressAmountsByNumber;
  if (raw.kind === "press" && pressTimes) action.pressTimes = pressTimes;
  else delete action.pressTimes;
  if (raw.kind === "press") {
    const pruned = prunePressAmounts(action);
    action.pressAmount = pruned.pressAmount;
    action.pressAmountsByNumber = pruned.pressAmountsByNumber;
    action.pressTimes = pruned.pressTimes;
    if (action.pressAmount == null) delete action.pressAmount;
    if (action.pressAmountsByNumber == null) delete action.pressAmountsByNumber;
    if (action.pressTimes == null) delete action.pressTimes;
  }
  if (raw.kind === "putUp" && Array.isArray(raw.bets)) {
    action.bets = cleanPutUpBets(raw.bets);
  } else {
    delete action.bets;
  }
  if (raw.kind === "pointOdds") {
    const lineSide = lineSideOf(raw);
    action.kind = "pointOdds";
    action.lineSide = lineSide;
    action.target = lineSide === "dontPass" ? "dont" : "pass";
    action.amountsByPair = cleanPointOddsAmounts(raw.amountsByPair) ?? {};
    action.oddsAdjust = oddsAdjustOf(raw);
    delete action.pointBetKind;
    delete action.number;
    delete action.numbers;
    delete action.units;
    return action;
  }
  if (raw.kind === "betPoint") {
    const pointBetKind = pointBetKindOf(raw);
    action.kind = "betPoint";
    action.pointBetKind = pointBetKind;
    action.target = pointBetKind;
    action.amountsByPair = cleanAmountsByPair(raw.amountsByPair) ?? {};
    delete action.lineSide;
    delete action.oddsAdjust;
    delete action.number;
    delete action.numbers;
    delete action.units;
    return action;
  }
  if (!isPointDoKind(raw.kind)) {
    delete action.amountsByPair;
    delete action.lineSide;
    delete action.pointBetKind;
    delete action.oddsAdjust;
  }
  return action;
}

export function cleanHitsMode(raw: unknown): HitsMode | undefined {
  return raw === "total" || raw === "each" ? raw : undefined;
}

export function cleanHitsCountOnly(raw: unknown): HitsCountOnly | undefined {
  return raw === "bet" || raw === "any" ? raw : undefined;
}

/** Missing hitsCountOnly counts only rolls a working bet covers. */
export function hitsCountOnlyOf(w: StrategyWhen): HitsCountOnly {
  return w.hitsCountOnly === "any" ? "any" : "bet";
}

/** Missing hitsMode counts any mix of the selected numbers, then fires once and resets. */
export function hitsModeOf(w: StrategyWhen): HitsMode {
  return w.hitsMode === "each" ? "each" : "total";
}

function cleanRule(r: StrategyRule): StrategyRule {
  const onlyOnPoints = r.when.kind === "pointSet" ? undefined : cleanOnPoints(r.when.onlyOnPoints);
  const hitsMode = r.when.kind === "hitsCount" ? cleanHitsMode(r.when.hitsMode) : undefined;
  const hitsCountOnly = r.when.kind === "hitsCount" ? cleanHitsCountOnly(r.when.hitsCountOnly) : undefined;
  const when = { ...r.when };
  if (onlyOnPoints) when.onlyOnPoints = onlyOnPoints;
  else delete when.onlyOnPoints;
  if (hitsMode) when.hitsMode = hitsMode;
  else delete when.hitsMode;
  if (hitsCountOnly) when.hitsCountOnly = hitsCountOnly;
  else delete when.hitsCountOnly;
  const source = Array.isArray(r.actions) && r.actions.length ? r.actions : r.action ? [r.action] : [];
  const actions = source.map(cleanAction);
  const fallback = actions[0] ?? cleanAction(r.action);
  const cleaned = withRuleActions({ ...r, when, action: fallback }, actions.length ? actions : [fallback]);
  const step = Number(r.step);
  if (Number.isFinite(step) && step >= 1) cleaned.step = Math.round(step);
  else delete cleaned.step;
  return cleaned;
}

/** Step this rule belongs to after migration. Missing steps are treated as Step 3. */
export function ruleStepOf(rule: StrategyRule): number {
  const n = Number(rule.step);
  if (Number.isFinite(n) && n >= 1) return Math.round(n);
  return 3;
}

/**
 * Fill missing step numbers on saved rules.
 * Come-out triggers land in Step 1, point-set triggers in Step 2, and every
 * other unnumbered follow-up stays together in Step 3 so legacy and parsed
 * strategies keep the same-roll behavior they had before numbered steps.
 * Step 4+ is used only when a rule already stores an explicit step.
 */
export function assignRuleSteps(rules: StrategyRule[]): StrategyRule[] {
  return rules.map((rule) => {
    const n = Number(rule.step);
    if (Number.isFinite(n) && n >= 1) return { ...rule, step: Math.round(n) };
    if (rule.when.kind === "comeout") return { ...rule, step: 1 };
    if (rule.when.kind === "pointSet") return { ...rule, step: 2 };
    return { ...rule, step: 3 };
  });
}

export function rulesInStep(rules: StrategyRule[], step: number): StrategyRule[] {
  return rules.filter((rule) => ruleStepOf(rule) === step);
}

export function lastStrategyStep(rules: StrategyRule[]): number {
  return rules.reduce((max, rule) => Math.max(max, ruleStepOf(rule)), 3);
}

/** True when this point filter allows the bet or rule on the puck in force. */
export function pointFilterAllows(points: Box[] | undefined, puck: Puck): boolean {
  if (!points?.length) return true;
  return puck.on && points.includes(puck.point);
}

function puckInForce(puckBefore: Puck, call: RollCall): Puck {
  return puckBefore.on ? puckBefore : call.puck;
}

export function migrateCustom(c: CustomStrategy): CustomStrategy {
  const comeout = Array.isArray(c.comeout) ? c.comeout.map(cleanStartBet) : [];
  const point = Array.isArray(c.point) ? c.point.map(cleanStartBet) : [];
  const rules = assignRuleSteps(Array.isArray(c.rules) ? c.rules.map(cleanRule) : []);
  const instructions = Array.isArray(c.instructions) ? c.instructions : [];
  if (comeout.length || point.length) {
    return { ...c, comeout, point, rules, instructions };
  }
  const nextCome: StartBet[] = [];
  const nextPoint: StartBet[] = [];
  if (c.pass) {
    nextCome.push(startBet("pass", "comeout", { odds: true }));
  }
  if (c.dont) {
    nextCome.push(startBet("dont", "comeout", { odds: true }));
  }
  if (c.field) {
    nextPoint.push(startBet("field", "point"));
  }
  for (const n of c.place ?? []) {
    nextPoint.push(startBet("place", "point", { number: n }));
  }
  return {
    ...c,
    comeout: nextCome,
    point: nextPoint,
    rules: assignRuleSteps(rules),
    instructions,
  };
}

export function startBet(
  kind: BetKind,
  phase: BetPhase,
  extra: Partial<StartBet> = {},
): StartBet {
  return {
    id: rid(),
    kind,
    phase,
    workingComeout: extra.workingComeout ?? false,
    odds: extra.odds ?? (kind === "pass" || kind === "dont" || kind === "come" || kind === "dc"),
    units: extra.units ?? 1,
    dollars: extra.dollars,
    oddsDollars: extra.oddsDollars,
    oddsByPoint: extra.oddsByPoint != null ? cleanOddsByPoint(extra.oddsByPoint) ?? {} : undefined,
    onPoints: cleanOnPoints(extra.onPoints),
    number: extra.number,
  };
}

/**
 * Odds chips for one line or come flat.
 * `odds: false` is no odds. `odds: true` with no dollar amount is max odds.
 * By-point mode uses the pair for this point; blank or 0 means no odds.
 * A custom amount is capped by table max and, when cash is known, by the pocket.
 */
export function oddsStake(
  bet: Pick<StartBet, "odds" | "oddsDollars" | "oddsByPoint" | "kind"> | undefined,
  flat: number,
  point: Box,
  table: TableRules,
  available?: number,
): number {
  if (!bet?.odds || flat <= 0) return 0;
  const laying = bet.kind === "dont";
  const max = maxOddsAmount(flat, point, table, laying);
  let want: number;
  if (bet.oddsByPoint) {
    const named = bet.oddsByPoint[oddsPairFor(point)];
    want = named && named > 0 ? Math.round(named) : 0;
  } else {
    want = bet.oddsDollars && bet.oddsDollars > 0 ? Math.round(bet.oddsDollars) : max;
  }
  want = Math.min(want, max);
  if (available != null) want = Math.min(want, Math.max(0, Math.floor(available)));
  return want > 0 ? want : 0;
}

function planBet(m: CustomStrategy, kind: "pass" | "dont" | "come" | "dc"): StartBet | undefined {
  return [...m.comeout, ...m.point].find((b) => b.kind === kind);
}

/** Pocket cash left after the chips already on the layout. */
export function pocketCash(bankroll: number, bets: OpenBets): number {
  return Math.max(0, Math.floor(bankroll - workingAmount(bets)));
}

/** Pocket left after later chips and up-front vig, from a known starting pocket. */
function pocketAfter(
  startCash: number | undefined,
  startBets: OpenBets,
  nowBets: OpenBets,
  table: TableRules,
): number | undefined {
  if (startCash == null) return undefined;
  const spent = workingAmount(nowBets) - workingAmount(startBets);
  const vig = upFrontVigCharge(startBets, nowBets, table);
  return Math.max(0, startCash - spent - vig);
}

export function kindLabel(kind: BetKind, number?: number): string {
  if (kind === "pass") return "Pass line";
  if (kind === "dont") return "Don't Pass";
  if (kind === "field") return "Field";
  if (kind === "come") return "Come";
  if (kind === "dc") return "Don't Come";
  if (kind === "buy") return `Buy ${number ?? ""}`.trim();
  if (kind === "lay") return `Lay ${number ?? ""}`.trim();
  if (kind === "hard") return `Hard ${number ?? ""}`.trim();
  return `Place ${number ?? ""}`.trim();
}

export function phaseLabel(p: BetPhase): string {
  if (p === "comeout") return "Come out";
  if (p === "point") return "Point is on";
  return "Always";
}

export function whenNumbers(w: StrategyWhen): number[] {
  if (w.numbers?.length) return w.numbers;
  if (w.number != null) return [w.number];
  return [];
}

export function whenLabel(w: StrategyWhen): string {
  const nums = whenNumbers(w);
  const ntxt = nums.length > 1 ? nums.join(" or ") : nums.length === 1 ? String(nums[0]) : "";
  if (w.kind === "comeout") return "On come out";
  if (w.kind === "pointOn") return "While the point is on";
  if (w.kind === "pointSet") return "When the point is set";
  if (w.kind === "pointMade") return "When the point is made";
  if (w.kind === "sevenOut") return "On seven-out";
  if (w.kind === "hit") return ntxt ? `If ${ntxt} hits` : "If a number hits";
  if (w.kind === "lose") return ntxt ? `If ${ntxt} loses` : "If a bet loses";
  if (w.kind === "hitsCount") {
    const hits = w.hits ?? 2;
    const times = hits === 1 ? "once" : hits === 2 ? "twice" : hits === 3 ? "three times" : `${hits} times`;
    const scope =
      w.hitsCountOnly === "any"
        ? " (any picked number)"
        : w.hitsCountOnly === "bet"
          ? " (bet numbers only)"
          : "";
    if (hitsModeOf(w) === "each") {
      return ntxt ? `If ${ntxt} hits ${times} (each)${scope}` : `If a number hits ${times} (each)${scope}`;
    }
    const list = nums.length ? nums.join(", ") : "";
    return list ? `If any of ${list} hits ${times} total${scope}` : `If a number hits ${times} total${scope}`;
  }
  if (w.kind === "roll") return ntxt ? `If ${ntxt} rolls` : "If the roll is";
  return "When";
}

/** One-line helper under the total / each buttons. */
export function hitsModeHelper(w: StrategyWhen): string {
  const nums = whenNumbers(w);
  const n = w.hits ?? 2;
  const list = nums.length ? nums.join(", ") : "the selected numbers";
  if (hitsModeOf(w) === "each") {
    return nums.length === 1
      ? `Fires when ${nums[0]} hits ${n} times by itself`
      : `Fires when one number hits ${n} times by itself`;
  }
  return `Any mix of ${list} counts toward ${n} total hits`;
}

/** One-line helper under the which-rolls buttons. */
export function hitsCountOnlyHelper(w: StrategyWhen): string {
  return hitsCountOnlyOf(w) === "any"
    ? "Any picked number counts when it rolls, bet or not"
    : "A picked number counts only when you have a working bet on it";
}

/** The bet named in a rule, in the same words as the editor's Target list. */
export function actionTargetLabel(a: StrategyAction): string {
  if (a.target === "this") return "that bet";
  if (a.target === "all") return "all bets";
  const nums = (a.numbers?.length ? a.numbers : a.number != null ? [a.number] : []) as number[];
  if (
    nums.length > 1 &&
    (a.target === "place" || a.target === "buy" || a.target === "lay" || a.target === "hard" || a.target === "come" || a.target === "dc")
  ) {
    const name =
      a.target === "place"
        ? "Place"
        : a.target === "buy"
          ? "Buy"
          : a.target === "lay"
            ? "Lay"
            : a.target === "hard"
              ? "Hard"
              : "Come";
    return `${name} ${nums.join(" and ")}`;
  }
  return kindLabel(a.target, a.number);
}

export function actionLabel(a: StrategyAction): string {
  const tgt = actionTargetLabel(a);
  if (a.kind === "press") {
    const times = pressTimesLabel(a);
    const timesBit = times ? ` · ${times}` : "";
    if (usesPerNumberPress(a) && a.pressAmountsByNumber != null) {
      const nums = pressNumberAmountsLabel(a);
      const other =
        (a.target === "this" || a.target === "all") && a.pressAmount && a.pressAmount > 0
          ? `${nums ? ", " : ""}other $${Math.round(a.pressAmount)}`
          : "";
      const inside = `${nums}${other}`;
      return inside ? `Press (${inside})${timesBit}` : `Press ${tgt}${timesBit}`;
    }
    const amt = a.pressAmount && a.pressAmount > 0 ? ` $${Math.round(a.pressAmount)}` : "";
    const base = amt ? `Press${amt} (${tgt})` : `Press ${tgt}`;
    return `${base}${timesBit}`;
  }
  if (a.kind === "powerPress") return `Power press ${tgt}`;
  if (a.kind === "regress") return `Regress ${tgt} to min`;
  if (a.kind === "decrease") return `Decrease ${tgt}`;
  if (a.kind === "sameBet") return `Same bet / collect ${tgt}`;
  if (a.kind === "takeDown") return `Take down ${tgt}`;
  if (a.kind === "putUp") {
    const bets = putUpBetsFromAction(a);
    if (bets.length > 1) return `Put up ${putUpBetsLabel(bets)}`;
    if (bets.length === 1) {
      const amt = bets[0]?.dollars && bets[0].dollars > 0 ? ` $${Math.round(bets[0].dollars)}` : "";
      const name = putUpBetsLabel([{ ...bets[0]!, dollars: undefined }]);
      return `Put up ${name}${amt}`;
    }
    const amt = a.dollars && a.dollars > 0 ? ` $${Math.round(a.dollars)}` : "";
    return `Put up ${tgt}${amt}`;
  }
  if (a.kind === "off") return `Mark ${tgt} off`;
  if (a.kind === "working") return `Mark ${tgt} working`;
  if (a.kind === "reset") return "Reset to starting bets";
  if (a.kind === "pointOdds") {
    const pairs = pairAmountsLabel(a.amountsByPair, { zeroMeansDown: oddsAdjustOf(a) === "set" });
    const inside = pairs ? ` (${pairs})` : "";
    const dont = lineSideOf(a) === "dontPass";
    if (oddsAdjustOf(a) === "add") {
      return dont ? `Add Don't pass odds on the point${inside}` : `Add odds on the point${inside}`;
    }
    return dont ? `Don't pass odds on the point${inside}` : `Odds on the point${inside}`;
  }
  if (a.kind === "betPoint") {
    const pairs = pairAmountsLabel(a.amountsByPair);
    const inside = pairs ? ` (${pairs})` : "";
    return pointBetKindOf(a) === "buy" ? `Buy the point${inside}` : `Place the point${inside}`;
  }
  return a.kind;
}

export function ruleLine(r: StrategyRule): string {
  const pts = r.when.kind === "pointSet" ? undefined : cleanOnPoints(r.when.onlyOnPoints);
  const list = pts?.length ? pts.join(" or ") : "";
  const dos = ruleActions(r).map(actionLabel).join(" + ");
  if (r.when.kind === "pointOn" && list) {
    return `If point is ${list} → ${dos}`;
  }
  const scope = list ? ` while point is ${list}` : "";
  return `${whenLabel(r.when)}${scope} → ${dos}`;
}

export function describeCustom(c: CustomStrategy): string {
  const m = migrateCustom(c);
  const bets = [...m.comeout, ...m.point].map((b) =>
    `${kindLabel(b.kind, b.number)} (${phaseLabel(b.phase)})`,
  );
  const bits = [...bets];
  if (m.rules.length) {
    const steps = [...new Set(m.rules.map((rule) => ruleStepOf(rule)))].sort((a, b) => a - b);
    bits.push(
      `${m.rules.length} rule${m.rules.length === 1 ? "" : "s"} in Step ${steps.join(", Step ")}`,
    );
  }
  if (!bits.length && m.pass) bits.push("Pass + odds");
  if (!bits.length && (m.place?.length || m.field)) {
    if (m.place?.length) bits.push(`Place ${m.place.join(", ")}`);
    if (m.field) bits.push("Field");
  }
  return bits.length ? bits.join(" · ") : "No auto bets";
}

function placeUnit(box: Box, min: number): number {
  if (box === 6 || box === 8) return Math.max(6, Math.ceil(min / 6) * 6);
  return Math.max(5, Math.ceil(min / 5) * 5);
}

export function betAmount(b: StartBet, table: TableRules): number {
  if (b.dollars && b.dollars > 0) return Math.round(b.dollars);
  const u = Math.max(1, b.units || 1);
  if ((b.kind === "place" || b.kind === "buy" || b.kind === "lay") && b.number) {
    return placeUnit(b.number, table.min) * u;
  }
  return table.min * u;
}

function startBetSlot(b: StartBet): Slot | null {
  if (b.kind === "pass" || b.kind === "dont" || b.kind === "field") return { target: b.kind };
  if (b.kind === "come") return b.number ? { target: "come", box: b.number } : { target: "come" };
  if (b.kind === "dc") return b.number ? { target: "dc", box: b.number } : { target: "dc" };
  if ((b.kind === "place" || b.kind === "buy" || b.kind === "lay" || b.kind === "hard") && b.number) {
    return { target: b.kind, box: b.number };
  }
  return null;
}

function applyStartList(
  bets: OpenBets,
  list: StartBet[],
  table: TableRules,
  puckOn: boolean,
  point?: Box,
  cash?: number,
): number | undefined {
  let left = cash;
  for (const b of list) {
    const onComeout = !puckOn;
    let amt = betAmount(b, table);
    if (b.onPoints?.length) {
      if (!puckOn || point == null || !b.onPoints.includes(point)) continue;
    }
    // Come is a point-on bet. It can sit in either list and still waits for a point.
    if (b.kind === "come") {
      if (!puckOn) continue;
      if (!bets.come) {
        const slot: Slot = { target: "come" };
        if (left != null) amt = affordablePut(slot, 0, amt, table, left);
        if (amt > 0) {
          bets.come = amt;
          if (left != null) left = Math.max(0, left - putCost(slot, 0, amt, table));
        }
      }
      continue;
    }
    // Don't Come is a point-on bet. It waits for a point, then sits in the Don't Come box.
    if (b.kind === "dc") {
      if (!puckOn) continue;
      if (!bets.dc) {
        const slot: Slot = { target: "dc" };
        if (left != null) amt = affordablePut(slot, 0, amt, table, left);
        if (amt > 0) {
          bets.dc = amt;
          if (left != null) left = Math.max(0, left - putCost(slot, 0, amt, table));
        }
      }
      continue;
    }
    // Hard ways stay off on the come-out unless this bet is marked working.
    if (b.kind === "hard" && isHardWay(b.number)) {
      if (!puckOn && !b.workingComeout) continue;
      bets.hard = bets.hard ?? {};
      const slot: Slot = { target: "hard", box: b.number };
      const cur = bets.hard[b.number] ?? 0;
      if (left != null && amt > cur) amt = affordablePut(slot, cur, amt, table, left);
      if (amt > 0) {
        bets.hard[b.number] = amt;
        if (left != null) left = Math.max(0, left - putCost(slot, cur, amt, table));
      }
      continue;
    }
    if (b.phase === "point" && onComeout) continue;
    if (b.phase === "comeout" && puckOn && b.kind !== "pass" && b.kind !== "dont") continue;
    if (
      (b.kind === "place" || b.kind === "buy" || b.kind === "lay") &&
      onComeout &&
      !b.workingComeout &&
      b.phase !== "comeout" &&
      b.phase !== "always"
    ) {
      continue;
    }
    const slot = startBetSlot(b);
    const cur = slot ? readSlot(bets, slot) : 0;
    if (left != null && slot && amt > cur) amt = affordableStart(slot, cur, amt, table, left);
    if (amt <= 0 && cur <= 0) continue;
    if (b.kind === "pass") bets.pass = amt;
    if (b.kind === "dont") bets.dont = amt;
    if (b.kind === "field") bets.field = amt;
    if (b.kind === "place" && b.number) bets.place[b.number] = amt;
    if (b.kind === "buy" && b.number) bets.buy[b.number] = amt;
    if (b.kind === "lay" && b.number) bets.lay[b.number] = amt;
    if (left != null && slot) left = Math.max(0, left - putCost(slot, cur, amt, table));
  }
  return left;
}

export function seedFromPlan(
  c: CustomStrategy,
  table: TableRules,
  puckOn: boolean,
  point?: Box,
): OpenBets {
  const m = migrateCustom(c);
  const bets = emptyBets();
  if (!m.comeout.length && !m.point.length) {
    if (m.pass) bets.pass = table.min;
    if (m.dont) bets.dont = table.min;
    if (m.field && puckOn) bets.field = table.min;
    for (const n of m.place ?? []) {
      if (puckOn) bets.place[n] = placeUnit(n, table.min);
    }
    return bets;
  }
  applyStartList(bets, m.comeout, table, puckOn, point);
  applyStartList(bets, m.point, table, puckOn, point);
  return bets;
}

export function mergeStartBets(
  into: OpenBets,
  list: StartBet[],
  table: TableRules,
  puckOn: boolean,
  point?: Box,
) {
  applyStartList(into, list, table, puckOn, point);
}

type Slot = {
  target: BetKind;
  box?: Box;
};

function actionBoxes(a: StrategyAction, hitBox: Box | null): Box[] {
  const named = numberedActionBoxes(a);
  if (named.length) return named;
  if (a.numbers?.length) return a.numbers.filter((n): n is Box => BOXES.includes(n));
  if (a.number != null && BOXES.includes(a.number)) return [a.number];
  // A come bet with no number is the flat in the come area, not the come point the roll just hit.
  if (hitBox && (a.target === "this" || a.target === "place" || a.target === "buy" || a.target === "lay" || a.target === "hard")) {
    return [hitBox];
  }
  return [];
}

function slotFromPutUpBet(spec: PutUpBetSpec): Slot | null {
  const target = putUpTargetOf(spec);
  if (!target || target === "this" || target === "all") return null;
  if (isNumberedTarget(target)) {
    if (spec.number == null) return null;
    return { target, box: spec.number };
  }
  if (target === "come" && spec.number != null) return { target: "come", box: spec.number };
  if (target === "dc" && spec.number != null) return { target: "dc", box: spec.number };
  return { target };
}

function readSlot(bets: OpenBets, slot: Slot): number {
  if (slot.target === "pass") return bets.pass || 0;
  if (slot.target === "dont") return bets.dont || 0;
  if (slot.target === "field") return bets.field || 0;
  if (slot.target === "come") {
    if (slot.box) return bets.comeOn?.[slot.box] || 0;
    return bets.come || 0;
  }
  if (slot.target === "dc") {
    if (slot.box) return bets.dcOn?.[slot.box] || 0;
    return bets.dc || 0;
  }
  if (!slot.box) return 0;
  if (slot.target === "place") return bets.place?.[slot.box] || 0;
  if (slot.target === "buy") return bets.buy?.[slot.box] || 0;
  if (slot.target === "lay") return bets.lay?.[slot.box] || 0;
  if (slot.target === "hard" && isHardWay(slot.box)) return bets.hard?.[slot.box] || 0;
  return 0;
}

function writeSlot(bets: OpenBets, slot: Slot, amount: number) {
  const n = amount > 0 ? amount : 0;
  if (slot.target === "pass") {
    bets.pass = n;
    return;
  }
  if (slot.target === "dont") {
    bets.dont = n;
    return;
  }
  if (slot.target === "field") {
    bets.field = n;
    return;
  }
  if (slot.target === "come") {
    if (slot.box) {
      if (n) bets.comeOn[slot.box] = n;
      else {
        delete bets.comeOn[slot.box];
        delete bets.comeOddsOn[slot.box];
      }
    } else bets.come = n;
    return;
  }
  if (slot.target === "dc") {
    bets.dcOn = bets.dcOn ?? {};
    bets.dcOddsOn = bets.dcOddsOn ?? {};
    if (slot.box) {
      if (n) bets.dcOn[slot.box] = n;
      else {
        delete bets.dcOn[slot.box];
        delete bets.dcOddsOn[slot.box];
      }
    } else bets.dc = n;
    return;
  }
  if (!slot.box) return;
  if (slot.target === "place") {
    if (n) bets.place[slot.box] = n;
    else delete bets.place[slot.box];
    return;
  }
  if (slot.target === "buy") {
    bets.buy = bets.buy ?? {};
    if (n) bets.buy[slot.box] = n;
    else delete bets.buy[slot.box];
    return;
  }
  if (slot.target === "lay") {
    bets.lay = bets.lay ?? {};
    if (n) bets.lay[slot.box] = n;
    else delete bets.lay[slot.box];
    return;
  }
  if (slot.target === "hard" && isHardWay(slot.box)) {
    bets.hard = bets.hard ?? {};
    if (n) bets.hard[slot.box] = n;
    else delete bets.hard[slot.box];
  }
}

function slotUnit(custom: CustomStrategy, table: TableRules, slot: Slot): number {
  if ((slot.target === "place" || slot.target === "buy" || slot.target === "lay") && slot.box) {
    return placeUnit(slot.box, table.min);
  }
  const found = [...custom.comeout, ...custom.point].find(
    (b) => b.kind === slot.target && (slot.box == null || b.number == null || b.number === slot.box),
  );
  if (found?.dollars && found.dollars > 0) return Math.round(found.dollars);
  return table.min;
}

function slotsForAction(
  a: StrategyAction,
  bets: OpenBets,
  roll: Roll,
  hitBox: Box | null,
  requireHardWin: boolean,
): Slot[] {
  if (a.target === "all") {
    const slots: Slot[] = [];
    if (bets.pass) slots.push({ target: "pass" });
    if (bets.dont) slots.push({ target: "dont" });
    if (bets.field) slots.push({ target: "field" });
    if (bets.come) slots.push({ target: "come" });
    if (bets.dc) slots.push({ target: "dc" });
    for (const n of BOXES) {
      if (bets.place?.[n]) slots.push({ target: "place", box: n });
      if (bets.buy?.[n]) slots.push({ target: "buy", box: n });
      if (bets.lay?.[n]) slots.push({ target: "lay", box: n });
      if (bets.comeOn?.[n]) slots.push({ target: "come", box: n });
      if (bets.dcOn?.[n]) slots.push({ target: "dc", box: n });
    }
    for (const n of HARDWAYS) {
      if (bets.hard?.[n]) slots.push({ target: "hard", box: n });
    }
    return slots;
  }
  if (a.target === "pass" || a.target === "dont" || a.target === "field") return [{ target: a.target }];
  if (a.target === "this") {
    const slots: Slot[] = [];
    if (hitBox) {
      if (bets.place?.[hitBox]) slots.push({ target: "place", box: hitBox });
      if (bets.buy?.[hitBox]) slots.push({ target: "buy", box: hitBox });
      if (bets.lay?.[hitBox]) slots.push({ target: "lay", box: hitBox });
      if (bets.comeOn?.[hitBox]) slots.push({ target: "come", box: hitBox });
      if (bets.dcOn?.[hitBox]) slots.push({ target: "dc", box: hitBox });
      if (isHardWay(hitBox) && bets.hard?.[hitBox] && hardRollResult(roll, hitBox) === "win") {
        slots.push({ target: "hard", box: hitBox });
      }
    }
    if (!slots.length && bets.field) slots.push({ target: "field" });
    if (!slots.length && bets.pass) slots.push({ target: "pass" });
    return slots;
  }
  const boxes = actionBoxes(a, hitBox);
  if (a.target === "come" && !boxes.length) return [{ target: "come" }];
  if (a.target === "dc" && !boxes.length) return [{ target: "dc" }];
  if (!boxes.length) return [];
  if (a.target === "hard") {
    const won = boxes.filter((n) => isHardWay(n) && (!requireHardWin || hardRollResult(roll, n) === "win"));
    return won.map((box) => ({ target: "hard" as const, box }));
  }
  return boxes.map((box) => ({ target: a.target as BetKind, box }));
}

function putCost(slot: Slot, from: number, to: number, table: TableRules): number {
  if ((slot.target === "buy" || slot.target === "lay") && slot.box) {
    return upFrontPutCost(slot.target, slot.box, from, to, table);
  }
  return Math.max(0, to - from);
}

/** Highest stake at or below `want` whose extra cost, including up-front vig, fits in `cash`. */
function affordablePut(slot: Slot, cur: number, want: number, table: TableRules, cash: number): number {
  let unit = want;
  while (unit > cur && putCost(slot, cur, unit, table) > cash) unit -= 1;
  return unit;
}

/** Starting Place, Buy, and Lay bets step down by table unit only when the entered amount does not fit. */
function affordableStart(slot: Slot, cur: number, want: number, table: TableRules, cash: number): number {
  const unit = pressTableUnit(slot);
  if (unit <= 1) return affordablePut(slot, cur, want, table, cash);
  if (putCost(slot, cur, want, table) <= cash) return want;
  let next = Math.floor(want / unit) * unit;
  if (next >= want) next -= unit;
  while (next > cur && putCost(slot, cur, next, table) > cash) next -= unit;
  if (next <= cur) return cur;
  if (slot.target === "buy" && slot.box && next < buyMinBet(slot.box, table.min)) return cur;
  if (slot.target === "lay" && next < table.min) return cur;
  if (next < unit) return cur;
  return next;
}

function pressSlot(bets: OpenBets, custom: CustomStrategy, table: TableRules, slot: Slot, mult: number, create: boolean) {
  const unit = slotUnit(custom, table, slot);
  const cur = readSlot(bets, slot);
  if (!cur && !create) return;
  writeSlot(bets, slot, Math.max(unit, cur + unit * mult));
}

/** Buy 4 and 10 start at $20. Other buys use the table min. */
export function buyMinBet(box: Box, tableMin: number): number {
  const min = Math.max(1, Math.round(tableMin));
  if (box === 4 || box === 10) return Math.max(20, min);
  return min;
}

/** Table unit a pressed stake should land on. Pass, field, come, and hard ways stay whole dollars. */
export function pressTableUnit(slot: { target: BetKind; box?: Box }): number {
  if (slot.target === "place" && slot.box) return slot.box === 6 || slot.box === 8 ? 6 : 5;
  if (slot.target === "buy") return 5;
  if (slot.target === "lay") return 5;
  return 1;
}

/**
 * Snap a pressed total to a legal table unit.
 * Always round up to the unit, and never land below current plus one unit
 * when an amount is being added. Place 5 $15 + $7 becomes $25.
 */
export function snapPressedTotal(
  slot: { target: BetKind; box?: Box },
  cur: number,
  want: number,
  table: TableRules,
): number {
  const unit = pressTableUnit(slot);
  let next = Math.max(cur, Math.round(want));
  if (unit > 1) {
    next = Math.ceil(want / unit) * unit;
    if (next < cur + unit) next = cur + unit;
  }
  if (slot.target === "buy" && slot.box) next = Math.max(next, buyMinBet(slot.box, table.min));
  if (slot.target === "lay") next = Math.max(next, table.min);
  return Math.max(cur, next);
}

function pressSlotByAmount(
  bets: OpenBets,
  table: TableRules,
  slot: Slot,
  amount: number,
  cash?: number,
): number | undefined {
  const cur = readSlot(bets, slot);
  if (!cur || !(amount > 0)) return cash;
  let want = snapPressedTotal(slot, cur, cur + amount, table);
  const unit = pressTableUnit(slot);
  if (cash != null) {
    while (want > cur && putCost(slot, cur, want, table) > cash) {
      want -= unit > 1 ? unit : 1;
      if (slot.target === "buy" && slot.box && want < buyMinBet(slot.box, table.min)) {
        want = cur;
        break;
      }
    }
    if (want < cur) want = cur;
  }
  if (want > cur) writeSlot(bets, slot, want);
  if (cash == null) return cash;
  return Math.max(0, cash - putCost(slot, cur, readSlot(bets, slot), table));
}

/** Point-on bets in the same order the builder shows: Any point, then If-point blocks. */
export function pointBetsInDisplayOrder(point: StartBet[]): StartBet[] {
  return flattenPointGroups(groupPointBets(point));
}

function shrinkSlot(bets: OpenBets, custom: CustomStrategy, table: TableRules, slot: Slot, toMin: boolean) {
  const unit = slotUnit(custom, table, slot);
  const cur = readSlot(bets, slot);
  if (!cur) return;
  writeSlot(bets, slot, toMin ? unit : Math.max(unit, cur - unit));
}

function numberWasUp(bets: OpenBets, n: number): boolean {
  if (!(BOXES as number[]).includes(n)) return false;
  const box = n as Box;
  return (
    (bets.place[box] ?? 0) > 0 ||
    (bets.buy?.[box] ?? 0) > 0 ||
    (bets.lay?.[box] ?? 0) > 0 ||
    (bets.comeOn?.[box] ?? 0) > 0 ||
    (bets.dcOn?.[box] ?? 0) > 0 ||
    (isHardWay(box) && (bets.hard?.[box] ?? 0) > 0)
  );
}

/** Come-out hit rules fire only for a bet that was already working on that roll. */
function comeoutBetWasWorking(w: StrategyWhen, action: StrategyAction, roll: Roll, before: OpenBets): boolean {
  if (action.target === "field") return (before.field || 0) > 0;
  if (action.target === "pass") return (before.pass || 0) > 0;
  if (action.target === "dont") return (before.dont || 0) > 0;
  const nums = whenNumbers(w);
  const check = nums.length ? nums : [roll.total];
  return check.some((n) => numberWasUp(before, n));
}

function isCountTotal(n: number): n is CountTotal {
  return n === 2 || n === 3 || n === 4 || n === 5 || n === 6 || n === 8 || n === 9 || n === 10 || n === 11 || n === 12;
}

function isPropTotal(n: number): boolean {
  return n === 2 || n === 3 || n === 11 || n === 12;
}

/**
 * Whether a working Live Table bet covers this point-on roll.
 * `bets` must be the layout as it stood before this roll settled.
 * Boxes: Place, Buy, Lay, Come on that number, or a hard-way win.
 * 2, 3, 11, 12: a working Field win, or a Come flat win on 11.
 * Live Table does not track horn or hop bets.
 */
function workingBetCovers(roll: Roll, bets: OpenBets, table: TableRules): boolean {
  const n = roll.total;
  if (BOXES.includes(n as Box)) {
    const box = n as Box;
    const hardWin = isHardWay(box) && (bets.hard?.[box] ?? 0) > 0 && hardRollResult(roll, box) === "win";
    return (
      (bets.place[box] ?? 0) > 0 ||
      (bets.buy?.[box] ?? 0) > 0 ||
      (bets.lay?.[box] ?? 0) > 0 ||
      (bets.comeOn?.[box] ?? 0) > 0 ||
      hardWin
    );
  }
  if (!isPropTotal(n)) return false;
  if ((bets.field || 0) > 0 && fieldPays(n, bets.field, table) > 0) return true;
  if (n === 11 && (bets.come || 0) > 0) return true;
  return false;
}

/** Hits that a hitsCount rule can see. */
function hitsCountFor(n: number, hits: SessionHitCounts, only: HitsCountOnly): number {
  if (!isCountTotal(n)) return 0;
  if (only === "any") return hits.pointHits?.[n] ?? 0;
  return hits.betHits?.[n] ?? 0;
}

function sharedHits(nums: number[], hits: SessionHitCounts, only: HitsCountOnly): number {
  return nums.reduce((sum, n) => sum + hitsCountFor(n, hits, only), 0);
}

function cloneHitMap(hits: SessionHitCounts): SessionHitCounts {
  const next: SessionHitCounts = { ...hits };
  if (hits.pointHits) next.pointHits = { ...hits.pointHits };
  else delete next.pointHits;
  if (hits.betHits) next.betHits = { ...hits.betHits };
  else delete next.betHits;
  if (hits.pressCounts) next.pressCounts = { ...hits.pressCounts };
  else delete next.pressCounts;
  if (!hits.byRule) {
    delete next.byRule;
    return next;
  }
  const byRule: Record<string, RuleHitProgress> = {};
  for (const [id, tally] of Object.entries(hits.byRule)) {
    byRule[id] = {
      total: tally.total,
      each: tally.each ? { ...tally.each } : undefined,
    };
  }
  next.byRule = byRule;
  return next;
}

function resetRuleHits(hits: SessionHitCounts, rule: StrategyRule) {
  if (rule.when.kind !== "hitsCount") return;
  const mode = hitsModeOf(rule.when);
  const nums = whenNumbers(rule.when);
  const only = hitsCountOnlyOf(rule.when);
  const byRule = { ...(hits.byRule ?? {}) };
  if (mode === "total") {
    byRule[rule.id] = { total: sharedHits(nums, hits, only) };
  } else {
    const each: Partial<Record<number, number>> = {};
    for (const n of nums) each[n] = hitsCountFor(n, hits, only);
    byRule[rule.id] = { each };
  }
  hits.byRule = byRule;
}

function matchWhen(
  w: StrategyWhen,
  action: StrategyAction,
  puckBefore: Puck,
  call: RollCall,
  roll: Roll,
  hits: SessionHitCounts,
  before: OpenBets,
  ruleId: string,
): boolean {
  if (w.kind === "comeout") return !puckBefore.on;
  if (w.kind === "pointOn") {
    if (puckBefore.on) return true;
    // A point-scoped rule should land on the roll that establishes a matching point.
    return Boolean(w.onlyOnPoints?.length && call.puck.on);
  }
  if (w.kind === "pointSet") return !puckBefore.on && call.puck.on;
  if (w.kind === "pointMade") return Boolean(call.pointMade);
  if (w.kind === "sevenOut") return Boolean(call.sevenOut);
  if (w.kind === "roll") {
    const nums = whenNumbers(w);
    return nums.length ? nums.includes(roll.total) : roll.total === w.number;
  }
  const hitLike = w.kind === "hit" || w.kind === "hitsCount";
  if (hitLike && !puckBefore.on && !comeoutBetWasWorking(w, action, roll, before)) return false;
  if (w.kind === "hit") {
    const nums = whenNumbers(w);
    if (nums.length) return nums.includes(roll.total);
    return BOXES.includes(roll.total as Box);
  }
  if (w.kind === "hitsCount") {
    const nums = whenNumbers(w);
    if (!nums.length) return false;
    if (!nums.includes(roll.total)) return false;
    const need = w.hits ?? 2;
    const only = hitsCountOnlyOf(w);
    if (hitsModeOf(w) === "total") {
      const spent = hits.byRule?.[ruleId]?.total ?? 0;
      return sharedHits(nums, hits, only) - spent >= need;
    }
    const spent = hits.byRule?.[ruleId]?.each?.[roll.total] ?? 0;
    return hitsCountFor(roll.total, hits, only) - spent >= need;
  }
  if (w.kind === "lose") {
    return betLostOnRoll(w, action, roll, before, puckBefore, call);
  }
  return false;
}

/** True when a working bet named by this lose-rule lost on this roll. */
function betLostOnRoll(
  w: StrategyWhen,
  action: StrategyAction,
  roll: Roll,
  before: OpenBets,
  puckBefore: Puck,
  call: RollCall,
): boolean {
  const nums = whenNumbers(w);
  const total = roll.total;
  const fieldLost =
    (before.field || 0) > 0 && (total === 5 || total === 6 || total === 7 || total === 8);
  const hardLost = HARDWAYS.some(
    (n) => (before.hard?.[n] ?? 0) > 0 && hardRollResult(roll, n) === "lose",
  );
  const boxLost = (n: Box) => {
    const placeBuyCome =
      total === 7 &&
      ((before.place?.[n] ?? 0) > 0 || (before.buy?.[n] ?? 0) > 0 || (before.comeOn?.[n] ?? 0) > 0);
    const layLost = total === n && (before.lay?.[n] ?? 0) > 0;
    const dcLost = total === n && (before.dcOn?.[n] ?? 0) > 0;
    const hardEasy = isHardWay(n) && (before.hard?.[n] ?? 0) > 0 && hardRollResult(roll, n) === "lose";
    return placeBuyCome || layLost || dcLost || hardEasy;
  };
  const comeFlatLost =
    (before.come || 0) > 0 && (total === 2 || total === 3 || total === 12);
  const dcFlatLost = (before.dc || 0) > 0 && (total === 7 || total === 11);
  const passLost =
    (before.pass || 0) > 0 &&
    ((!puckBefore.on && (total === 2 || total === 3 || total === 12)) || Boolean(call.sevenOut));
  const dontLost =
    (before.dont || 0) > 0 && ((!puckBefore.on && (total === 7 || total === 11)) || Boolean(call.pointMade));

  if (nums.length) {
    return nums.some((n) => {
      if (BOXES.includes(n as Box) && boxLost(n as Box)) return true;
      if (n === total && fieldLost) return true;
      if (n === total && comeFlatLost) return true;
      return false;
    });
  }

  if (action.target === "field") return fieldLost;
  if (action.target === "hard") return hardLost;
  if (action.target === "come") return comeFlatLost || (total === 7 && BOXES.some((n) => (before.comeOn?.[n] ?? 0) > 0));
  if (action.target === "dc") return dcFlatLost || BOXES.some((n) => total === n && (before.dcOn?.[n] ?? 0) > 0);
  if (action.target === "lay") return BOXES.some((n) => total === n && (before.lay?.[n] ?? 0) > 0);
  if (action.target === "place") {
    return total === 7 && BOXES.some((n) => (before.place?.[n] ?? 0) > 0);
  }
  if (action.target === "buy") {
    return total === 7 && BOXES.some((n) => (before.buy?.[n] ?? 0) > 0);
  }
  if (action.target === "pass") return passLost;
  if (action.target === "dont") return dontLost;
  return (
    fieldLost ||
    hardLost ||
    comeFlatLost ||
    dcFlatLost ||
    passLost ||
    dontLost ||
    BOXES.some((n) => boxLost(n))
  );
}

function pairAmountFor(action: StrategyAction, point: Box): number {
  const amounts = cleanAmountsByPair(action.amountsByPair);
  const named = amounts?.[oddsPairFor(point)];
  return named && named > 0 ? named : 0;
}

/** Named Odds on the point amount, or undefined when that pair is blank. 0 is a real amount. */
function pointOddsAmountFor(action: StrategyAction, point: Box): number | undefined {
  const amounts = cleanPointOddsAmounts(action.amountsByPair);
  const named = amounts?.[oddsPairFor(point)];
  return named == null ? undefined : named;
}

/** Set or add Pass / Don't Pass odds for the current point pair. */
function applyPointOdds(
  a: StrategyAction,
  bets: OpenBets,
  table: TableRules,
  puckOn: boolean,
  point: Box | undefined,
  cash?: number,
) {
  if (!puckOn || point == null) return;
  const named = pointOddsAmountFor(a, point);
  if (named == null) return;
  const laying = lineSideOf(a) === "dontPass";
  const flat = laying ? bets.dont || 0 : bets.pass || 0;
  if (!(flat > 0)) return;
  const cur = laying ? bets.dontOdds || 0 : bets.passOdds || 0;
  if (oddsAdjustOf(a) === "set" && named === 0) {
    if (laying) {
      bets.dontOdds = 0;
      bets.dontOddsHeldOff = true;
    } else {
      bets.passOdds = 0;
      bets.passOddsHeldOff = true;
    }
    return;
  }
  if (!(named > 0)) return;
  const max = maxOddsAmount(flat, point, table, laying);
  let want = oddsAdjustOf(a) === "add" ? cur + named : named;
  want = Math.min(Math.max(0, Math.round(want)), max);
  if (cash != null && want > cur) {
    want = Math.min(want, cur + Math.max(0, Math.floor(cash)));
  }
  if (laying) {
    bets.dontOdds = want;
    if (want > 0) delete bets.dontOddsHeldOff;
  } else {
    bets.passOdds = want;
    if (want > 0) delete bets.passOddsHeldOff;
  }
}

/** Place or Buy the current point. Raises or creates; never lowers a larger bet. */
function applyBetPoint(
  a: StrategyAction,
  bets: OpenBets,
  table: TableRules,
  puckOn: boolean,
  point: Box | undefined,
  cash?: number,
) {
  if (!puckOn || point == null) return;
  const named = pairAmountFor(a, point);
  if (!named) return;
  const kind = pointBetKindOf(a);
  const slot: Slot = { target: kind, box: point };
  const cur = readSlot(bets, slot);
  if (named <= cur) return;
  let unit = named;
  if (cash != null) unit = affordablePut(slot, cur, unit, table, cash);
  if (unit > cur) writeSlot(bets, slot, unit);
}

function pressUsesAmount(a: StrategyAction): boolean {
  if (a.kind !== "press") return false;
  if (a.pressAmountsByNumber != null) return true;
  return Boolean(a.pressAmount && a.pressAmount > 0);
}

/** Dollars this Press adds to one slot. Per-number amounts win when that map is set. */
function pressAddAmount(a: StrategyAction, slot: Slot): number {
  if (a.pressAmountsByNumber != null) {
    if (slot.target === "hard" || !slot.box) {
      return a.pressAmount && a.pressAmount > 0 ? Math.round(a.pressAmount) : 0;
    }
    const named = a.pressAmountsByNumber[slot.box];
    return named && named > 0 ? named : 0;
  }
  return a.pressAmount && a.pressAmount > 0 ? Math.round(a.pressAmount) : 0;
}

function betsFingerprint(bets: OpenBets): string {
  return JSON.stringify(bets);
}

function pressRaisedBet(before: string, after: OpenBets): boolean {
  return before !== betsFingerprint(after);
}

function pressCountKey(ruleId: string, index: number): string {
  return `${ruleId}#${index}`;
}

function pressLimitReached(
  hits: SessionHitCounts,
  ruleId: string,
  index: number,
  action: StrategyAction,
): boolean {
  const limit = cleanPressTimes(action.pressTimes);
  if (!limit || action.kind !== "press") return false;
  return (hits.pressCounts?.[pressCountKey(ruleId, index)] ?? 0) >= limit;
}

function bumpPressCount(
  hits: SessionHitCounts,
  ruleId: string,
  index: number,
  action: StrategyAction,
) {
  if (action.kind !== "press" || !cleanPressTimes(action.pressTimes)) return;
  const key = pressCountKey(ruleId, index);
  hits.pressCounts = { ...(hits.pressCounts ?? {}) };
  hits.pressCounts[key] = (hits.pressCounts[key] ?? 0) + 1;
}

function applyAction(
  a: StrategyAction,
  bets: OpenBets,
  table: TableRules,
  hitBox: Box | null,
  custom: CustomStrategy,
  puckOn: boolean,
  roll: Roll,
  whenKind: StrategyWhen["kind"],
  point?: Box,
  cash?: number,
) {
  if (a.kind === "sameBet" || a.kind === "off" || a.kind === "working") return;
  if (a.kind === "pointOdds") {
    applyPointOdds(a, bets, table, puckOn, point, cash);
    return;
  }
  if (a.kind === "betPoint") {
    applyBetPoint(a, bets, table, puckOn, point, cash);
    return;
  }
  if (a.kind === "reset") {
    const fresh = seedFromPlan(custom, table, puckOn, point);
    bets.pass = fresh.pass;
    bets.dont = fresh.dont;
    bets.field = fresh.field;
    bets.place = fresh.place;
    bets.buy = fresh.buy;
    bets.lay = fresh.lay;
    bets.hard = { ...(fresh.hard ?? {}) };
    bets.come = fresh.come ?? 0;
    bets.dc = fresh.dc ?? 0;
    bets.passOdds = puckOn ? bets.passOdds : 0;
    bets.dontOdds = puckOn ? bets.dontOdds : 0;
    return;
  }
  const slots = slotsForAction(a, bets, roll, hitBox, whenKind === "hit" || whenKind === "hitsCount");
  if (a.kind === "takeDown") {
    if (a.target === "all") {
      bets.pass = 0;
      bets.passOdds = 0;
      bets.dont = 0;
      bets.dontOdds = 0;
      delete bets.passOddsHeldOff;
      delete bets.dontOddsHeldOff;
      bets.field = 0;
      bets.place = {};
      bets.buy = {};
      bets.lay = {};
      bets.hard = {};
      bets.come = 0;
      bets.comeOn = {};
      bets.comeOddsOn = {};
      bets.dc = 0;
      bets.dcOn = {};
      bets.dcOddsOn = {};
      return;
    }
    for (const slot of slots) writeSlot(bets, slot, 0);
    return;
  }
  if (a.kind === "putUp") {
    let left = cash;
    const specs = putUpBetsFromAction(a);
    const jobs: { slot: Slot; dollars?: number }[] = [];
    if (specs.length) {
      for (const spec of specs) {
        const slot = slotFromPutUpBet(spec);
        if (slot) jobs.push({ slot, dollars: spec.dollars });
        else if (putUpTargetOf(spec) === "this" || putUpTargetOf(spec) === "all") {
          for (const extra of slotsForAction(
            { ...a, target: putUpTargetOf(spec)!, bets: undefined },
            bets,
            roll,
            hitBox,
            whenKind === "hit" || whenKind === "hitsCount",
          )) {
            jobs.push({ slot: extra, dollars: spec.dollars ?? a.dollars });
          }
        }
      }
    } else if (!Array.isArray(a.bets)) {
      for (const slot of slots) jobs.push({ slot, dollars: a.dollars });
    }
    const useActionDollars = !Array.isArray(a.bets);
    for (const job of jobs) {
      let unit =
        job.dollars && job.dollars > 0
          ? Math.round(job.dollars)
          : useActionDollars && a.dollars && a.dollars > 0
            ? Math.round(a.dollars)
            : slotUnit(custom, table, job.slot) * (a.units ?? 1);
      const cur = readSlot(bets, job.slot);
      if (left != null && unit > cur) {
        unit = affordablePut(job.slot, cur, unit, table, left);
        left = Math.max(0, left - putCost(job.slot, cur, unit, table));
      }
      if (unit > 0) writeSlot(bets, job.slot, unit);
    }
    return;
  }
  if (a.kind === "press" && pressUsesAmount(a)) {
    let left = cash;
    for (const slot of slots) {
      const amount = pressAddAmount(a, slot);
      if (amount && amount > 0) left = pressSlotByAmount(bets, table, slot, amount, left);
    }
    return;
  }
  if (a.kind === "press" || a.kind === "powerPress") {
    for (const slot of slots) pressSlot(bets, custom, table, slot, a.kind === "powerPress" ? 2 : 1, false);
    return;
  }
  if (a.kind === "regress") {
    for (const slot of slots) shrinkSlot(bets, custom, table, slot, true);
    return;
  }
  if (a.kind === "decrease") {
    for (const slot of slots) shrinkSlot(bets, custom, table, slot, false);
  }
}

export type HitMap = SessionHitCounts;

function planBets(m: CustomStrategy): StartBet[] {
  return [...m.comeout, ...m.point];
}

function planCome(m: CustomStrategy): StartBet | undefined {
  return planBets(m).find((b) => b.kind === "come");
}

function planDc(m: CustomStrategy): StartBet | undefined {
  return planBets(m).find((b) => b.kind === "dc");
}

/** Three Point Molly keeps pass plus two come points, then stops betting come. */
function comePointLimit(m: CustomStrategy): number | null {
  const text = `${m.name} ${(m.instructions ?? []).join(" ")}`.toLowerCase();
  if (/\b(?:3|three)[-\s]?point\s+molly\b|\bmolly\b/.test(text)) return 2;
  return null;
}

function comePoints(bets: OpenBets): number {
  return BOXES.reduce((n, box) => n + ((bets.comeOn?.[box] ?? 0) > 0 ? 1 : 0), 0);
}

/**
 * Pass and Don't Pass odds follow the custom plan while the point is on.
 * A line with odds off does not take plan odds, and it also leaves odds
 * already on the layout. A rule may have put those odds up on an earlier roll.
 */
function maintainLineOdds(
  next: OpenBets,
  m: CustomStrategy,
  table: TableRules,
  point: Box,
  cash?: number,
) {
  let left = cash;
  const passBet = planBet(m, "pass") ?? (next.pass ? { odds: true, kind: "pass" as const } : undefined);
  if (next.pass) {
    if (passBet?.odds && !(next.passOdds > 0) && !next.passOddsHeldOff) {
      next.passOdds = oddsStake(passBet, next.pass, point, table, left);
      if (left != null) left = Math.max(0, left - next.passOdds);
    }
  } else {
    next.passOdds = 0;
    delete next.passOddsHeldOff;
  }
  const dontBet = planBet(m, "dont") ?? (next.dont ? { odds: true, kind: "dont" as const } : undefined);
  if (next.dont) {
    if (dontBet?.odds && !(next.dontOdds > 0) && !next.dontOddsHeldOff) {
      next.dontOdds = oddsStake(dontBet, next.dont, point, table, left);
      if (left != null) left = Math.max(0, left - next.dontOdds);
    }
  } else {
    next.dontOdds = 0;
    delete next.dontOddsHeldOff;
  }
  return left;
}

/** Keep one come flat in the come area while the point is on. Odds follow a come point. */
function maintainCome(next: OpenBets, m: CustomStrategy, table: TableRules, puck: Puck, cash?: number) {
  const come = planCome(m);
  if (!come) return cash;
  if (!pointFilterAllows(come.onPoints, puck)) {
    next.come = 0;
    return cash;
  }
  let left = cash;
  if (come.odds) {
    for (const box of BOXES) {
      const flat = next.comeOn?.[box] ?? 0;
      if (flat > 0 && !(next.comeOddsOn?.[box] ?? 0)) {
        const stake = oddsStake(come, flat, box, table, left);
        if (stake) next.comeOddsOn[box] = stake;
        else delete next.comeOddsOn[box];
        if (left != null) left = Math.max(0, left - stake);
      }
    }
  } else {
    next.comeOddsOn = {};
  }
  const limit = comePointLimit(m);
  if (limit != null && comePoints(next) >= limit) {
    next.come = 0;
    return left;
  }
  if (!next.come) next.come = betAmount(come, table);
  return left;
}

/** Keep one Don't Come flat in the Don't Come box while the point is on. */
function maintainDc(next: OpenBets, m: CustomStrategy, table: TableRules, puck: Puck, cash?: number) {
  const dc = planDc(m);
  if (!dc) return cash;
  if (!pointFilterAllows(dc.onPoints, puck)) {
    next.dc = 0;
    return cash;
  }
  let left = cash;
  if (dc.odds) {
    for (const box of BOXES) {
      const flat = next.dcOn?.[box] ?? 0;
      if (flat > 0 && !(next.dcOddsOn?.[box] ?? 0)) {
        const stake = oddsStake({ ...dc, kind: "dont" }, flat, box, table, left);
        if (stake) {
          next.dcOddsOn = next.dcOddsOn ?? {};
          next.dcOddsOn[box] = stake;
        } else if (next.dcOddsOn) {
          delete next.dcOddsOn[box];
        }
        if (left != null) left = Math.max(0, left - stake);
      }
    }
  }
  if (!next.dc) {
    let amt = betAmount(dc, table);
    const slot: Slot = { target: "dc" };
    if (left != null) amt = affordablePut(slot, 0, amt, table, left);
    if (amt > 0) {
      next.dc = amt;
      if (left != null) left = Math.max(0, left - putCost(slot, 0, amt, table));
    }
  }
  return left;
}

/** An easy way takes the hardway down. The plan puts that bet back for the next roll. */
function restoreHard(next: OpenBets, m: CustomStrategy, table: TableRules, roll: Roll, puck: Puck) {
  for (const b of planBets(m)) {
    if (b.kind !== "hard" || !isHardWay(b.number)) continue;
    if (!pointFilterAllows(b.onPoints, puck)) continue;
    if ((next.hard?.[b.number] ?? 0) > 0) continue;
    if (hardRollResult(roll, b.number) !== "lose") continue;
    if (roll.total !== b.number) continue;
    next.hard = next.hard ?? {};
    next.hard[b.number] = betAmount(b, table);
  }
}

export function afterRoll(
  custom: CustomStrategy,
  table: TableRules,
  bets: OpenBets,
  puckBefore: Puck,
  call: RollCall,
  roll: Roll,
  hits: HitMap,
  cash?: number,
  /** Layout before this roll settled. Bet-mode hits use this, because settle moves or removes Come and Lay. */
  beforeSettle?: OpenBets,
): { bets: OpenBets; hits: HitMap } {
  const m = migrateCustom(custom);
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
  const nextHits: HitMap = cloneHitMap(hits);
  const box = roll.total as Box;
  const isBox = BOXES.includes(box);

  const workingBefore = beforeSettle ?? bets;
  const pocketStart: OpenBets = {
    ...next,
    place: { ...next.place },
    buy: { ...next.buy },
    lay: { ...next.lay },
    comeOn: { ...next.comeOn },
    comeOddsOn: { ...next.comeOddsOn },
    dcOn: { ...(next.dcOn ?? {}) },
    dcOddsOn: { ...(next.dcOddsOn ?? {}) },
    hard: { ...(next.hard ?? {}) },
  };

  if (puckBefore.on && isBox) {
    const hardDecision = isHardWay(box) ? hardRollResult(roll, box) : "stay";
    const up =
      (next.place[box] ?? 0) > 0 ||
      (next.buy?.[box] ?? 0) > 0 ||
      (next.lay?.[box] ?? 0) > 0 ||
      (next.comeOn?.[box] ?? 0) > 0 ||
      (isHardWay(box) && (next.hard?.[box] ?? 0) > 0 && hardDecision === "win");
    if (up) nextHits[box] = (nextHits[box] ?? 0) + 1;
  }

  if (puckBefore.on && isCountTotal(roll.total)) {
    nextHits.pointHits = { ...(nextHits.pointHits ?? {}) };
    nextHits.pointHits[roll.total] = (nextHits.pointHits[roll.total] ?? 0) + 1;
    if (workingBetCovers(roll, workingBefore, table)) {
      nextHits.betHits = { ...(nextHits.betHits ?? {}) };
      nextHits.betHits[roll.total] = (nextHits.betHits[roll.total] ?? 0) + 1;
    }
  }

  // Come-out and line bets sit at the top of the builder, so they go up first.
  let left = cash;
  const comeoutLines = m.comeout.filter((b) => b.kind === "pass" || b.kind === "dont");
  const comeoutExtras = m.comeout.filter((b) => b.kind !== "pass" && b.kind !== "dont");
  if (!puckBefore.on) {
    applyStartList(next, comeoutLines, table, call.puck.on, call.puck.on ? call.puck.point : undefined, left);
    left = pocketAfter(cash, pocketStart, next, table);
  }

  if (!puckBefore.on && call.puck.on) {
    // Line odds belong to the come-out line bet, so they follow that line and precede come-out extras.
    maintainLineOdds(next, m, table, call.puck.point, left);
    left = pocketAfter(cash, pocketStart, next, table);
    applyStartList(next, comeoutExtras, table, true, call.puck.point, left);
    left = pocketAfter(cash, pocketStart, next, table);
    applyStartList(next, pointBetsInDisplayOrder(m.point), table, true, call.puck.point, left);
    left = pocketAfter(cash, pocketStart, next, table);
  } else if (!puckBefore.on) {
    applyStartList(next, comeoutExtras, table, false, undefined, left);
    left = pocketAfter(cash, pocketStart, next, table);
  } else if (call.puck.on) {
    maintainLineOdds(next, m, table, call.puck.point, left);
    left = pocketAfter(cash, pocketStart, next, table);
  }

  if (call.puck.on) {
    maintainCome(next, m, table, call.puck, left);
    left = maintainDc(next, m, table, call.puck, left) ?? left;
    restoreHard(next, m, table, roll, call.puck);
    left = pocketAfter(cash, pocketStart, next, table);
  }

  const matchBefore = workingBefore;
  const pointJustSet = !puckBefore.on && call.puck.on;
  let activeStep = nextHits.activeStep && nextHits.activeStep >= 1 ? nextHits.activeStep : 1;
  if (nextHits.stepWait) delete nextHits.stepWait;

  const runStep = (step: number, opts?: { skipSevenOut?: boolean }) => {
    let fired = false;
    for (const rule of m.rules) {
      if (ruleStepOf(rule) !== step) continue;
      if (opts?.skipSevenOut && rule.when.kind === "sevenOut") continue;
      if (!matchWhen(rule.when, rule.action, puckBefore, call, roll, nextHits, matchBefore, rule.id)) continue;
      if (!pointFilterAllows(rule.when.onlyOnPoints, puckInForce(puckBefore, call))) continue;
      ruleActions(rule).forEach((action, index) => {
        if (pressLimitReached(nextHits, rule.id, index, action)) return;
        const beforePress = betsFingerprint(next);
        applyAction(
          action,
          next,
          table,
          isBox ? box : null,
          m,
          call.puck.on,
          roll,
          rule.when.kind,
          call.puck.on ? call.puck.point : puckBefore.on ? puckBefore.point : undefined,
          left,
        );
        if (action.kind !== "press" || pressRaisedBet(beforePress, next)) {
          bumpPressCount(nextHits, rule.id, index, action);
        }
        left = pocketAfter(cash, pocketStart, next, table);
      });
      resetRuleHits(nextHits, rule);
      fired = true;
    }
    return fired;
  };

  const snapshotStep = (step: number) => {
    for (const rule of m.rules) {
      if (ruleStepOf(rule) === step) resetRuleHits(nextHits, rule);
    }
  };

  // A session that opens with the point already on skips the come-out and starts follow-ups.
  if (puckBefore.on && activeStep < 3) {
    activeStep = 3;
    snapshotStep(activeStep);
  }

  if (!puckBefore.on) runStep(1);

  const firstFollowUpAdvance = pointJustSet && activeStep < 3;
  if (pointJustSet) {
    runStep(2);
    if (activeStep < 3) {
      activeStep = 3;
      snapshotStep(activeStep);
    }
  }

  if (call.sevenOut) {
    if (activeStep >= 3) runStep(activeStep, { skipSevenOut: true });
    for (const rule of m.rules) {
      if (rule.when.kind !== "sevenOut") continue;
      if (!matchWhen(rule.when, rule.action, puckBefore, call, roll, nextHits, matchBefore, rule.id)) continue;
      if (!pointFilterAllows(rule.when.onlyOnPoints, puckInForce(puckBefore, call))) continue;
      ruleActions(rule).forEach((action, index) => {
        if (pressLimitReached(nextHits, rule.id, index, action)) return;
        const beforePress = betsFingerprint(next);
        applyAction(
          action,
          next,
          table,
          isBox ? box : null,
          m,
          call.puck.on,
          roll,
          rule.when.kind,
          puckBefore.on ? puckBefore.point : undefined,
          left,
        );
        if (action.kind !== "press" || pressRaisedBet(beforePress, next)) {
          bumpPressCount(nextHits, rule.id, index, action);
        }
        left = pocketAfter(cash, pocketStart, next, table);
      });
    }
    return {
      bets: seedFromPlan(m, table, false),
      hits: {},
    };
  }

  if (activeStep >= 3 && !firstFollowUpAdvance) {
    const last = lastStrategyStep(m.rules);
    while (activeStep < last && !rulesInStep(m.rules, activeStep).length) {
      activeStep += 1;
      snapshotStep(activeStep);
    }
    const fired = runStep(activeStep);
    if (fired && activeStep < last) {
      activeStep += 1;
      snapshotStep(activeStep);
    }
  }

  if (pointJustSet || (hits.activeStep ?? 1) >= 3 || activeStep >= 3) {
    nextHits.activeStep = Math.max(activeStep, 3);
  } else {
    nextHits.activeStep = 1;
    delete nextHits.pressCounts;
  }

  if (!call.puck.on) {
    next.come = 0;
    next.comeOddsOn = {};
    next.dc = 0;
  }

  return { bets: next, hits: nextHits };
}

/** Triggers offered for new If / when rules. */
export const WHEN_OPTIONS: { id: WhenKind; label: string }[] = [
  { id: "hit", label: "If a number hits" },
  { id: "hitsCount", label: "If it hits this many times" },
  { id: "lose", label: "If a bet loses" },
  { id: "roll", label: "If the roll is" },
  { id: "sevenOut", label: "On seven-out" },
];

/** Kept so a saved strategy that still has one of these can be shown, not offered for new rules. */
export const LEGACY_WHEN_OPTIONS: { id: WhenKind; label: string }[] = [
  { id: "comeout", label: "On come out" },
  { id: "pointSet", label: "When the point is set" },
  { id: "pointOn", label: "While the point is on" },
  { id: "pointMade", label: "When the point is made" },
];

/** Actions the engine actually runs. Same bet, mark off, and mark working are not offered. */
export const ACTION_OPTIONS: { id: ActionKind; label: string }[] = [
  { id: "press", label: "Press" },
  { id: "powerPress", label: "Power press" },
  { id: "decrease", label: "Decrease" },
  { id: "regress", label: "Regress to min" },
  { id: "takeDown", label: "Take down" },
  { id: "putUp", label: "Put up" },
  { id: "pointOdds", label: "Odds on the point" },
  { id: "betPoint", label: "Bet the point number" },
  { id: "reset", label: "Reset to starting bets" },
];

/** Kept so a saved strategy that still has one of these can be shown, not offered for new rules. */
export const LEGACY_ACTION_OPTIONS: { id: ActionKind; label: string }[] = [
  { id: "sameBet", label: "Same bet / collect" },
  { id: "off", label: "Mark off" },
  { id: "working", label: "Mark working" },
];
