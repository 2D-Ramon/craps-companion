import type {
  ActionKind,
  BetKind,
  Box,
  LineSide,
  OddsByPoint,
  OddsPair,
  OddsAdjust,
  PointBetKind,
  PutUpBetSpec,
  StrategyAction,
  StrategyRule,
} from "./types";

export const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
export const HARD_BOXES: Box[] = [4, 6, 8, 10];

export const PUT_UP_QUICK: { id: BetKind; label: string }[] = [
  { id: "place", label: "Place" },
  { id: "buy", label: "Buy" },
  { id: "lay", label: "Lay" },
  { id: "field", label: "Field" },
  { id: "come", label: "Come" },
  { id: "dc", label: "Don't Come" },
  { id: "hard", label: "Hard ways" },
];

export const EMPTY_PUT_UP_WARNING = "Add at least one bet to this Put up rule";
export const EMPTY_PUT_UP_SAVE_ERROR = "Add at least one bet to every Put up rule.";
export const EMPTY_NUMBERS_WARNING = "Pick at least one number";
export const EMPTY_NUMBERS_SAVE_ERROR =
  "Pick at least one number for every numbered bet target.";
export const EMPTY_PAIR_AMOUNTS_WARNING = "Enter at least one amount for 4/10, 5/9, or 6/8";
export const EMPTY_PAIR_AMOUNTS_SAVE_ERROR =
  "Enter at least one amount on every Odds on the point or Bet the point number rule.";
export const ADD_ODDS_ZERO_WARNING = "$0 only works with Set odds to";
export const ADD_ODDS_ZERO_SAVE_ERROR = "$0 only works with Set odds to on every Add odds rule.";
export const EMPTY_PRESS_AMOUNT_WARNING = "Enter how much to press";
export const EMPTY_PRESS_AMOUNT_SAVE_ERROR = "Enter how much to press on every new Press rule.";
export const EMPTY_PRESS_NUMBER_WARNING = "Enter how much to press on every shown number";
export const EMPTY_PRESS_NUMBER_SAVE_ERROR =
  "Enter how much to press on every shown number of every new Press rule.";

export const ODDS_PAIR_KEYS: OddsPair[] = ["4/10", "5/9", "6/8"];

const BET_KINDS: BetKind[] = ["pass", "dont", "field", "place", "buy", "lay", "come", "dc", "hard"];

export function isBox(n: unknown): n is Box {
  return n === 4 || n === 5 || n === 6 || n === 8 || n === 9 || n === 10;
}

export function isHardBox(n: unknown): n is 4 | 6 | 8 | 10 {
  return n === 4 || n === 6 || n === 8 || n === 10;
}

export function isNumberedTarget(
  target: StrategyAction["target"] | undefined,
): target is "place" | "buy" | "lay" | "hard" {
  return target === "place" || target === "buy" || target === "lay" || target === "hard";
}

export function numbersForTarget(target: StrategyAction["target"] | undefined): Box[] {
  if (target === "hard") return [...HARD_BOXES];
  if (target === "place" || target === "buy" || target === "lay") return [...BOXES];
  return [];
}

export function actionBoxes(action: Pick<StrategyAction, "number" | "numbers">): Box[] {
  const raw = action.numbers?.length ? action.numbers : action.number != null ? [action.number] : [];
  return BOXES.filter((n) => raw.map(Number).includes(n));
}

function betKindOf(raw: unknown): BetKind | "this" | "all" | undefined {
  if (raw === "this" || raw === "all") return raw;
  if (typeof raw === "string" && (BET_KINDS as string[]).includes(raw)) return raw as BetKind;
  return undefined;
}

export function putUpTargetOf(spec: PutUpBetSpec | undefined): BetKind | "this" | "all" | undefined {
  if (!spec) return undefined;
  return betKindOf(spec.target) ?? betKindOf(spec.kind);
}

function cleanDollars(raw: unknown): number | undefined {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n);
}

export function isPointDoKind(kind: ActionKind | undefined): kind is "pointOdds" | "betPoint" {
  return kind === "pointOdds" || kind === "betPoint";
}

