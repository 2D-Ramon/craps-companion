export type Die = 1 | 2 | 3 | 4 | 5 | 6;
export type Box = 4 | 5 | 6 | 8 | 9 | 10;
export type Total = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

export type Roll = {
  a: Die | null;
  b: Die | null;
  total: Total;
  at: number;
  shooter: number;
};

export type Puck = { on: false } | { on: true; point: Box };

/** Per-rule progress for total/each hitsCount. Box keys stay the live hit map. */
export type RuleHitProgress = {
  /** Shared hits already spent by a total-mode rule. */
  total?: number;
  /** Per-number hits already spent by an each-mode rule. */
  each?: Partial<Record<number, number>>;
};

/** Point-on rolls that hitsCount can count. Not the live box hit map. */
export type CountTotal = 2 | 3 | 4 | 5 | 6 | 8 | 9 | 10 | 11 | 12;

export type SessionHitCounts = Partial<Record<Box, number>> & {
  byRule?: Record<string, RuleHitProgress>;
  pointHits?: Partial<Record<CountTotal, number>>;
  /** Point-on rolls that a working bet covered. Used by hitsCount `bet` rules. */
  betHits?: Partial<Record<CountTotal, number>>;
  /** Active numbered strategy step. Missing means Step 1 on the come-out. */
  activeStep?: number;
  /**
   * After a follow-up step fires, the next step waits until the following roll.
   * Missing or false means the active step may evaluate on this roll.
   */
  stepWait?: boolean;
  /**
   * How many times each limited Press action has already fired.
   * Keys are `${ruleId}#${actionIndex}`. Cleared on seven-out and Step 1.
   */
  pressCounts?: Record<string, number>;
};

export type GoalKind = "dollars" | "percent" | "units" | "minutes";

export type Goal = {
  kind: GoalKind;
  value: number;
};

export type TableRules = {
  min: number;
  fieldTwo: 2 | 3;
  fieldTwelve: 2 | 3 | 4;
  odds: "1x" | "3-4-5x" | "10x" | "100x";
  /**
   * Legacy combined flag. Older saves only have this.
   * New sessions also write `buyVigUpFront` and `layVigUpFront`.
   */
  vigUpFront: boolean;
  /** Buy 5% vig paid when the bet goes up. Missing falls back to `vigUpFront`. */
  buyVigUpFront?: boolean;
  /** Lay 5% vig paid when the bet goes up. Missing falls back to `vigUpFront`. */
  layVigUpFront?: boolean;
};

export type BuiltinStrategyId =
  | "track"
  | "pass-odds"
  | "three-point-molly"
  | "three-point-dolly"
  | "place-68"
  | "iron-cross"
  | "dont-pass";

/** Built-in id or a saved custom id (`custom-…`). */
export type StrategyId = BuiltinStrategyId | string;

export type HardWay = 4 | 6 | 8 | 10;

/** Exact dice pair for a hop bet. Order is normalized low-high (`3-4`, not `4-3`). */
export type HopKey =
  | "1-3"
  | "1-4"
  | "2-3"
  | "1-5"
  | "2-4"
  | "1-6"
  | "2-5"
  | "3-4"
  | "2-6"
  | "3-5"
  | "3-6"
  | "4-5"
  | "4-6"
  | "2-2"
  | "3-3"
  | "4-4"
  | "5-5";

export type BetKind = "pass" | "dont" | "field" | "place" | "buy" | "lay" | "come" | "dc" | "hard";
export type BetPhase = "comeout" | "point" | "always";

/** Paired point groups for odds that change with the number. */
export type OddsPair = "4/10" | "5/9" | "6/8";

/**
 * Odds dollars by paired points. A missing or 0 pair means no odds on those
 * points. The object itself means the bet is in by-point mode.
 */
export type OddsByPoint = Partial<Record<OddsPair, number>>;