export function lineSideOf(action: Pick<StrategyAction, "lineSide" | "target">): LineSide {
  if (action.lineSide === "dontPass" || action.target === "dont") return "dontPass";
  return "pass";
}

export function pointBetKindOf(action: Pick<StrategyAction, "pointBetKind" | "target">): PointBetKind {
  if (action.pointBetKind === "buy" || action.target === "buy") return "buy";
  return "place";
}

export function oddsAdjustOf(action: Pick<StrategyAction, "oddsAdjust">): OddsAdjust {
  return action.oddsAdjust === "add" ? "add" : "set";
}

/** Keep only real pair amounts. Missing or 0 stays empty so that pair does nothing. */
export function cleanAmountsByPair(raw: unknown): OddsByPoint | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const src = raw as Record<string, unknown>;
  const next: OddsByPoint = {};
  for (const key of ODDS_PAIR_KEYS) {
    const n = Number(src[key]);
    if (Number.isFinite(n) && n > 0) next[key] = Math.round(n);
  }
  return next;
}

/**
 * Keep Odds on the point pair amounts, including an explicit 0.
 * A missing, blank, or non-numeric pair stays out so blank and 0 remain distinct.
 */
export function cleanPointOddsAmounts(raw: unknown): OddsByPoint | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const src = raw as Record<string, unknown>;
  const next: OddsByPoint = {};
  for (const key of ODDS_PAIR_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    const value = src[key];
    if (value == null || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) next[key] = Math.round(n);
  }
  return next;
}

export function pairAmountsMissing(action: StrategyAction): boolean {
  if (!isPointDoKind(action.kind)) return false;
  if (action.kind === "pointOdds" && oddsAdjustOf(action) === "set") {
    const amounts = cleanPointOddsAmounts(action.amountsByPair);
    return !amounts || ODDS_PAIR_KEYS.every((key) => amounts[key] == null);
  }
  const amounts = cleanAmountsByPair(action.amountsByPair);
  return !amounts || ODDS_PAIR_KEYS.every((key) => !(amounts[key] && amounts[key]! > 0));
}

/** Add odds cannot use $0. That take-down belongs to Set odds to. */
export function addOddsZeroInvalid(action: StrategyAction): boolean {
  if (action.kind !== "pointOdds" || oddsAdjustOf(action) !== "add") return false;
  const amounts = cleanPointOddsAmounts(action.amountsByPair);
  return Boolean(amounts && ODDS_PAIR_KEYS.some((key) => amounts[key] === 0));
}

export function pairAmountsLabel(
  amounts: OddsByPoint | undefined,
  opts?: { zeroMeansDown?: boolean },
): string {
  if (opts?.zeroMeansDown) {
    const clean = cleanPointOddsAmounts(amounts) ?? {};
    return ODDS_PAIR_KEYS.filter((key) => clean[key] != null)
      .map((key) => (clean[key] === 0 ? `${key} take down` : `${key} $${clean[key]}`))
      .join(", ");
  }
  const clean = cleanAmountsByPair(amounts) ?? {};
  return ODDS_PAIR_KEYS.filter((key) => (clean[key] ?? 0) > 0)
    .map((key) => `${key} $${clean[key]}`)
    .join(", ");
}

export function defaultPointOddsAction(
  extra: Partial<StrategyAction> = {},
): StrategyAction {
  const lineSide = extra.lineSide === "dontPass" ? "dontPass" : "pass";
  const action: StrategyAction = {
    kind: "pointOdds",
    target: lineSide === "dontPass" ? "dont" : "pass",
    lineSide,
    amountsByPair: cleanPointOddsAmounts(extra.amountsByPair) ?? {},
    oddsAdjust: extra.oddsAdjust === "add" ? "add" : "set",
  };
  return action;
}

export function defaultBetPointAction(
  extra: Partial<StrategyAction> = {},
): StrategyAction {
  const pointBetKind = extra.pointBetKind === "buy" ? "buy" : "place";
  return {
    kind: "betPoint",
    target: pointBetKind,
    pointBetKind,
    amountsByPair: cleanAmountsByPair(extra.amountsByPair) ?? {},
  };
}