export type StartBet = {
  id: string;
  kind: BetKind;
  number?: Box;
  phase: BetPhase;
  workingComeout: boolean;
  odds: boolean;
  units: number;
  /** Exact dollar wager. If set, this is what goes on the table. */
  dollars?: number;
  /**
   * Exact odds wager. With `odds: true`, a missing amount still means max odds
   * so older saved strategies keep their current behavior.
   */
  oddsDollars?: number;
  /**
   * When set, odds follow the point pair instead of one flat amount.
   * Blank or 0 on a pair means no odds on those points.
   */
  oddsByPoint?: OddsByPoint;
  /**
   * Points this bet may go up on. Empty or missing means any point,
   * so older saved strategies keep placing the bet whenever a point is on.
   */
  onPoints?: Box[];
};

export type WhenKind =
  | "comeout"
  | "pointOn"
  | "pointSet"
  | "pointMade"
  | "sevenOut"
  | "hit"
  | "hitsCount"
  | "lose"
  | "roll";

/** How a hitsCount rule counts. Missing keeps the saved shared-count behavior. */
export type HitsMode = "total" | "each";

/** Which picked rolls a hitsCount rule counts. Missing acts as `bet`. */
export type HitsCountOnly = "bet" | "any";

export type StrategyWhen = {
  kind: WhenKind;
  number?: number;
  /** Totals 2–12. Used when more than one number should trigger the rule. */
  numbers?: number[];
  hits?: number;
  /**
   * `total` fires when any mix of the picked numbers reaches `hits`, then resets.
   * `each` fires when one picked number reaches `hits` on its own, then resets.
   * Missing keeps the older shared-count rule, including re-firing after N.
   */
  hitsMode?: HitsMode;
  /**
   * `bet` counts a picked roll only when a working bet covers it.
   * `any` counts any picked point-on roll.
   * Missing acts as `bet`.
   */
  hitsCountOnly?: HitsCountOnly;
  /**
   * Only fire while the puck is on one of these points.
   * Empty or missing means any point. pointSet already names the point, so this stays off there.
   */
  onlyOnPoints?: Box[];
};

export type ActionKind =
  | "press"
  | "powerPress"
  | "regress"
  | "decrease"
  | "sameBet"
  | "takeDown"
  | "putUp"
  | "off"
  | "working"
  | "reset"
  | "pointOdds"
  | "betPoint";

/** Pass Line or Don't Pass for Odds on the point. */
export type LineSide = "pass" | "dontPass";

/** Place or Buy for Bet the point number. */
export type PointBetKind = "place" | "buy";

/** Set odds to the pair amount, or add that amount to odds already up. */
export type OddsAdjust = "set" | "add";

/**
 * One bet inside a multi-bet Put up rule.
 * `target` is the saved field; `kind` is accepted as the same value.
 */
export type PutUpBetSpec = {
  target?: BetKind | "this" | "all";
  kind?: BetKind;
  number?: Box;
  /** Exact wager. Missing or blank means table min. */
  dollars?: number;
};

export type StrategyAction = {
  kind: ActionKind;
  target: BetKind | "this" | "all";
  number?: Box;
  /** Every box this action covers. Set when a rule says "both" or lists numbers. */
  numbers?: Box[];
  units?: number;
  /** Exact put-up wager. Missing means table min. */
  dollars?: number;
  /**
   * Dollars to add to each targeted bet on a Press.
   * Missing keeps the older full press, which adds one table unit.
   * 0 means a new Press whose amount is still blank.
   * A numbered Press uses `pressAmountsByNumber` instead.
   */
  pressAmount?: number;
  /**
   * Dollars to add on a Press, by box number.
   * Each pressed numbered bet uses its own number's amount.
   * Missing keeps `pressAmount`, or the older full press when that is also missing.
   */
  pressAmountsByNumber?: Partial<Record<Box, number>>;
  /**
   * How many times this Press may fire before it stops.
   * Missing, blank, or "every time" keeps pressing on every matching hit.
   */
  pressTimes?: number;
  /**
   * Extra Put up bets on the same rule. Missing keeps the single-bet
   * `target` / `number` / `numbers` / `dollars` shape used by saved strategies
   * and the parser. An empty array means the rule has no bets yet.
   */
  bets?: PutUpBetSpec[];
  /**
   * Pair amounts for Odds on the point and Bet the point number.
   * A missing pair means that point pair does nothing.
   * On Odds on the point in Set mode, 0 takes the odds down on that pair.
   * On Bet the point number, 0 still means that pair does nothing.
   */
  amountsByPair?: OddsByPoint;
  /** Which line Odds on the point backs. Missing means Pass line. */
  lineSide?: LineSide;
  /** Place or Buy for Bet the point number. Missing means Place. */
  pointBetKind?: PointBetKind;
  /** Set to or add for Odds on the point. Missing means set to. */
  oddsAdjust?: OddsAdjust;
};