function slotKey(target: string, number?: Box): string {
  return number != null ? `${target}-${number}` : target;
}

/** Drop junk, keep first of each (target, number) slot. */
export function cleanPutUpBets(raw: unknown): PutUpBetSpec[] {
  if (!Array.isArray(raw)) return [];
  const out: PutUpBetSpec[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const spec = item as PutUpBetSpec;
    const target = putUpTargetOf(spec);
    if (!target) continue;
    let number: Box | undefined;
    if (isNumberedTarget(target)) {
      if (!isBox(spec.number)) continue;
      if (target === "hard" && !isHardBox(spec.number)) continue;
      number = spec.number;
    } else if ((target === "come" || target === "dc") && isBox(spec.number)) {
      number = spec.number;
    }
    const key = slotKey(target, number);
    if (seen.has(key)) continue;
    seen.add(key);
    const next: PutUpBetSpec = { target };
    if (number != null) next.number = number;
    const dollars = cleanDollars(spec.dollars);
    if (dollars) next.dollars = dollars;
    out.push(next);
  }
  return out;
}

function specFromLegacy(
  target: StrategyAction["target"],
  number: Box | undefined,
  dollars: number | undefined,
): PutUpBetSpec | null {
  if (isNumberedTarget(target)) {
    if (!isBox(number)) return null;
    if (target === "hard" && !isHardBox(number)) return null;
    const spec: PutUpBetSpec = { target, number };
    if (dollars) spec.dollars = dollars;
    return spec;
  }
  if (target === "come" || target === "dc" || target === "field" || target === "pass" || target === "dont" || target === "this" || target === "all") {
    const spec: PutUpBetSpec = { target };
    if ((target === "come" || target === "dc") && isBox(number)) spec.number = number;
    if (dollars) spec.dollars = dollars;
    return spec;
  }
  return null;
}

/**
 * Bets a Put up rule should place. `bets: []` is empty on purpose.
 * Missing `bets` expands legacy `target` / `number` / `numbers` / `dollars`.
 */
export function putUpBetsFromAction(action: StrategyAction): PutUpBetSpec[] {
  if (action.kind !== "putUp") return [];
  if (Array.isArray(action.bets)) return cleanPutUpBets(action.bets);
  const dollars = cleanDollars(action.dollars);
  if (isNumberedTarget(action.target)) {
    const boxes = actionBoxes(action);
    return boxes
      .map((number) => specFromLegacy(action.target, number, dollars))
      .filter((spec): spec is PutUpBetSpec => spec != null);
  }
  if (action.target === "come" && actionBoxes(action).length) {
    return actionBoxes(action)
      .map((number) => specFromLegacy("come", number, dollars))
      .filter((spec): spec is PutUpBetSpec => spec != null);
  }
  if (action.target === "dc" && actionBoxes(action).length) {
    return actionBoxes(action)
      .map((number) => specFromLegacy("dc", number, dollars))
      .filter((spec): spec is PutUpBetSpec => spec != null);
  }
  const one = specFromLegacy(action.target, action.number, dollars);
  return one ? [one] : [];
}

function sameDollars(bets: PutUpBetSpec[]): boolean {
  const first = bets[0]?.dollars;
  return bets.every((bet) => bet.dollars === first);
}

function sameTarget(bets: PutUpBetSpec[]): boolean {
  const first = putUpTargetOf(bets[0]);
  return bets.every((bet) => putUpTargetOf(bet) === first);
}

/**
 * Write a Put up action. One bet stays on the legacy fields.
 * Same type and amount with several numbers uses `numbers`.
 * Mixed bets use `bets`.
 */
export function actionFromPutUpBets(
  bets: PutUpBetSpec[],
  fallbackTarget: StrategyAction["target"] = "place",
): StrategyAction {
  const clean = cleanPutUpBets(bets);
  if (!clean.length) {
    return { kind: "putUp", target: fallbackTarget, bets: [] };
  }
  if (clean.length === 1) {
    const bet = clean[0]!;
    const target = putUpTargetOf(bet) ?? fallbackTarget;
    const action: StrategyAction = { kind: "putUp", target };
    if (bet.number != null) action.number = bet.number;
    if (bet.dollars) action.dollars = bet.dollars;
    return action;
  }
  if (sameTarget(clean) && sameDollars(clean) && clean.every((bet) => bet.number != null)) {
    const target = putUpTargetOf(clean[0]) ?? fallbackTarget;
    const numbers = BOXES.filter((n) => clean.some((bet) => bet.number === n));
    const action: StrategyAction = {
      kind: "putUp",
      target,
      number: numbers[0],
      numbers,
    };
    if (clean[0]?.dollars) action.dollars = clean[0].dollars;
    return action;
  }
  const first = clean[0]!;
  const action: StrategyAction = {
    kind: "putUp",
    target: putUpTargetOf(first) ?? fallbackTarget,
    bets: clean,
  };
  if (first.number != null) action.number = first.number;
  if (first.dollars) action.dollars = first.dollars;
  return action;
}

export function addPutUpBet(action: StrategyAction, spec: PutUpBetSpec): StrategyAction {
  const current = putUpBetsFromAction(action.kind === "putUp" ? action : { ...action, kind: "putUp" });
  const next = cleanPutUpBets([...current, spec]);
  return actionFromPutUpBets(next, action.target);
}

export function updatePutUpBet(
  action: StrategyAction,
  index: number,
  patch: Partial<PutUpBetSpec>,
): StrategyAction {
  const current = putUpBetsFromAction(action);
  const next = current.map((bet, i) => (i === index ? { ...bet, ...patch } : bet));
  return actionFromPutUpBets(next, action.target);
}

export function removePutUpBet(action: StrategyAction, index: number): StrategyAction {
  const current = putUpBetsFromAction(action).filter((_, i) => i !== index);
  return actionFromPutUpBets(current, action.target);
}

export function putUpBetLabel(spec: PutUpBetSpec): string {
  const target = putUpTargetOf(spec);
  if (target === "this") return "that bet";
  if (target === "all") return "all bets";
  if (target === "pass") return "Pass line";
  if (target === "dont") return "Don't Pass";
  if (target === "field") return "Field";
  if (target === "come") return spec.number != null ? `Come ${spec.number}` : "Come";
  if (target === "dc") return spec.number != null ? `Don't Come ${spec.number}` : "Don't Come";
  if (target === "buy") return `Buy ${spec.number ?? ""}`.trim();
  if (target === "lay") return `Lay ${spec.number ?? ""}`.trim();
  if (target === "hard") return `Hard ${spec.number ?? ""}`.trim();
  if (target === "place") return `Place ${spec.number ?? ""}`.trim();
  return "Bet";
}

export function putUpBetsLabel(bets: PutUpBetSpec[]): string {
  return bets
    .map((bet) => {
      const name = putUpBetLabel(bet);
      return bet.dollars && bet.dollars > 0 ? `${name} $${Math.round(bet.dollars)}` : name;
    })
    .join(", ");
}

export function putUpMissingBets(action: StrategyAction): boolean {
  return action.kind === "putUp" && putUpBetsFromAction(action).length === 0;
}

export function numberedTargetMissingNumbers(action: StrategyAction): boolean {
  if (action.kind === "reset" || action.kind === "putUp" || isPointDoKind(action.kind)) return false;
  if (!isNumberedTarget(action.target)) return false;
  return actionBoxes(action).length === 0;
}

/** Place, Buy, Lay, Number that hit, and All bets take one press amount per box. */
export function usesPerNumberPress(action: Pick<StrategyAction, "kind" | "target">): boolean {
  if (action.kind !== "press") return false;
  return (
    action.target === "place" ||
    action.target === "buy" ||
    action.target === "lay" ||
    action.target === "this" ||
    action.target === "all"
  );
}