export type StrategyRule = {
  id: string;
  when: StrategyWhen;
  /** First Do action. Kept in sync with `actions[0]` when a rule has more than one. */
  action: StrategyAction;
  /**
   * Extra Do actions on the same If / when rule.
   * Missing or a single entry means the rule still uses `action` alone.
   */
  actions?: StrategyAction[];
  /**
   * Numbered builder step. Step 1 is the come-out, Step 2 is when the point is set,
   * Step 3+ are follow-ups. Missing on a saved rule is filled in by migrateCustom.
   */
  step?: number;
  note: string;
};

export type CustomStrategy = {
  id: string;
  name: string;
  createdAt: number;
  instructions: string[];
  comeout: StartBet[];
  point: StartBet[];
  rules: StrategyRule[];
  /** Legacy flags from v1 builder. Still honored if comeout/point are empty. */
  pass?: boolean;
  dont?: boolean;
  field?: boolean;
  place?: Box[];
};

export type OpenBets = {
  pass: number;
  passOdds: number;
  /**
   * A rule took Pass odds down. Stay off until the point is decided
   * or another rule puts odds back. Missing means not held off.
   */
  passOddsHeldOff?: boolean;
  dont: number;
  dontOdds: number;
  /**
   * A rule took Don't Pass odds down. Stay off until the point is decided
   * or another rule puts odds back. Missing means not held off.
   */
  dontOddsHeldOff?: boolean;
  place: Partial<Record<Box, number>>;
  buy: Partial<Record<Box, number>>;
  lay: Partial<Record<Box, number>>;
  field: number;
  /** Come bet still in the come area, not yet on a number. */
  come: number;
  comeOn: Partial<Record<Box, number>>;
  comeOddsOn: Partial<Record<Box, number>>;
  /**
   * Don't Come still in the Don't Come box.
   * Optional so a session saved before Don't Come still loads. Missing means nothing up.
   */
  dc?: number;
  /** Don't Come flats that have traveled to a box number. */
  dcOn?: Partial<Record<Box, number>>;
  /** Lay odds behind a traveled Don't Come. */
  dcOddsOn?: Partial<Record<Box, number>>;
  /**
   * Hard 4, 6, 8, 10. Optional so a session saved before hard ways still loads.
   * Missing means nothing up.
   */
  hard?: Partial<Record<HardWay, number>>;
};

/** Manual puck correction in force before the roll at `atRoll`. */
export type PuckMark = {
  atRoll: number;
  puck: Puck;
};

export type Session = {
  id: string;
  casino: string;
  startedAt: number;
  endedAt: number | null;
  buyIn: number;
  unit: number;
  winGoal: Goal | null;
  lossLimit: Goal | null;
  table: TableRules;
  strategyId: StrategyId;
  puck: Puck;
  /** Puck at buy-in. Older saves omit it and are treated as come-out. */
  startPuck?: Puck;
  /** "Set the puck" corrections. The one at `rolls.length` is the current puck. */
  puckMarks?: PuckMark[];
  rolls: Roll[];
  shooter: number;
  pnl: number;
  shooterPnl: number;
  lastShooter?: number;
  lastShooterPnl?: number;
  bankroll: number;
  bets: OpenBets;
  hitCounts?: SessionHitCounts;
  goalHitAt: number | null;
  lossHitAt: number | null;
  notes: string;
};

export type PracticeRoll = {
  a: Die;
  b: Die;
  total: Total;
  at: number;
};