/** Number boxes a Press Do should show. Empty when the target uses one amount. */
export function pressAmountBoxes(action: StrategyAction): Box[] {
  if (!usesPerNumberPress(action)) return [];
  if (action.target === "this" || action.target === "all") return [...BOXES];
  return actionBoxes(action);
}

/** Keep only real box amounts. Missing or 0 stays empty so that number is still blank. */
export function cleanPressAmountsByNumber(raw: unknown): Partial<Record<Box, number>> | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const src = raw as Record<string, unknown>;
  const next: Partial<Record<Box, number>> = {};
  for (const n of BOXES) {
    const value = src[n] ?? src[String(n)];
    const amount = Number(value);
    if (Number.isFinite(amount) && amount > 0) next[n] = Math.round(amount);
  }
  return next;
}

export function cleanPressTimes(raw: unknown): number | undefined {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return undefined;
  return Math.round(n);
}

/** Amount shown in a number box. A legacy single pressAmount fills every shown box. */
export function pressAmountForBox(action: StrategyAction, box: Box): number | undefined {
  const named = action.pressAmountsByNumber?.[box];
  if (named && named > 0) return named;
  if (action.pressAmountsByNumber == null && action.pressAmount && action.pressAmount > 0) {
    return action.pressAmount;
  }
  return undefined;
}

export function pressNumberAmountsLabel(action: StrategyAction): string {
  const boxes = pressAmountBoxes(action);
  return boxes
    .map((box) => {
      const amount = pressAmountForBox(action, box);
      return amount && amount > 0 ? `${box} $${amount}` : "";
    })
    .filter(Boolean)
    .join(", ");
}

export function pressTimesLabel(action: StrategyAction): string {
  const times = cleanPressTimes(action.pressTimes);
  if (!times) return "";
  return times === 1 ? "1 time" : `${times} times`;
}

/** Drop amounts for numbers this Press no longer shows. */
export function prunePressAmounts(action: StrategyAction): StrategyAction {
  if (action.kind !== "press") {
    const next = { ...action };
    delete next.pressAmount;
    delete next.pressAmountsByNumber;
    delete next.pressTimes;
    return next;
  }
  const next = { ...action };
  const times = cleanPressTimes(next.pressTimes);
  if (times) next.pressTimes = times;
  else delete next.pressTimes;
  if (!usesPerNumberPress(next)) {
    delete next.pressAmountsByNumber;
    return next;
  }
  const shown = new Set(pressAmountBoxes(next));
  const current = cleanPressAmountsByNumber(next.pressAmountsByNumber) ?? {};
  if (next.pressAmountsByNumber == null && next.pressAmount !== 0) {
    delete next.pressAmountsByNumber;
    return next;
  }
  const kept: Partial<Record<Box, number>> = {};
  for (const box of BOXES) {
    if (!shown.has(box)) continue;
    if (current[box] && current[box]! > 0) kept[box] = current[box];
  }
  next.pressAmountsByNumber = kept;
  if (next.target !== "this" && next.target !== "all") delete next.pressAmount;
  return next;
}

/**
 * New Press actions start blank until the player enters an amount.
 * Missing amount on a saved Press stays a full press.
 */
export function pressAmountMissing(action: StrategyAction): boolean {
  if (action.kind !== "press") return false;
  if (usesPerNumberPress(action)) {
    if (action.pressAmountsByNumber == null && action.pressAmount == null) return false;
    if (action.pressAmountsByNumber == null && action.pressAmount === 0) return true;
    if (action.pressAmountsByNumber == null && action.pressAmount && action.pressAmount > 0) return false;
    const shown = pressAmountBoxes(action);
    if (!shown.length) return action.pressAmountsByNumber != null;
    if (shown.some((box) => !(pressAmountForBox(action, box) && pressAmountForBox(action, box)! > 0))) {
      return true;
    }
    if (
      (action.target === "this" || action.target === "all") &&
      action.pressAmountsByNumber != null &&
      !(action.pressAmount && action.pressAmount > 0)
    ) {
      return true;
    }
    return false;
  }
  return action.pressAmount === 0;
}

export function defaultPressAction(extra: Partial<StrategyAction> = {}): StrategyAction {
  const target = extra.target ?? "place";
  const next: StrategyAction = {
    kind: "press",
    target,
  };
  if (extra.number != null) next.number = extra.number;
  if (extra.numbers?.length) next.numbers = extra.numbers;
  if (extra.pressTimes) next.pressTimes = extra.pressTimes;
  if (usesPerNumberPress(next)) {
    next.pressAmountsByNumber = cleanPressAmountsByNumber(extra.pressAmountsByNumber) ?? {};
    if ((target === "this" || target === "all") && extra.pressAmount != null) {
      next.pressAmount = extra.pressAmount;
    } else if (target === "this" || target === "all") {
      next.pressAmount = 0;
    }
  } else {
    next.pressAmount = extra.pressAmount ?? 0;
  }
  return next;
}

/** Actions this rule runs, in order. Legacy rules keep a single `action`. */
export function ruleActions(rule: StrategyRule): StrategyAction[] {
  if (Array.isArray(rule.actions) && rule.actions.length) return rule.actions;
  return [rule.action];
}

/**
 * Write the Do list. `action` stays `actions[0]` so older readers keep working.
 * A single action drops `actions` so saved single-Do rules stay unchanged.
 */
export function withRuleActions(rule: StrategyRule, actions: StrategyAction[]): StrategyRule {
  const next = actions.length ? actions : [rule.action];
  const out: StrategyRule = { ...rule, action: next[0]! };
  if (next.length > 1) out.actions = next;
  else delete out.actions;
  return out;
}

export function actionDoProblem(action: StrategyAction): string | null {
  if (putUpMissingBets(action)) return EMPTY_PUT_UP_WARNING;
  if (numberedTargetMissingNumbers(action)) return EMPTY_NUMBERS_WARNING;
  if (addOddsZeroInvalid(action)) return ADD_ODDS_ZERO_WARNING;
  if (pairAmountsMissing(action)) return EMPTY_PAIR_AMOUNTS_WARNING;
  if (pressAmountMissing(action)) {
    return usesPerNumberPress(action) ? EMPTY_PRESS_NUMBER_WARNING : EMPTY_PRESS_AMOUNT_WARNING;
  }
  return null;
}

export function ruleDoProblem(rule: StrategyRule): string | null {
  for (const action of ruleActions(rule)) {
    const problem = actionDoProblem(action);
    if (problem) return problem;
  }
  return null;
}

export function rulesSaveError(rules: StrategyRule[]): string | null {
  if (rules.some((rule) => ruleActions(rule).some((action) => putUpMissingBets(action)))) {
    return EMPTY_PUT_UP_SAVE_ERROR;
  }
  if (rules.some((rule) => ruleActions(rule).some((action) => numberedTargetMissingNumbers(action)))) {
    return EMPTY_NUMBERS_SAVE_ERROR;
  }
  if (rules.some((rule) => ruleActions(rule).some((action) => addOddsZeroInvalid(action)))) {
    return ADD_ODDS_ZERO_SAVE_ERROR;
  }
  if (rules.some((rule) => ruleActions(rule).some((action) => pairAmountsMissing(action)))) {
    return EMPTY_PAIR_AMOUNTS_SAVE_ERROR;
  }
  if (rules.some((rule) => ruleActions(rule).some((action) => pressAmountMissing(action) && usesPerNumberPress(action)))) {
    return EMPTY_PRESS_NUMBER_SAVE_ERROR;
  }
  if (rules.some((rule) => ruleActions(rule).some((action) => pressAmountMissing(action)))) {
    return EMPTY_PRESS_AMOUNT_SAVE_ERROR;
  }
  return null;
}