export type PracticeBets = {
  pass: number;
  passOdds: number;
  dont: number;
  dontOdds: number;
  come: number;
  comeOn: Record<Box, number>;
  comeOddsOn: Record<Box, number>;
  dc: number;
  dcOn: Record<Box, number>;
  dcOddsOn: Record<Box, number>;
  place: Record<Box, number>;
  buy: Record<Box, number>;
  lay: Record<Box, number>;
  layOdds: Record<Box, number>;
  field: number;
  hard: Record<HardWay, number>;
  any7: number;
  anyCraps: number;
  yo: number;
  two: number;
  three: number;
  twelve: number;
  horn: number;
  ce: number;
  threeWay: number;
  world: number;
  hornHigh2: number;
  hornHigh3: number;
  hornHigh11: number;
  hornHigh12: number;
  big6: number;
  big8: number;
  /**
   * Hop bets on exact dice pairs. Optional so a session saved before hops
   * still loads. Missing means nothing up.
   */
  hops?: Partial<Record<HopKey, number>>;
};

export type PracticeSpot =
  | "pass"
  | "passOdds"
  | "dont"
  | "dontOdds"
  | "come"
  | "dc"
  | "comeOn4"
  | "comeOn5"
  | "comeOn6"
  | "comeOn8"
  | "comeOn9"
  | "comeOn10"
  | "comeOdds4"
  | "comeOdds5"
  | "comeOdds6"
  | "comeOdds8"
  | "comeOdds9"
  | "comeOdds10"
  | "dcOn4"
  | "dcOn5"
  | "dcOn6"
  | "dcOn8"
  | "dcOn9"
  | "dcOn10"
  | "dcOdds4"
  | "dcOdds5"
  | "dcOdds6"
  | "dcOdds8"
  | "dcOdds9"
  | "dcOdds10"
  | "layOdds4"
  | "layOdds5"
  | "layOdds6"
  | "layOdds8"
  | "layOdds9"
  | "layOdds10"
  | "place4"
  | "place5"
  | "place6"
  | "place8"
  | "place9"
  | "place10"
  | "buy4"
  | "buy5"
  | "buy6"
  | "buy8"
  | "buy9"
  | "buy10"
  | "lay4"
  | "lay5"
  | "lay6"
  | "lay8"
  | "lay9"
  | "lay10"
  | "field"
  | "hard4"
  | "hard6"
  | "hard8"
  | "hard10"
  | "any7"
  | "anyCraps"
  | "yo"
  | "two"
  | "three"
  | "twelve"
  | "horn"
  | "ce"
  | "threeWay"
  | "world"
  | "hornHigh2"
  | "hornHigh3"
  | "hornHigh11"
  | "hornHigh12"
  | "big6"
  | "big8";

export type PracticeLog = {
  a: Die;
  b: Die;
  total: Total;
  delta: number;
  at: number;
  /** 1-based roll of this shooter since the last 7-out. */
  handRoll?: number;
};

export type PracticeState = {
  bank: number;
  buyIn: number;
  tableMin: number;
  chip: number;
  take: boolean;
  /** Tap a bet to flip it on or off instead of adding chips. */
  offMode: boolean;
  /**
   * on/off button cycle. 0 normal play, 1 tap bets on or off,
   * 2 all on, 3 all off. The next tap after 3 returns to 0.
   */
  offStep: 0 | 1 | 2 | 3;
  /**
   * Player override. true = working, false = off.
   * Missing key uses the house rule (place/buy/hard/odds off on the come-out).
   */
  betOn: Partial<Record<PracticeSpot, boolean>>;
  paused: boolean;
  puck: Puck;
  bets: PracticeBets;
  rolls: Roll[];
  log: PracticeLog[];
  shooter: number;
  shooterPnl: number;
  lastShooterPnl: number;
  lastRepeat: PracticeBets | null;
  /** On/off overrides that belonged to lastRepeat. */
  lastBetOn: Partial<Record<PracticeSpot, boolean>> | null;
  last: { a: Die; b: Die; total: Total } | null;
  lastDelta: number;
  msg: string;
};