export function switchActionKind(action: StrategyAction, kind: ActionKind): StrategyAction {
  if (kind === "pointOdds") {
    return defaultPointOddsAction({
      lineSide: action.lineSide ?? (action.target === "dont" ? "dontPass" : "pass"),
      amountsByPair: action.amountsByPair,
      oddsAdjust: action.oddsAdjust,
    });
  }
  if (kind === "betPoint") {
    return defaultBetPointAction({
      pointBetKind: action.pointBetKind ?? (action.target === "buy" ? "buy" : "place"),
      amountsByPair: action.amountsByPair,
    });
  }
  if (isPointDoKind(action.kind)) {
    if (kind === "putUp") {
      return actionFromPutUpBets([], action.kind === "betPoint" ? pointBetKindOf(action) : "place");
    }
    const target =
      action.kind === "pointOdds"
        ? lineSideOf(action) === "dontPass"
          ? "dont"
          : "pass"
        : pointBetKindOf(action);
    if (kind === "press") return defaultPressAction({ target, number: action.number, numbers: action.numbers });
    return { kind, target };
  }
  if (kind === "putUp") {
    if (action.kind === "putUp") return actionFromPutUpBets(putUpBetsFromAction(action), action.target);
    const seeded = putUpBetsFromAction({ ...action, kind: "putUp", bets: undefined });
    const fallback =
      isNumberedTarget(action.target) ||
      action.target === "field" ||
      action.target === "come" ||
      action.target === "dc" ||
      action.target === "pass" ||
      action.target === "dont"
        ? action.target
        : "place";
    return actionFromPutUpBets(seeded, fallback);
  }
  if (action.kind === "putUp") {
    const first = putUpBetsFromAction(action)[0];
    const target = first ? putUpTargetOf(first) ?? "this" : action.target === "place" ? "place" : action.target;
    const next: StrategyAction = { kind, target: target ?? "this" };
    if (first?.number != null) next.number = first.number;
    const rest = putUpBetsFromAction(action)
      .filter((bet) => putUpTargetOf(bet) === putUpTargetOf(first) && bet.number != null)
      .map((bet) => bet.number as Box);
    if (rest.length > 1) next.numbers = BOXES.filter((n) => rest.includes(n));
    if (kind === "press") return prunePressAmounts(defaultPressAction({ target: next.target, number: next.number, numbers: next.numbers }));
    return next;
  }
  const next: StrategyAction = { ...action, kind, dollars: undefined, bets: undefined };
  delete next.dollars;
  delete next.bets;
  if (kind === "press") {
    if (action.kind === "press") return prunePressAmounts(next);
    return prunePressAmounts(defaultPressAction({ target: next.target, number: next.number, numbers: next.numbers }));
  }
  delete next.pressAmount;
  delete next.pressAmountsByNumber;
  delete next.pressTimes;
  return next;
}

export function setActionTarget(
  action: StrategyAction,
  target: StrategyAction["target"],
): StrategyAction {
  const next: StrategyAction = { ...action, target };
  if (isNumberedTarget(target)) {
    const allowed = numbersForTarget(target);
    const kept = actionBoxes(action).filter((n) => allowed.includes(n));
    if (kept.length) {
      next.number = kept[0];
      if (kept.length > 1) next.numbers = kept;
      else delete next.numbers;
    } else {
      delete next.number;
      delete next.numbers;
    }
  } else if (!(action.kind === "press" && (target === "this" || target === "all"))) {
    delete next.number;
    delete next.numbers;
  }
  delete next.bets;
  return next.kind === "press" ? prunePressAmounts(next) : next;
}

export function toggleActionNumber(action: StrategyAction, n: Box): StrategyAction {
  const allowed = numbersForTarget(action.target);
  if (!allowed.includes(n)) return action;
  const cur = actionBoxes(action);
  const nextNums = cur.includes(n) ? cur.filter((x) => x !== n) : BOXES.filter((x) => cur.includes(x) || x === n);
  const next: StrategyAction = { ...action };
  if (!nextNums.length) {
    delete next.number;
    delete next.numbers;
    return next;
  }
  next.number = nextNums[0];
  if (nextNums.length > 1) next.numbers = nextNums;
  else delete next.numbers;
  return next.kind === "press" ? prunePressAmounts(next) : next;
}
