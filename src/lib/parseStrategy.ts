import type {
  BetKind,
  BetPhase,
  Box,
  CustomStrategy,
  HardWay,
  OddsByPoint,
  OddsPair,
  StartBet,
  StrategyAction,
  StrategyRule,
  StrategyWhen,
} from "./types";
import {
  cleanOddsByPoint,
  emptyCustom,
  isHardWay,
  migrateCustom,
  oddsPairFor,
  rid,
  startBet,
} from "./strategyEngine";
import {
  cleanPointOddsAmounts,
  cleanPressAmountsByNumber,
  cleanPressTimes,
  defaultBetPointAction,
  defaultPointOddsAction,
  withRuleActions,
} from "./ruleActions";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];
const BUY_BOXES: Box[] = [4, 5, 9, 10];
const HARDWAYS: HardWay[] = [4, 6, 8, 10];

const WORD_NUM: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const NUM_SRC = "\\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve";

export type ParsedStrategy = {
  name: string;
  pass: boolean;
  dont: boolean;
  field: boolean;
  place: Box[];
  comeout: StartBet[];
  point: StartBet[];
  rules: StrategyRule[];
  instructions: string[];
  /** Fragments that did not become a bet or a rule. Shown in the preview. */
  unparsed: string[];
};

function uniqBox(nums: number[]): Box[] {
  return BOXES.filter((n) => nums.includes(n));
}

function toNum(token: string): number | null {
  const t = token.toLowerCase();
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n >= 2 && n <= 12 ? n : null;
  }
  return WORD_NUM[t] ?? null;
}

function isBox(n: number): n is Box {
  return BOXES.includes(n as Box);
}

function grabName(text: string): string {
  const m = text.match(
    /(?:call(?:ed)?|name(?:d)?)\s+(?:it\s+|this\s+)?["']?([a-z0-9][a-z0-9 &+/\-]{1,40})["']?/i,
  );
  return m ? m[1].trim().replace(/\s+/g, " ") : "";
}

function has(t: string, re: RegExp): boolean {
  return re.test(t);
}

function maskMoney(raw: string): { text: string; amounts: number[] } {
  const amounts: number[] = [];
  const words = Object.keys(WORD_NUM).join("|");
  const text = raw.replace(
    new RegExp(
      `\\$\\s*(\\d+)|\\b(\\d+)\\s*(?:dollars?|bucks?)\\b|\\b(${words})\\s*(?:dollars?|bucks?)\\b`,
      "gi",
    ),
    (_all, dollar: string | undefined, digits: string | undefined, word: string | undefined) => {
      if (dollar != null) amounts.push(Number(dollar));
      else if (digits != null) amounts.push(Number(digits));
      else amounts.push(WORD_NUM[String(word).toLowerCase()] ?? 0);
      return "¤";
    },
  );
  return { text, amounts };
}

function tagAmounts(clause: string, amounts: number[], cursor: { i: number }): string {
  return clause.replace(/¤/g, () => {
    const n = amounts[cursor.i] ?? 0;
    cursor.i += 1;
    return `«${n}»`;
  });
}

function bindAmounts(tagged: string): { text: string; byNumber: Map<number, number>; loose: number[] } {
  const byNumber = new Map<number, number>();
  const num = `(?:${NUM_SRC})`;
  let text = tagged;
  text = text.replace(
    new RegExp(`«(\\d+)»\\s*(?:on|for)\\s*(?:the\\s+|a\\s+)?(${num})\\b`, "gi"),
    (_all, amt: string, n: string) => {
      const v = toNum(n);
      if (v != null) byNumber.set(v, Number(amt));
      return ` ${n} `;
    },
  );
  text = text.replace(
    new RegExp(`\\b(${num})\\s*(?:for|at)\\s*«(\\d+)»`, "gi"),
    (_all, n: string, amt: string) => {
      const v = toNum(n);
      if (v != null) byNumber.set(v, Number(amt));
      return ` ${n} `;
    },
  );
  const loose: number[] = [];
  text = text.replace(/«(\d+)»/g, (_all, amt: string) => {
    loose.push(Number(amt));
    return " ";
  });
  return { text: text.replace(/\s+/g, " ").trim(), byNumber, loose };
}

function stripCounts(t: string): string {
  return t
    .replace(/\b(?:after|on)\s+(?:the\s+)?(?:first|second|third|fourth|one|two|three|four|\d+)\s+hits?\b/g, " ")
    .replace(/\b(?:twice|two times|three times|four times)\b/g, " ")
    .replace(/\b(?:a total of\s+)?(?:two|three|four|\d+)\s+times(?:\s+(?:total|each))?\b/g, " ")
    .replace(/\b(?:two|three|four|\d+)\s+(?:total\s+hits|hits\s+total)\b/g, " ")
    .replace(/\b(?:first|second|third|fourth)\s+hit\b/g, " ");
}

function numbersIn(t: string): number[] {
  const found: number[] = [];
  const re = new RegExp(`\\b(${NUM_SRC})\\b`, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const n = toNum(m[1]);
    if (n != null && !found.includes(n)) found.push(n);
  }
  return found.sort((a, b) => a - b);
}

function boxesIn(t: string): Box[] {
  return numbersIn(stripCounts(t)).filter(isBox);
}

const PRESS_TIMES_SRC =
  "(?:once|twice|thrice|(?:one|two|three|four|five|six|seven|eight|nine|ten|\\d+)\\s+times)";

const NEXT_DO_VERB =
  "(?:power\\s*press|press|increase|regress|decrease|take(?:\\s+\\w+){0,4}(?:\\s+(?:down|off))?|pull|put\\s+up|reset|place|buy|lay|set\\s+odds|odds\\s+on\\s+the\\s+point|remove(?:\\s+\\w+){0,3}\\s+odds)";

/** Text of one Press Do, stopping before the next Do verb. */
function pressClauseText(tagged: string): string {
  const start = tagged.search(/\b(?:press|increase)\b/i);
  if (start < 0) return "";
  const rest = tagged.slice(start);
  const next = rest.slice(1).search(new RegExp(`\\b(?:and|,)\\s+(?=${NEXT_DO_VERB}\\b)`, "i"));
  return (next >= 0 ? rest.slice(0, next + 1) : rest).trim();
}

function replacePressClause(tagged: string, nextClause: string): string {
  const start = tagged.search(/\b(?:press|increase)\b/i);
  if (start < 0) return tagged;
  const clause = pressClauseText(tagged);
  return `${tagged.slice(0, start)}${nextClause}${tagged.slice(start + clause.length)}`.replace(/\s+/g, " ").trim();
}

/** "press twice" / "press 2 times" is a Press limit, not a hitsCount trigger. */
function stripPressTimes(t: string): string {
  const clause = pressClauseText(t);
  if (!clause) return t;
  const stripped = clause
    .replace(new RegExp(`\\b${PRESS_TIMES_SRC}\\b`, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim();
  return replacePressClause(t, stripped || "press");
}

function pressTimesIn(tagged: string): number | undefined {
  const named: Record<string, number> = {
    once: 1,
    twice: 2,
    thrice: 3,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };
  const clause = pressClauseText(tagged) || tagged;
  const m = clause.match(
    new RegExp(`\\b(?:press|increase)\\b[\\s\\S]*?\\b(?:(once|twice|thrice)|(one|two|three|four|five|six|seven|eight|nine|ten|\\d+)\\s+times)\\b`, "i"),
  );
  if (!m) return undefined;
  if (m[1]) return named[m[1].toLowerCase()];
  const raw = m[2]?.toLowerCase() ?? "";
  const n = named[raw] ?? Number(raw);
  return cleanPressTimes(n);
}

function pairBoxes(a: number, b: number): Box[] {
  const pair = [a, b].sort((x, y) => x - y);
  if (pair[0] === 4 && pair[1] === 10) return [4, 10];
  if (pair[0] === 5 && pair[1] === 9) return [5, 9];
  if (pair[0] === 6 && pair[1] === 8) return [6, 8];
  return [];
}

function rememberPressNumber(
  found: Partial<Record<Box, number>>,
  boxes: Box[],
  amount: number,
) {
  if (!(amount > 0)) return;
  for (const box of boxes) found[box] = Math.round(amount);
}

type PressNumberParse = {
  amounts?: Partial<Record<Box, number>>;
  numbers: Box[];
  amount?: number;
  leftover?: string;
};

/**
 * Per-number Press amounts. Carry the last stated amount onto later "and on 5 and 9".
 * Mixed amounts stay on pressAmountsByNumber. One shared amount can stay on pressAmount
 * as long as every named number is kept.
 */
function pressNumberParse(tagged: string): PressNumberParse {
  const clause = pressClauseText(tagged);
  if (!clause) return { numbers: [] };
  const found: Partial<Record<Box, number>> = {};
  const named: Box[] = [];
  const num = `(?:${NUM_SRC})`;
  const tokenRe = new RegExp(
    `(?:«(\\d+)»\\s*)?(?:(?:on|for)\\s*(?:the\\s+)?)?(${num})(?:\\s*(?:and|/|-)\\s*(${num}))?`,
    "gi",
  );
  let lastAmount: number | undefined;
  let sawOn = false;
  let m: RegExpExecArray | null;
  const work = clause.replace(/^\s*(?:press|increase)\b/i, " ");
  while ((m = tokenRe.exec(work))) {
    const rawAmt = m[1] != null ? Number(m[1]) : undefined;
    const a = toNum(m[2] ?? "");
    const b = m[3] != null ? toNum(m[3]) : null;
    const onPhrase = /\b(?:on|for)\b/i.test(m[0]);
    if (!onPhrase && rawAmt == null) continue;
    if (rawAmt && rawAmt > 0) lastAmount = rawAmt;
    if (a == null) continue;
    const boxes =
      b != null
        ? pairBoxes(a, b).length
          ? pairBoxes(a, b)
          : uniqBox([a, b].filter(isBox))
        : isBox(a)
          ? [a]
          : [];
    if (!boxes.length) continue;
    if (/\b(?:on|for)\b/i.test(m[0]) || rawAmt != null) sawOn = true;
    if (!sawOn && rawAmt == null) continue;
    if (lastAmount == null) {
      return { numbers: [], leftover: clause };
    }
    for (const box of boxes) {
      if (!named.includes(box)) named.push(box);
      rememberPressNumber(found, [box], lastAmount);
    }
  }
  const clean = cleanPressAmountsByNumber(found);
  const numbers = BOXES.filter((n) => named.includes(n));
  if (!clean || !numbers.length) return { numbers: [] };
  const amounts = [...new Set(numbers.map((n) => clean[n]).filter((n): n is number => Boolean(n)))];
  if (amounts.length > 1) return { amounts: clean, numbers, amount: amounts[0] };
  return { numbers, amount: amounts[0] };
}

function hitCount(t: string): number {
  t = stripPressTimes(t);
  if (/\b(twice|two times|second hit)\b/.test(t)) return 2;
  if (/\b(three times|third hit|three hits)\b/.test(t)) return 3;
  if (/\b(four times|fourth hit|four hits)\b/.test(t)) return 4;
  const named: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4 };
  const m = t.match(/\b(?:after|on)\s+(?:the\s+)?(first|second|third|fourth|one|two|three|four|\d+)\s+hits?\b/);
  if (m) return named[m[1]] ?? Number(m[1]) ?? 0;
  const times = t.match(/\b(?:a total of\s+)?(two|three|four|\d+)\s+times(?:\s+(?:total|each))?\b/);
  if (times) return named[times[1]] ?? Number(times[1]) ?? 0;
  const totalHits = t.match(/\b(two|three|four|\d+)\s+(?:total\s+hits|hits\s+total)\b/);
  if (totalHits) return named[totalHits[1]] ?? Number(totalHits[1]) ?? 0;
  return 0;
}

function hitsModeIn(t: string): "total" | "each" | undefined {
  if (/\b(?:each(?:\s+number)?|apiece|separately|per number)\b/.test(t)) return "each";
  if (/\b(?:a total of|hits? total|total hits|times total|in total)\b/.test(t)) return "total";
  return undefined;
}

function hitsCountOnlyIn(t: string): "bet" | "any" | undefined {
  if (/\b(?:on numbers i have bets on|only my bets|bet numbers only|on my numbers)\b/.test(t)) return "bet";
  if (/\b(?:any of|whether or not i have a bet|any picked number)\b/.test(t)) return "any";
  return undefined;
}

/** Add-by press amount. "press to $30" stays unset so the old unparsed flag still fires. */
function pressAmountIn(tagged: string): number | undefined {
  if (/\bpress\s+to\b/.test(tagged)) return undefined;
  const lead = tagged.match(/\b(?:press|increase)(?:\s+by)?\s*«(\d+)»/);
  if (lead) {
    const n = Number(lead[1]);
    return n > 0 ? n : undefined;
  }
  const trail = tagged.match(/«(\d+)»\s*(?:press|increase)\b/);
  if (trail) {
    const n = Number(trail[1]);
    return n > 0 ? n : undefined;
  }
  return undefined;
}

function stripPressAmount(tagged: string, amount: number | undefined): string {
  if (!amount) return tagged;
  return tagged
    .replace(new RegExp(`\\b(?:press|increase)(?:\\s+by)?\\s*«${amount}»`), " press ")
    .replace(new RegExp(`«${amount}»\\s*(?:press|increase)\\b`), " press ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripAllPressAmounts(tagged: string): string {
  let text = tagged;
  for (let i = 0; i < 8; i++) {
    const amount = pressAmountIn(text);
    if (!amount) break;
    const next = stripPressAmount(text, amount);
    if (next === text) break;
    text = next;
  }
  const clause = pressClauseText(text);
  if (clause) {
    const num = `(?:${NUM_SRC})`;
    const stripped = clause
      .replace(new RegExp(`«\\d+»\\s*(?:on|for)\\s*(?:the\\s+)?${num}(?:\\s*(?:and|/|-)\\s*${num})?`, "gi"), " ")
      .replace(new RegExp(`\\b(?:and\\s+)?(?:on|for)\\s*(?:the\\s+)?${num}(?:\\s*(?:and|/|-)\\s*${num})?`, "gi"), " ")
      .replace(/\s+/g, " ")
      .trim();
    text = replacePressClause(text, stripped || "press");
  }
  return stripPressTimes(text);
}

function withoutHardPhrases(t: string): string {
  const num = `(?:${NUM_SRC})`;
  return t
    .replace(new RegExp(`\\bhard(?:\\s*ways?)?\\s+${num}\\b`, "gi"), " ")
    .replace(new RegExp(`\\b${num}\\s+hard(?:\\s*ways?)?\\b`, "gi"), " ");
}

function hardMentions(t: string): HardWay[] {
  const out: HardWay[] = [];
  const add = (token: string) => {
    const n = toNum(token);
    if (n != null && isHardWay(n) && !out.includes(n)) out.push(n);
  };
  const num = `(?:${NUM_SRC})`;
  const sep = `(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|&)\\s+)`;
  const list = `((?:${num})(?:${sep}${num})*)`;
  let m: RegExpExecArray | null;
  const lead = new RegExp(`\\b(${num})\\s+hard(?:\\s*ways?)?\\b`, "gi");
  while ((m = lead.exec(t))) add(m[1]);
  const tail = new RegExp(`\\bhard(?:\\s*ways?)?\\s+${list}`, "gi");
  while ((m = tail.exec(t))) {
    const parts = m[1].match(new RegExp(num, "gi")) ?? [];
    for (const part of parts) add(part);
  }
  if (!out.length && /\bhard\s*ways\b|\bhardways\b/.test(t)) return [...HARDWAYS];
  return out;
}

function phaseOf(t: string): BetPhase | null {
  if (has(t, /\b(come\s*out|comeout|before the point|puck off)\b/)) return "comeout";
  if (has(t, /\b(point is on|while (?:the )?point is on|after the point|point (?:is )?set|point established|once a point)\b/)) {
    return "point";
  }
  return null;
}

function hasPointLanguage(t: string): boolean {
  return has(t, /\b(place|buy|lay|field|come\s+bets?|hard|insides?|across|outside|iron\s*cross)\b/);
}

const POINT_SCOPE_AHEAD =
  /\b(?:if|when|while)\s+(?:the\s+)?point\s+is\s+(?!on\b|set\b|made\b|established\b)/i;
const BET_OR_RULE_START =
  /^(?:place|buy|lay|field|come|hard|pass|don'?t|put|press|power\s*press|take|pull|reset|iron|inside|across|outside|if|when|while|after|once)\b/i;

function hasBetLanguage(t: string): boolean {
  return /\b(place|buy|lay|field|come|hard|pass|don'?t|put|press|iron|inside|across|outside)\b/i.test(t);
}

/** Split a second bet/rule that carries its own trailing point condition. */
function splitTrailingPointScopes(clause: string): string[] {
  const parts: string[] = [];
  const re = /\s*(?:,|\band\b)\s+/gi;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause))) {
    const left = clause.slice(start, m.index).trim();
    const right = clause.slice(m.index + m[0].length).trim();
    if (!left || !right) continue;
    if (!BET_OR_RULE_START.test(right)) continue;
    if (!POINT_SCOPE_AHEAD.test(right)) continue;
    // Keep a leading "when the point is …, place …" together.
    if (POINT_SCOPE_AHEAD.test(left) && !hasBetLanguage(left)) continue;
    parts.push(left);
    start = m.index + m[0].length;
  }
  const tail = clause.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.length ? parts : [clause];
}

function splitClauses(t: string): string[] {
  return t
    .split(/\s*(?:\.\s*|;\s*|\bthen\b|\band\s+(?=(?:if|when|while)\b))\s*/i)
    .flatMap((part) => part.split(/\s*,\s*(?=\b(?:if|after|once|when|while)\b)/i))
    .flatMap((part) => splitTrailingPointScopes(part))
    .map((s) => s.replace(/^[, ]+|[, ]+$/g, "").trim())
    .filter(Boolean);
}

type ActKind = StrategyAction["kind"] | "unsupported";

function pointWhenClause(t: string): boolean {
  return (
    /\b(?:when|while)\s+(?:the\s+)?point\s+is\s+(?:set|on|established)\b/.test(t) ||
    /\bwhen\s+(?:the\s+)?point\s+is\s+set\b/.test(t) ||
    /\bpoint\s+(?:is\s+)?set\b/.test(t)
  );
}

function pointOddsAnchored(t: string): boolean {
  if (/\b(?:behind|on)\s+(?:the\s+)?point\b/.test(t)) return true;
  if (!pointWhenClause(t)) return false;
  // A line bet that only names its own odds stays a line bet, even next to a When.
  if (/\b(?:pass\s+line|don't\s+pass|dont\s+pass|come\s+bets?)\b/.test(t) && !/\b(?:put|lay)\b/.test(t)) {
    return false;
  }
  return /\blay\b/.test(t) || /\bput\b/.test(t) || /\bodds\b/.test(t);
}

function bareLayOdds(t: string): boolean {
  return /\blay\b/.test(t) && /\bodds\b/.test(t) && !pointDoKind(t) && !/\b(?:don't|dont)\s+pass\b|\bpass\s+line\b|\bpass\b/.test(t);
}

/** Dollar amount named beside a lay-odds box or pair, including "$40 odds on 4 and 10". */
function layOddsDollars(tagged: string, box: Box): number | undefined {
  const pair = oddsPairFor(box);
  const pairSrc = `(${PAIR_SRC})`;
  const patterns = [
    new RegExp(`«(\\d+)»\\s*odds\\s+on\\s+(?:the\\s+)?${pairSrc}`, "gi"),
    new RegExp(`\\bodds\\s*«(\\d+)»\\s*on\\s+(?:the\\s+)?${pairSrc}`, "gi"),
    new RegExp(`«(\\d+)»\\s+on\\s+(?:the\\s+)?${pairSrc}`, "gi"),
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(tagged))) {
      if (pairFromPhrase(m[2] ?? "") === pair) {
        const n = Number(m[1]);
        if (n > 0) return n;
      }
    }
  }
  const single = tagged.match(new RegExp(`(?:«(\\d+)»\\s*odds|\\bodds\\s*«(\\d+)»)\\s*on\\s+(?:the\\s+)?(?:${box}|${wordForBox(box)})\\b`, "i"));
  if (single) {
    const n = Number(single[1] || single[2]);
    if (n > 0) return n;
  }
  return undefined;
}

function wordForBox(box: Box): string {
  return ({ 4: "four", 5: "five", 6: "six", 8: "eight", 9: "nine", 10: "ten" } as Record<Box, string>)[box];
}

const TAKE_DOWN_DET = "(?:all\\s+(?:my|our|the)|my|our|the|all)";
const TAKE_DOWN_SIDE = "(?:(?:don't|dont)\\s+pass|lay|pass(?:\\s+line)?)";
const TAKE_DOWN_ODDS = `(?:${TAKE_DOWN_DET}\\s+)?(?:${TAKE_DOWN_SIDE}\\s+)?odds`;

function takePointOddsDown(t: string): boolean {
  return (
    new RegExp(`\\bremove\\s+${TAKE_DOWN_ODDS}\\b`).test(t) ||
    new RegExp(`\\btake\\s+${TAKE_DOWN_ODDS}\\s+down\\b`).test(t) ||
    new RegExp(`\\btake\\s+down\\s+${TAKE_DOWN_ODDS}\\b`).test(t)
  );
}

function takeDownNamesDont(t: string): boolean {
  return /\b(?:don't|dont)\s+pass\b/.test(t) || /\blay\b/.test(t);
}

function takeDownNamesPass(t: string): boolean {
  return /\bpass\b/.test(t) && !/\b(?:don't|dont)\s+pass\b/.test(t);
}

function strategyHasDontLine(comeout: StartBet[], point: StartBet[]): boolean {
  return [...comeout, ...point].some((b) => b.kind === "dont");
}

function strategyHasPassLine(comeout: StartBet[], point: StartBet[]): boolean {
  return [...comeout, ...point].some((b) => b.kind === "pass");
}

function pointDoKind(t: string): "pointOdds" | "betPoint" | null {
  if (/\bodds\b/.test(t) && pointOddsAnchored(t)) return "pointOdds";
  if (/\bplace\s+(?:the\s+)?point(?:\s+number)?\b/.test(t)) return "betPoint";
  if (/\bbuy\s+(?:the\s+)?point(?:\s+number)?\b/.test(t)) return "betPoint";
  return null;
}

function pointDoAmounts(tagged: string, loose: number[]): OddsByPoint | undefined {
  const found: OddsByPoint = {};
  const pair = `(${PAIR_SRC})`;
  const patterns = [
    new RegExp(`«(\\d+)»\\s*(?:odds\\s+)?(?:on|for)?\\s*(?:the\\s+)?${pair}`, "gi"),
    new RegExp(`\\bodds(?:\\s+of)?\\s*«(\\d+)»\\s*(?:on|for)?\\s*(?:the\\s+)?${pair}`, "gi"),
  ];
  for (const named of patterns) {
    let m: RegExpExecArray | null;
    while ((m = named.exec(tagged))) {
      rememberPair(found, pairFromPhrase(m[2] ?? ""), Number(m[1] ?? 0));
    }
  }
  if (Object.keys(found).length) return cleanPointOddsAmounts(found);
  if (loose.length === 1 && loose[0]! > 0) {
    const n = Math.round(loose[0]!);
    return { "4/10": n, "5/9": n, "6/8": n };
  }
  return undefined;
}

function pointDoAction(
  tagged: string,
  body: string,
  loose: number[],
  line?: { pass: boolean; dont: boolean },
): StrategyAction | null {
  const kind = pointDoKind(body) ?? pointDoKind(tagged);
  if (!kind) return null;
  const takeDown = kind === "pointOdds" && (takePointOddsDown(body) || takePointOddsDown(tagged));
  const amountsByPair = takeDown
    ? { "4/10": 0, "5/9": 0, "6/8": 0 }
    : pointDoAmounts(tagged, loose);
  if (kind === "pointOdds") {
    const namedDont =
      (/\b(?:don't|dont)\b/.test(body) && /\bpass\b/.test(body)) ||
      (/\blay\b/.test(tagged) && /\bodds\b/.test(tagged));
    const namedPass = takeDownNamesPass(body) || takeDownNamesPass(tagged);
    const dont = takeDown
      ? takeDownNamesDont(body) || takeDownNamesDont(tagged)
        ? true
        : namedPass
          ? false
          : Boolean(line?.dont && !line?.pass)
      : namedDont;
    const add = !takeDown && /\b(?:add|more|raise|increase)\b/.test(body);
    return defaultPointOddsAction({
      lineSide: dont ? "dontPass" : "pass",
      amountsByPair,
      oddsAdjust: add ? "add" : "set",
    });
  }
  return defaultBetPointAction({
    pointBetKind: /\bbuy\b/.test(body) || /\bbuy\b/.test(tagged) ? "buy" : "place",
    amountsByPair,
  });
}

function stripPointDoPhrases(t: string): string {
  const pair = `(?:${PAIR_SRC})`;
  return t
    .replace(/\b(?:put\s+)?(?:«\d+»\s*)?odds(?:\s+of)?(?:\s*«\d+»)?\s+(?:behind|on)\s+(?:the\s+)?point\b/gi, " ")
    .replace(new RegExp(`\\b(?:remove|take(?:\\s+down)?)\\s+${TAKE_DOWN_ODDS}(?:\\s+down)?\\b`, "gi"), " ")
    .replace(new RegExp(`\\btake\\s+${TAKE_DOWN_ODDS}\\s+down\\b`, "gi"), " ")
    .replace(new RegExp(`\\btake\\s+down\\s+${TAKE_DOWN_ODDS}\\b`, "gi"), " ")
    .replace(/\blay\s+(?:«\d+»\s*)?odds\b/gi, " ")
    .replace(/\b(?:place|buy)\s+(?:the\s+)?point(?:\s+number)?\b/gi, " ")
    .replace(new RegExp(`«\\d+»\\s*(?:odds\\s+)?(?:on|for)?\\s*(?:the\\s+)?${pair}`, "gi"), " ")
    .replace(new RegExp(`\\b${pair}\\b`, "gi"), " ")
    .replace(/«\d+»/g, " ")
    .replace(/\b(?:behind|on)\s+(?:the\s+)?point\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function actionKind(t: string): ActKind | null {
  const real = /\b(power\s*press|press|increase|regress|decrease|take|pull|put\s+|reset)\b/.test(t);
  if (!real && /\b(same\s+bet|collect|mark(?:\s+\w+){0,2}\s+off|mark(?:\s+\w+){0,2}\s+working)\b/.test(t)) {
    return "unsupported";
  }
  if (/\bpower\s*press\b/.test(t)) return "powerPress";
  if (/\b(press|increase)\b/.test(t)) return "press";
  if (/\b(regress|back to min|drop(?:\s+\w+){0,2}\s+down)\b/.test(t)) return "regress";
  if (/\b(decrease|down one|take (?:it |them )?down one)\b/.test(t)) return "decrease";
  if (/\b(take\s+(?:it\s+|them\s+|the\s+|that\s+|this\s+)?(?:\w+\s+){0,2}?(?:down|off)|pull\s+(?:it\s+|them\s+|the\s+)?down)\b/.test(t)) {
    return "takeDown";
  }
  if (/\bput\s+(?:it\s+|them\s+|the\s+)?up\b/.test(t)) return "putUp";
  if (/\breset\b/.test(t)) return "reset";
  return null;
}

function hasRollTrigger(t: string): boolean {
  return /\bon\s+(?:the\s+)?rolls?\b/.test(t) || /\brolls?\s+(?:is\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/.test(t);
}

function hasTrigger(t: string): boolean {
  return (
    /\b(if|when|after|once|while)\b/.test(t) ||
    /\bseven[-\s]?out\b/.test(t) ||
    /\b(?:on|during) (?:the )?come\s*out\b/.test(t) ||
    hasRollTrigger(t)
  );
}

function triggerAt(clause: string): number {
  const patterns = [
    /\b(?:if|when|after|once|while)\b/,
    /\bseven[-\s]?out\b/,
    /\b(?:on|during) (?:the )?come\s*out\b/,
    /\bon\s+(?:the\s+)?rolls?\b/,
    /\brolls?\s+(?:is\s+)?(?:\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/,
  ];
  let best = -1;
  for (const re of patterns) {
    const at = clause.search(re);
    if (at >= 0 && (best < 0 || at < best)) best = at;
  }
  return best;
}

function splitBetAndRule(clause: string): { bet: string; rule: string | null; unsupported: boolean } {
  const act = actionKind(clause);
  if (!act) return { bet: clause, rule: null, unsupported: false };
  if (act === "unsupported") {
    const at = clause.search(/\b(same\s+bet|collect|mark)\b/);
    const cut = at < 0 ? 0 : at;
    return {
      bet: clause.slice(0, cut).replace(/[,\s]+$/, "").trim(),
      rule: clause.slice(cut).trim(),
      unsupported: true,
    };
  }
  if (!hasTrigger(clause)) {
    return { bet: clause, rule: clause, unsupported: true };
  }
  const trig = triggerAt(clause);
  const actAt = clause.search(/\b(power\s*press|press|increase|regress|decrease|take|pull|put|reset)\b/);
  let cut = 0;
  if (trig >= 0 && (actAt < 0 || trig <= actAt)) cut = trig;
  else if (actAt > 0) cut = actAt;
  return {
    bet: clause.slice(0, cut).replace(/[,\s]+$/, "").trim(),
    rule: clause.slice(cut).trim(),
    unsupported: false,
  };
}

function splitTriggerAction(rule: string): { trigger: string; action: string } {
  const actAt = rule.search(/\b(power\s*press|press|increase|regress|decrease|take|pull|put|reset)\b/);
  if (actAt < 0) return { trigger: rule, action: "" };
  if (actAt === 0) return { trigger: "", action: rule };
  return { trigger: rule.slice(0, actAt), action: rule.slice(actAt) };
}

const DO_FRAGMENT =
  /^(?:power\s*press|press|increase|regress|decrease|take|pull|put\s+up|reset|collect|same\s+bet|remove)\b/i;

/** Text after the If/when trigger, including a leading unrecognized fragment such as collect. */
function ruleDoRegion(rule: string): string {
  const hit = rule.match(
    /^[\s\S]*?\b(?:if|when|after|once|while)\b[\s\S]*?(?:,\s*|\s+)(?=(?:power\s*press|press|increase|regress|decrease|take|pull|put\s+up|reset|collect|same\s+bet|remove)\b)/i,
  );
  if (hit) return rule.slice(hit[0].length).trim();
  const { action } = splitTriggerAction(rule);
  return (action.trim() ? action : rule).trim();
}

/** Split "press $5 and take down 8" into separate Do clauses. "press 6 and 8" stays one Do. */
function splitDoClauses(action: string): string[] {
  return action
    .split(
      /\s*(?:,|\band\b)\s+(?=(?:power\s*press|press|increase|regress|decrease|take(?:\s+\w+){0,4}(?:\s+(?:down|off))?|pull|put\s+up|reset|collect|same\s+bet|remove(?:\s+\w+){0,3}\s+odds)\b)/i,
    )
    .map((part) => part.trim())
    .filter(Boolean);
}

function clauseNamesOwnTarget(clause: string): boolean {
  if (/\b(field|come|hard|buy|lay|pass|dont|don't|both|them|either)\b/.test(clause)) return true;
  return boxesIn(clause).length > 0;
}

function ruleNamesSharedBet(rule: string): boolean {
  const spoken = rule.replace(/\bcome\s*out\b/g, " ");
  return /\b(come|field|hard|buy|lay)\b/.test(spoken);
}

function oddsTakeDownAction(
  clause: string,
  line?: { pass: boolean; dont: boolean },
): StrategyAction | null {
  if (!/\bodds\b/.test(clause) || !takePointOddsDown(clause)) return null;
  const dont = takeDownNamesDont(clause)
    ? true
    : takeDownNamesPass(clause)
      ? false
      : Boolean(line?.dont && !line?.pass);
  return defaultPointOddsAction({
    lineSide: dont ? "dontPass" : "pass",
    amountsByPair: { "4/10": 0, "5/9": 0, "6/8": 0 },
    oddsAdjust: "set",
  });
}

function uniqNums(nums: number[]): number[] {
  return [...new Set(nums)].sort((a, b) => a - b);
}

function buildWhen(rule: string, betNumbers: number[]): StrategyWhen {
  const hits = hitCount(rule);
  const { trigger } = splitTriggerAction(rule);
  const scope = trigger;
  if (/\bseven[-\s]?out\b/.test(rule)) return { kind: "sevenOut" };
  if (/\b(loses?|lost|lose)\b/.test(rule) && !/\bhit/.test(rule)) {
    const nums = boxesIn(scope);
    return { kind: "lose", number: nums[0], numbers: nums.length ? nums : undefined };
  }
  if (/\b(point is made|makes the point|made the point)\b/.test(rule)) return { kind: "pointMade" };
  if (/\b(point is set|point is established|point established|sets the point)\b/.test(rule)) {
    return { kind: "pointSet" };
  }
  if (/\b(?:while|when) (?:the )?point is on\b/.test(rule)) return { kind: "pointOn" };
  if (/\b(?:on|during) (?:the )?come\s*out\b/.test(rule)) return { kind: "comeout" };
  if (/\brolls?\b/.test(scope)) {
    const nums = uniqNums(numbersIn(stripCounts(scope)));
    return { kind: "roll", number: nums[0], numbers: nums.length ? nums : undefined };
  }
  let nums: number[] = boxesIn(scope);
  if (!nums.length && /\binsides?\b/.test(scope)) nums = [5, 6, 8, 9];
  if (!nums.length && /\bacross\b/.test(scope)) nums = [...BOXES];
  if (!nums.length && /\boutside\b/.test(scope)) nums = [4, 5, 9, 10];
  if (!nums.length && (/\b(both|either|them|all)\b/.test(rule) || hits > 0 || /\b(it|that)\b/.test(rule))) {
    nums = betNumbers.filter(isBox);
  }
  nums = uniqNums(nums);
  if (hits) {
    const hitsMode = hitsModeIn(rule);
    const hitsCountOnly = hitsCountOnlyIn(rule);
    return {
      kind: "hitsCount",
      number: nums[0],
      numbers: nums.length ? nums : undefined,
      hits,
      ...(hitsMode ? { hitsMode } : {}),
      ...(hitsCountOnly ? { hitsCountOnly } : {}),
    };
  }
  return { kind: "hit", number: nums[0], numbers: nums.length ? nums : undefined };
}

function finishTarget(
  kind: BetKind,
  boxes: Box[],
): Pick<StrategyAction, "target" | "number" | "numbers"> {
  const nums = [...new Set(boxes)];
  if (kind === "field" || kind === "pass" || kind === "dont") return { target: kind };
  if (kind === "come") {
    if (nums.length > 1) return { target: "come", number: nums[0], numbers: nums };
    if (nums.length === 1) return { target: "come", number: nums[0] };
    return { target: "come" };
  }
  if (kind === "dc") {
    if (nums.length > 1) return { target: "dc", number: nums[0], numbers: nums };
    if (nums.length === 1) return { target: "dc", number: nums[0] };
    return { target: "dc" };
  }
  if (kind === "hard") {
    const h = nums.filter(isHardWay);
    if (h.length > 1) return { target: "hard", number: h[0], numbers: h };
    if (h.length === 1) return { target: "hard", number: h[0] };
    return { target: "this" };
  }
  const use = kind === "buy" ? nums.filter((n) => BUY_BOXES.includes(n)) : nums;
  const picked = use.length ? use : nums;
  if (picked.length > 1) return { target: kind, number: picked[0], numbers: picked };
  if (picked.length === 1) return { target: kind, number: picked[0] };
  return { target: "this" };
}

function buildTarget(
  rule: string,
  betText: string,
  when: StrategyWhen,
  made: StartBet[],
): Pick<StrategyAction, "target" | "number" | "numbers"> {
  const { action } = splitTriggerAction(rule);
  const spoken = action.trim() ? action : rule;
  const actionBoxes = boxesIn(spoken);
  const whenBoxes = (when.numbers ?? (when.number != null ? [when.number] : [])).filter(isBox);
  const kindFromBet = (named: Box[]): BetKind => {
    if (named.length === 1) {
      const owner = made.find((b) => b.number === named[0]);
      if (
        owner &&
        (owner.kind === "buy" || owner.kind === "lay" || owner.kind === "hard" || owner.kind === "place" || owner.kind === "come")
      ) {
        return owner.kind;
      }
    }
    if (/\bbuy\b/.test(betText) || /\bbuy\b/.test(spoken)) return "buy";
    if (/\blay\b/.test(betText) || /\blay\b/.test(spoken)) return "lay";
    if (/\bhard\b/.test(betText) || /\bhard\b/.test(spoken)) return "hard";
    if (/\bcome\s+bets?\b/.test(betText)) return "come";
    return "place";
  };
  if (when.kind === "lose") {
    const trigger = splitTriggerAction(rule).trigger || rule;
    if (/\bfield\b/.test(trigger)) return { target: "field" };
    if (/\b(?:don't|dont)\s+come\b/.test(trigger)) return { target: "dc" };
    if (/\bhard\b/.test(trigger)) {
      const named = boxesIn(trigger).filter(isHardWay);
      return finishTarget("hard", named.length ? named : whenBoxes);
    }
  }
  if (/\b(?:the\s+)?number that hit\b/.test(spoken)) return { target: "this" };
  if (/\ball bets\b/.test(spoken)) return { target: "all" };
  if (/\bfield\b/.test(spoken)) return { target: "field" };
  if (/\b(?:don't|dont)\s+come\b/.test(spoken)) return finishTarget("dc", actionBoxes);
  if (/\b(?:don't|dont)\b/.test(spoken) && /\bpass\b/.test(spoken)) return { target: "dont" };
  if (/\bpass\b/.test(spoken)) return { target: "pass" };
  if (/\bhard\b/.test(spoken)) {
    const named = actionBoxes.length ? actionBoxes : hardMentions(spoken);
    return finishTarget("hard", named.length ? named : whenBoxes);
  }
  if (/\bcome\b/.test(spoken) && !/\bcome\s*out\b/.test(spoken) && !/\b(?:don't|dont)\s+come\b/.test(spoken)) {
    return finishTarget("come", actionBoxes);
  }
  if (/\bbuy\b/.test(spoken)) return finishTarget("buy", actionBoxes.length ? actionBoxes : whenBoxes);
  if (/\blay\b/.test(spoken)) return finishTarget("lay", actionBoxes.length ? actionBoxes : whenBoxes);
  if (/\b(both|them)\b/.test(spoken) && whenBoxes.length > 1) return finishTarget(kindFromBet(whenBoxes), whenBoxes);
  if (/\b(either|it)\b/.test(spoken)) {
    if (whenBoxes.length === 1) return finishTarget(kindFromBet(whenBoxes), whenBoxes);
    return { target: "this" };
  }
  if (/\bplace\b/.test(spoken)) return finishTarget("place", actionBoxes.length ? actionBoxes : whenBoxes);
  if (/\bput\s+up\b/.test(spoken) && actionBoxes.length) return finishTarget("place", actionBoxes);
  if (actionBoxes.length) return finishTarget(kindFromBet(actionBoxes), actionBoxes);
  if (whenBoxes.length) return finishTarget(kindFromBet(whenBoxes), whenBoxes);
  if (/\b(it|that bet)\b/.test(spoken)) return { target: "this" };
  return { target: "all" };
}

function pointsKey(points?: Box[]): string {
  return points?.length ? points.join(",") : "";
}

function pushBet(
  list: StartBet[],
  kind: BetKind,
  phase: BetPhase,
  extra: Partial<StartBet> = {},
) {
  const key = `${kind}-${extra.number ?? ""}-${phase}-${pointsKey(extra.onPoints)}`;
  const existing = list.find(
    (b) => `${b.kind}-${b.number ?? ""}-${b.phase}-${pointsKey(b.onPoints)}` === key,
  );
  if (existing) {
    if (extra.dollars && !existing.dollars) existing.dollars = extra.dollars;
    if (extra.oddsDollars && !existing.oddsDollars) existing.oddsDollars = extra.oddsDollars;
    if (extra.oddsByPoint && !existing.oddsByPoint) existing.oddsByPoint = extra.oddsByPoint;
    if (extra.onPoints?.length && !existing.onPoints?.length) existing.onPoints = extra.onPoints;
    if (extra.odds === false) existing.odds = false;
    return;
  }
  list.push(startBet(kind, phase, extra));
}

type MoneyBook = { byKey: Map<string, number>; flat: Map<string, number> };

function bookMoney(tagged: string): MoneyBook {
  const byKey = new Map<string, number>();
  const flat = new Map<string, number>();
  const specs: { re: RegExp; kind: string }[] = [
    { re: /\b(?:don't|dont)\s+pass\b|\bdark\s+side\b/gi, kind: "dont" },
    { re: /\b(?:don't|dont)\s+come\b/gi, kind: "dc" },
    { re: /\bpass\s+line\b|\bpass\b/gi, kind: "pass" },
    { re: /\bplace\b/gi, kind: "place" },
    { re: /\bbuy\b/gi, kind: "buy" },
    { re: /\blay\b/gi, kind: "lay" },
    { re: /\bhard(?:\s*ways?)?\b/gi, kind: "hard" },
    { re: /\bcome\s+bets?\b|\bcome\s+with\b|\bcome\b(?!\s*out)/gi, kind: "come" },
    { re: /\bfield\b/gi, kind: "field" },
    { re: /\biron\s*cross\b/gi, kind: "iron" },
    { re: /\binsides?\b/gi, kind: "inside" },
    { re: /\bacross\b/gi, kind: "across" },
    { re: /\boutside\b/gi, kind: "outside" },
    { re: /\b(?:3|three)[-\s]?point\s+molly\b|\bmolly\b/gi, kind: "molly" },
  ];
  const hits: { index: number; end: number; kind: string }[] = [];
  for (const spec of specs) {
    spec.re.lastIndex = 0;
    let found: RegExpExecArray | null;
    while ((found = spec.re.exec(tagged))) {
      hits.push({ index: found.index, end: found.index + found[0].length, kind: spec.kind });
    }
  }
  hits.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept: { index: number; end: number; kind: string }[] = [];
  for (const hit of hits) {
    if (kept.some((prev) => hit.index < prev.end && hit.end > prev.index)) continue;
    kept.push(hit);
  }
  const raw: string[] = [];
  for (let i = 0; i < kept.length; i++) {
    const from = i === 0 ? 0 : kept[i].index;
    const to = i + 1 < kept.length ? kept[i + 1].index : tagged.length;
    raw.push(tagged.slice(from, to));
  }
  for (let i = 0; i < raw.length - 1; i++) {
    const moved = raw[i].match(/^(.*?)(«\d+»\s*)$/);
    if (!moved) continue;
    if (/\b(?:for|at|on|the|a)\s*$/i.test(moved[1])) continue;
    raw[i] = moved[1];
    raw[i + 1] = `${moved[2]}${raw[i + 1]}`;
  }
  if (!kept.length) {
    applySegmentMoney("place", tagged, byKey, flat);
    return { byKey, flat };
  }
  kept.forEach((hit, i) => applySegmentMoney(hit.kind, raw[i] ?? "", byKey, flat));
  for (let i = 0; i < kept.length - 1; i++) {
    const prevAmounts = [...(raw[i].match(/«(\d+)»/g) ?? [])];
    const nextHasAmount = /«\d+»/.test(raw[i + 1] ?? "");
    if (nextHasAmount || prevAmounts.length !== 1) continue;
    if (!/\band\s*$/i.test(raw[i].trim())) continue;
    const shared = Number(prevAmounts[0].replace(/[«»]/g, ""));
    applySegmentMoney(kept[i + 1].kind, `«${shared}» ${raw[i + 1]}`, byKey, flat);
  }
  return { byKey, flat };
}

function applySegmentMoney(kind: string, text: string, byKey: Map<string, number>, flat: Map<string, number>) {
  const tokens = [...text.matchAll(/«(\d+)»/g)].map((m) => Number(m[1]));
  const only = tokens.length === 1 ? tokens[0] : undefined;
  if (only != null && kind === "iron") {
    for (const n of [5, 6, 8]) byKey.set(`place:${n}`, only);
    flat.set("field", only);
    return;
  }
  if (only != null && kind === "inside") {
    for (const n of [5, 6, 8, 9]) byKey.set(`place:${n}`, only);
    return;
  }
  if (only != null && kind === "across") {
    for (const n of [4, 5, 6, 8, 9, 10]) byKey.set(`place:${n}`, only);
    return;
  }
  if (only != null && kind === "outside") {
    for (const n of [4, 5, 9, 10]) byKey.set(`place:${n}`, only);
    return;
  }
  if (kind === "molly") {
    const odds = text.match(/«(\d+)»\s*odds|\bodds(?:\s+of)?\s*«(\d+)»/i);
    const oddsValue = odds ? Number(odds[1] || odds[2]) : undefined;
    const flats = tokens.filter((n) => n !== oddsValue);
    if (flats.length === 1) {
      flat.set("pass", flats[0]);
      flat.set("come", flats[0]);
      flat.set("molly", flats[0]);
    }
    return;
  }
  const num = `(?:${NUM_SRC})`;
  const sep = `(?:\\s*,\\s*(?:and\\s+)?|\\s+(?:and|&)\\s+)`;
  const list = `((?:${num})(?:${sep}${num})*)`;
  const assign = (amt: number, tokens: string) => {
    for (const n of numbersIn(tokens)) {
      if (kind === "hard" && !isHardWay(n)) continue;
      if ((kind === "place" || kind === "buy" || kind === "lay") && !isBox(n)) continue;
      byKey.set(`${kind}:${n}`, amt);
    }
  };
  let rest = text.replace(new RegExp(`«(\\d+)»\\s*(?:on|for)\\s*(?:the\\s+|a\\s+)?${list}`, "gi"), (_all, amt: string, tokens: string) => {
    assign(Number(amt), tokens);
    return " ";
  });
  rest = rest.replace(new RegExp(`${list}\\s*(?:for|at)\\s*«(\\d+)»`, "gi"), (_all, tokens: string, amt: string) => {
    assign(Number(amt), tokens);
    return " ";
  });
  const loose: number[] = [];
  rest.replace(/«(\d+)»/g, (_all, amt: string) => {
    loose.push(Number(amt));
    return "";
  });
  const odds = text.match(/«(\d+)»\s*odds|\bodds\s*«(\d+)»/i);
  const oddsValue = odds ? Number(odds[1] || odds[2]) : undefined;
  const free = loose.filter((n) => n !== oddsValue);
  const bare = text.replace(/«\d+»/g, " ");
  const mentioned = numbersIn(bare).filter((n) => {
    if (kind === "hard") return isHardWay(n);
    if (kind === "place" || kind === "buy" || kind === "lay") return isBox(n);
    return false;
  });
  const hardways = kind === "hard" && mentioned.length === 0 && /\bhard\s*ways?\b|\bhardways?\b/.test(bare);
  const missing = mentioned.filter((n) => !byKey.has(`${kind}:${n}`));
  if (hardways && free.length === 1) {
    for (const n of [4, 6, 8, 10]) byKey.set(`hard:${n}`, free[0]);
    flat.set("hard", free[0]);
  } else if (free.length === 1 && missing.length) {
    for (const n of missing) byKey.set(`${kind}:${n}`, free[0]);
  } else if (!mentioned.length && free.length >= 1) {
    flat.set(kind, free[0]);
  }
}

function noOddsSaid(t: string): boolean {
  return /\bno odds\b|\bflat only\b/.test(t);
}

/** Dollar amount named as odds, not the flat wager. */
function oddsDollarsIn(tagged: string): number | undefined {
  const m = tagged.match(/«(\d+)»\s*odds\b|\bodds(?:\s+of)?\s*«(\d+)»/i);
  if (!m) return undefined;
  const n = Number(m[1] || m[2]);
  return n > 0 ? n : undefined;
}

const PAIR_SRC = [
  "(?:4|four)\\s*(?:/|-|and|&)\\s*(?:10|ten)",
  "(?:10|ten)\\s*(?:/|-|and|&)\\s*(?:4|four)",
  "(?:5|five)\\s*(?:/|-|and|&)\\s*(?:9|nine)",
  "(?:9|nine)\\s*(?:/|-|and|&)\\s*(?:5|five)",
  "(?:6|six)\\s*(?:/|-|and|&)\\s*(?:8|eight)",
  "(?:8|eight)\\s*(?:/|-|and|&)\\s*(?:6|six)",
].join("|");

function pairFromPhrase(text: string): OddsPair | null {
  const nums = numbersIn(text).filter(isBox);
  if (nums.length === 1) return oddsPairFor(nums[0]);
  if (nums.length !== 2) return null;
  const a = oddsPairFor(nums[0]);
  return a === oddsPairFor(nums[1]) ? a : null;
}

function rememberPair(into: OddsByPoint, pair: OddsPair | null, amount: number) {
  if (!pair || !(amount > 0)) return;
  into[pair] = amount;
}

/**
 * Pull by-point odds out of one clause or bet segment.
 * "$20 odds on 4 and 10, $30 on 5 and 9" becomes pair amounts, and those
 * numbers are stripped so they cannot turn into Place 4 / Place 10.
 * Continuation amounts stay on the same odds run so they do not jump to a later bet.
 */
export function extractByPointOdds(tagged: string): { rest: string; oddsByPoint: OddsByPoint | null } {
  const pair = `(${PAIR_SRC})`;
  const found: OddsByPoint = {};
  const run = new RegExp(
    `(?:«(\\d+)»\\s*odds\\s+on|\\bodds(?:\\s+of)?\\s*«(\\d+)»\\s+on)\\s*(?:the\\s+)?${pair}(?:\\s*(?:,\\s*and|,|and)\\s*«(\\d+)»\\s+on\\s+(?:the\\s+)?${pair})*`,
    "gi",
  );
  const rest = tagged.replace(run, (all) => {
    const first = all.match(
      new RegExp(`(?:«(\\d+)»\\s*odds\\s+on|\\bodds(?:\\s+of)?\\s*«(\\d+)»\\s+on)\\s*(?:the\\s+)?${pair}`, "i"),
    );
    if (first) rememberPair(found, pairFromPhrase(first[3] ?? ""), Number(first[1] || first[2] || 0));
    const more = new RegExp(`«(\\d+)»\\s+on\\s+(?:the\\s+)?${pair}`, "gi");
    let extra: RegExpExecArray | null;
    while ((extra = more.exec(all))) {
      rememberPair(found, pairFromPhrase(extra[2] ?? ""), Number(extra[1] ?? 0));
    }
    return " ";
  });
  if (!Object.keys(found).length) return { rest: tagged, oddsByPoint: null };
  return {
    rest: rest.replace(/\s+/g, " ").trim(),
    oddsByPoint: cleanOddsByPoint(found) ?? {},
  };
}

/** Slice one clause into the same bet segments money booking uses. */
function betSegments(tagged: string): { kind: string; text: string }[] {
  const specs: { re: RegExp; kind: string }[] = [
    { re: /\b(?:don't|dont)\s+pass\b|\bdark\s+side\b/gi, kind: "dont" },
    { re: /\b(?:don't|dont)\s+come\b/gi, kind: "dc" },
    { re: /\bpass\s+line\b|\bpass\b/gi, kind: "pass" },
    { re: /\bcome\s+bets?\b|\bcome\s+with\b|\bcome\b(?!\s*out)/gi, kind: "come" },
    { re: /\b(?:3|three)[-\s]?point\s+molly\b|\bmolly\b/gi, kind: "molly" },
  ];
  const hits: { index: number; end: number; kind: string }[] = [];
  for (const spec of specs) {
    spec.re.lastIndex = 0;
    let found: RegExpExecArray | null;
    while ((found = spec.re.exec(tagged))) {
      hits.push({ index: found.index, end: found.index + found[0].length, kind: spec.kind });
    }
  }
  hits.sort((a, b) => a.index - b.index || b.end - a.end);
  const kept: { index: number; end: number; kind: string }[] = [];
  for (const hit of hits) {
    if (kept.some((prev) => hit.index < prev.end && hit.end > prev.index)) continue;
    kept.push(hit);
  }
  return kept.map((hit, i) => ({
    kind: hit.kind,
    text: tagged.slice(i === 0 ? 0 : hit.index, i + 1 < kept.length ? kept[i + 1].index : tagged.length),
  }));
}

function segmentFor(tagged: string, kind: string): string {
  return betSegments(tagged).find((s) => s.kind === kind)?.text ?? tagged;
}

function lineOddsExtra(segment: string, oddsByPoint?: OddsByPoint | null): Partial<StartBet> {
  if (noOddsSaid(segment)) return { odds: false };
  if (oddsByPoint) return { odds: true, oddsByPoint };
  const oddsDollars = oddsDollarsIn(segment);
  return oddsDollars ? { odds: true, oddsDollars } : { odds: true };
}

function booked(book: MoneyBook, kind: string, n?: number): number | undefined {
  if (n != null && book.byKey.has(`${kind}:${n}`)) return book.byKey.get(`${kind}:${n}`);
  if (book.flat.has(kind)) return book.flat.get(kind);
  return undefined;
}

const POINT_WORD = "(?:4|5|6|8|9|10|four|five|six|eight|nine|ten)";
const POINT_LIST = `${POINT_WORD}(?:\\s*(?:,|or|and|/|&)\\s*${POINT_WORD})*`;
const POINT_SCOPE_RE = new RegExp(
  `\\b(?:if|when|while)\\s+(?:the\\s+)?point\\s+is\\s+(?!on\\b|set\\b|made\\b|established\\b)(${POINT_LIST})\\b`,
  "i",
);

/** Pull "if/when/while the point is 6" (or 4 or 10) out so those numbers are not bets. */
export function extractPointScope(text: string): { rest: string; points: Box[] | null } {
  const m = text.match(POINT_SCOPE_RE);
  if (!m) return { rest: text, points: null };
  const points = uniqBox(numbersIn(m[1]).filter(isBox));
  if (!points.length) return { rest: text, points: null };
  const rest = text
    .replace(POINT_SCOPE_RE, " ")
    .replace(/\s+/g, " ")
    .replace(/^[,.\s]+|[,.\s]+$/g, "")
    .trim();
  return { rest, points };
}

function putUpDollarsIn(tagged: string): number | undefined {
  const taggedAmt = tagged.match(/«(\d+)»/);
  if (taggedAmt) {
    const n = Number(taggedAmt[1]);
    return n > 0 ? n : undefined;
  }
  return undefined;
}

function meaningful(s: string): boolean {
  const stop = new Set([
    "a", "an", "the", "and", "or", "on", "to", "for", "of", "my", "me", "i",
    "please", "just", "then", "with", "it", "that", "this", "when", "if", "after", "once",
  ]);
  return s
    .toLowerCase()
    .replace(/[^a-z0-9$]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .some((w) => !stop.has(w));
}

function betNumbersFrom(text: string): Box[] {
  let place: number[] = [];
  if (has(text, /\biron\s*cross\b/)) place = [5, 6, 8];
  if (has(text, /\binsides?\b/)) place = [...place, 5, 6, 8, 9];
  if (has(text, /\b(across|all across|place across)\b/)) place = [...place, ...BOXES];
  if (has(text, /\boutside\b/)) place = [...place, 4, 5, 9, 10];
  const plain = withoutHardPhrases(text);
  if (has(plain, /\bplace\b/)) place = [...place, ...boxesIn(plain)];
  if (has(plain, /\b(?:6|six)\s*(?:and|&|\/)\s*(?:8|eight)\b/) && !has(text, /\bhard\b/)) {
    place = [...place, 6, 8];
  }
  return uniqBox(place);
}

/** One spoken/typed clip → bets and if/when rules. */
export function parseStrategyText(raw: string): ParsedStrategy {
  const cleaned = raw
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

  const { text, amounts } = maskMoney(cleaned);
  const comeout: StartBet[] = [];
  const point: StartBet[] = [];
  const rules: StrategyRule[] = [];
  const unparsed: string[] = [];
  let pass = false;
  let dont = false;
  let field = false;
  let place: Box[] = [];
  let sawMolly = false;
  let carried: BetPhase | null = null;
  const cursor = { i: 0 };

  for (const clause of splitClauses(text)) {
    const tagged = tagAmounts(clause, amounts, cursor);
    const display = tagged.replace(/«(\d+)»/g, (_a, n: string) => `$${n}`);
    const pointDoClause = Boolean(pointDoKind(tagged));
    const layOddsFallback = bareLayOdds(tagged);
    const clauseOdds =
      pointDoClause || layOddsFallback ? { rest: tagged, oddsByPoint: null } : extractByPointOdds(tagged);
    const spokenOdds = clauseOdds.oddsByPoint ? clauseOdds.rest : tagged;
    const scoped = extractPointScope(spokenOdds);
    const spokenRaw = scoped.points ? scoped.rest : spokenOdds;
    // Only a real if/when press may consume a dollar amount. "Place 6, press $5" keeps main's $5 on Place 6.
    const spoken = hasTrigger(spokenRaw) ? stripAllPressAmounts(spokenRaw) : spokenRaw;
    const money = bookMoney(spoken);
    const bound = bindAmounts(spoken);
    const body = bound.text;
    const explicit = phaseOf(body);
    const phase: BetPhase = scoped.points
      ? "point"
      : explicit ?? (carried === "comeout" && hasPointLanguage(body) ? "point" : carried ?? "point");
    if (explicit) carried = explicit;
    else if (hasPointLanguage(body) || scoped.points) carried = phase;

    const pointDo = pointDoAction(tagged, body, bound.loose, {
      pass: pass || strategyHasPassLine(comeout, point),
      dont: dont || strategyHasDontLine(comeout, point),
    });
    const spokenBets = pointDo ? stripPointDoPhrases(body) : body;
    const split = splitBetAndRule(pointDo ? spokenBets : body);
    const scopedAct = scoped.points ? actionKind(body) : null;
    const scopedAction =
      Boolean(scoped.points) &&
      Boolean(scopedAct) &&
      scopedAct !== "unsupported" &&
      !hasTrigger(body) &&
      !hasRollTrigger(body);
    const onPoints = scoped.points ?? undefined;
    const betText = scopedAction ? "" : split.rule ? split.bet : spokenBets;
    const workingComeout = has(body, /\bworking\b/) && has(body, /\bcome\s*out\b/);
    let madeBet = false;
    let madeRule = false;

    if (has(betText, /\b(?:3|three)[-\s]?point\s+molly\b|\bmolly\b/)) {
      sawMolly = true;
      pass = true;
      const dollars = booked(money, "pass") ?? booked(money, "molly");
      const mollySeg = extractByPointOdds(segmentFor(tagged, "molly"));
      const mollyOdds = lineOddsExtra(mollySeg.rest, mollySeg.oddsByPoint ?? clauseOdds.oddsByPoint);
      pushBet(comeout, "pass", "comeout", { ...mollyOdds, dollars });
      pushBet(point, "come", "point", {
        ...mollyOdds,
        dollars: booked(money, "come") ?? dollars,
        onPoints,
      });
      madeBet = true;
    }

    const hard = hardMentions(betText);
    const places = betNumbersFrom(betText);
    const buySource = boxesIn(withoutHardPhrases(betText)).filter((n) => BUY_BOXES.includes(n));
    const buyNums: Box[] = has(betText, /\bbuy\b/)
      ? buySource.length
        ? buySource
        : places.filter((n) => BUY_BOXES.includes(n)).length
          ? places.filter((n) => BUY_BOXES.includes(n))
          : [4, 10]
      : [];
    const laySource = boxesIn(withoutHardPhrases(betText));
    const laySaid =
      layOddsFallback ||
      (has(betText, /\blay\b/) && !has(betText, /\blay\s+odds\b/) && !has(tagged, /\blay\s+odds\b/));
    const layNums: Box[] = laySaid ? (laySource.length ? laySource : [...BOXES]) : [];
    const clauseField = has(betText, /\bfield\b/) || has(betText, /\biron\s*cross\b/);
    const dark = has(betText, /\b(don't\s+pass|dont\s+pass|dark\s+side)\b/);
    const right =
      has(betText, /\b(pass\s+line|pass\s+and\s+odds|pass\s+with\s+odds)\b/) ||
      (has(betText, /\bpass\b/) && !has(betText, /\bdon't\b|\bdont\b/) && !has(betText, /\bpress\b/));
    const dontCome = has(betText, /\b(?:don't|dont)\s+come\b/);
    const come =
      !dontCome &&
      (has(betText, /\bcome\s+bets?\b/) ||
        has(betText, /\bcome\s+with\s+odds\b/) ||
        (has(betText, /\bcome\b/) && !has(betText, /\bcome\s*out\b/)));

    const dest = phase === "comeout" ? comeout : point;
    if (clauseField) {
      field = true;
      pushBet(dest, "field", phase, { dollars: booked(money, "field"), onPoints });
      madeBet = true;
    }
    if (dark) {
      dont = true;
      const dontOdds = extractByPointOdds(segmentFor(tagged, "dont"));
      pushBet(comeout, "dont", "comeout", {
        ...lineOddsExtra(dontOdds.rest, dontOdds.oddsByPoint ?? clauseOdds.oddsByPoint),
        dollars: booked(money, "dont"),
      });
      madeBet = true;
    } else if (right) {
      pass = true;
      const passOdds = extractByPointOdds(segmentFor(tagged, "pass"));
      pushBet(comeout, "pass", "comeout", {
        ...lineOddsExtra(passOdds.rest, passOdds.oddsByPoint),
        dollars: booked(money, "pass"),
      });
      madeBet = true;
    }
    if (!has(betText, /\bbuy\b/) && !has(betText, /\blay\b/)) {
      for (const n of places) {
        place = uniqBox([...place, n]);
        pushBet(dest, "place", phase, {
          number: n,
          workingComeout,
          dollars: booked(money, "place", n),
          onPoints,
        });
        madeBet = true;
      }
    }
    for (const n of buyNums) {
      pushBet(dest, "buy", phase, {
        number: n,
        workingComeout,
        dollars: booked(money, "buy", n),
        onPoints,
      });
      madeBet = true;
    }
    for (const n of layNums) {
      const pairDollars = layOddsFallback && !hasTrigger(tagged) ? layOddsDollars(tagged, n) : undefined;
      pushBet(dest, "lay", phase, {
        number: n,
        workingComeout,
        dollars: booked(money, "lay", n) ?? pairDollars,
        onPoints,
      });
      madeBet = true;
    }
    for (const n of hard) {
      pushBet(dest, "hard", phase, {
        number: n,
        workingComeout,
        odds: false,
        dollars: booked(money, "hard", n),
        onPoints,
      });
      madeBet = true;
    }
    if (come && !sawMolly) {
      const comeSeg = extractByPointOdds(segmentFor(tagged, "come"));
      pushBet(point, "come", "point", {
        ...(noOddsSaid(comeSeg.rest) ? { odds: false } : lineOddsExtra(comeSeg.rest, comeSeg.oddsByPoint)),
        dollars: booked(money, "come"),
        onPoints,
      });
      madeBet = true;
    }
    if (dontCome) {
      const dcSeg = extractByPointOdds(segmentFor(tagged, "dc"));
      pushBet(point, "dc", "point", {
        ...(noOddsSaid(dcSeg.rest) ? { odds: false } : lineOddsExtra(dcSeg.rest, dcSeg.oddsByPoint)),
        dollars: booked(money, "dc"),
        onPoints,
      });
      madeBet = true;
    }

    if (clauseOdds.oddsByPoint) {
      const named = [...comeout, ...point].find(
        (b) => (b.kind === "pass" || b.kind === "dont" || b.kind === "come") && b.oddsByPoint,
      );
      if (!named) {
        const host =
          [...comeout, ...point].find((b) => b.kind === "dont") ??
          [...comeout, ...point].find((b) => b.kind === "pass") ??
          [...comeout, ...point].find((b) => b.kind === "come");
        if (host) {
          host.odds = true;
          host.oddsByPoint = clauseOdds.oddsByPoint;
          host.oddsDollars = undefined;
        } else {
          pass = true;
          pushBet(comeout, "pass", "comeout", { odds: true, oddsByPoint: clauseOdds.oddsByPoint });
        }
        madeBet = true;
      }
    }

    if (pointDo) {
      const when = hasTrigger(body)
        ? buildWhen(body, [])
        : scoped.points
          ? { kind: "pointOn" as const, onlyOnPoints: scoped.points ?? undefined }
          : { kind: "pointSet" as const };
      if (scoped.points && when.kind !== "pointSet") when.onlyOnPoints = scoped.points;
      rules.push({
        id: rid(),
        when,
        action: pointDo,
        note: raw.trim(),
      });
      madeRule = true;
    } else if (split.unsupported && split.rule && !scopedAction) {
      unparsed.push(displayOf(split.rule, display));
    } else if (split.rule || scopedAction) {
      const ruleText = scopedAction ? body : split.rule ?? body;
      const act = actionKind(ruleText);
      if (act && act !== "unsupported") {
        const existing = [...comeout, ...point]
          .map((b) => b.number)
          .filter((n): n is Box => n != null && isBox(n));
        const betNums = uniqNums([
          ...places,
          ...buyNums,
          ...layNums,
          ...hard,
          ...boxesIn(betText),
          ...existing,
        ]);
        const when = scopedAction
          ? { kind: "pointOn" as const, onlyOnPoints: scoped.points ?? undefined }
          : buildWhen(ruleText, betNums);
        if (scoped.points && when.kind !== "pointSet") when.onlyOnPoints = scoped.points;
        const hitNums = when.numbers?.length ? when.numbers : when.number != null ? [when.number] : [];
        if (when.kind === "hitsCount" && !hitNums.length) {
          unparsed.push(display);
        } else {
          const target = buildTarget(ruleText, betText, when, [...comeout, ...point]);
          if (
            (target.target === "place" || target.target === "buy" || target.target === "lay" || target.target === "hard") &&
            target.number == null &&
            !(target.numbers && target.numbers.length)
          ) {
            target.target = "this";
          }
          const doRegion = ruleDoRegion(ruleText);
          const doClauses = splitDoClauses(doRegion || ruleText);
          const built: StrategyAction[] = [];
          const dropped: string[] = [];
          for (const clause of doClauses.length ? doClauses : [ruleText]) {
            const oddsDown = oddsTakeDownAction(clause, {
              pass: pass || strategyHasPassLine(comeout, point),
              dont: dont || strategyHasDontLine(comeout, point),
            });
            if (oddsDown) {
              built.push(oddsDown);
              continue;
            }
            if (/\bcome\s+odds\b/.test(clause) && /\b(?:take|pull)\b/.test(clause)) {
              dropped.push(clause);
              continue;
            }
            const doAct = actionKind(clause);
            if (!doAct || doAct === "unsupported" || !DO_FRAGMENT.test(clause)) {
              dropped.push(clause);
              continue;
            }
            const targetSource =
              !clauseNamesOwnTarget(clause) && ruleNamesSharedBet(ruleText) ? ruleText : clause;
            const doTarget = buildTarget(targetSource, betText, when, [...comeout, ...point]);
            if (
              (doTarget.target === "place" ||
                doTarget.target === "buy" ||
                doTarget.target === "lay" ||
                doTarget.target === "hard") &&
              doTarget.number == null &&
              !(doTarget.numbers && doTarget.numbers.length)
            ) {
              doTarget.target = "this";
            }
            const dollars = doAct === "putUp" ? putUpDollarsIn(clause) ?? putUpDollarsIn(spoken) : undefined;
            const pressParsed =
              doAct === "press"
                ? pressNumberParse(clause).numbers.length
                  ? pressNumberParse(clause)
                  : pressNumberParse(tagged)
                : { numbers: [] as Box[] };
            if (pressParsed.leftover) dropped.push(pressParsed.leftover);
            const pressAmountsByNumber = doAct === "press" ? pressParsed.amounts : undefined;
            const pressAmount =
              doAct === "press" && !pressAmountsByNumber
                ? pressParsed.amount ?? pressAmountIn(clause) ?? pressAmountIn(tagged)
                : undefined;
            const pressTimes = doAct === "press" ? pressTimesIn(clause) ?? pressTimesIn(tagged) : undefined;
            if (pressParsed.numbers.length) {
              if (doTarget.target !== "this" && doTarget.target !== "all") {
                doTarget.number = pressParsed.numbers[0];
                if (pressParsed.numbers.length > 1) doTarget.numbers = pressParsed.numbers;
                else delete doTarget.numbers;
              }
            } else if (pressAmountsByNumber) {
              const named = BOXES.filter((n) => pressAmountsByNumber[n] && pressAmountsByNumber[n]! > 0);
              if (named.length && doTarget.target !== "this" && doTarget.target !== "all") {
                doTarget.number = named[0];
                if (named.length > 1) doTarget.numbers = named;
                else delete doTarget.numbers;
              }
            }
            built.push({
              kind: doAct,
              ...doTarget,
              ...(dollars ? { dollars } : {}),
              ...(pressAmount ? { pressAmount } : {}),
              ...(pressAmountsByNumber ? { pressAmountsByNumber } : {}),
              ...(pressTimes ? { pressTimes } : {}),
            });
            if (!(doAct === "putUp" && scoped.points)) {
              ensureTargetBet(doTarget, when, comeout, point, phase);
            }
          }
          if (!built.length) {
            unparsed.push(display);
          } else {
            const rule: StrategyRule = {
              id: rid(),
              when,
              action: built[0]!,
              note: raw.trim(),
            };
            rules.push(built.length > 1 ? withRuleActions(rule, built) : rule);
            madeRule = true;
            for (const bit of dropped) {
              if (bit && !unparsed.includes(bit)) unparsed.push(bit);
            }
            const storedPress = built.some(
              (item) =>
                item.kind === "press" &&
                (item.pressAmount || item.pressAmountsByNumber || item.pressTimes),
            );
            const storedPut = built.some((item) => item.kind === "putUp" && item.dollars);
            if (!dropped.length && /\$\d+/.test(ruleSlice(display, ruleText)) && !storedPut && !storedPress) {
              unparsed.push(ruleSlice(display, ruleText));
            }
          }
        }
      }
    }

    if (!madeBet && !madeRule && meaningful(display) && !split.unsupported && !unparsed.includes(display)) {
      unparsed.push(display);
    }
  }

  let name = grabName(cleaned);
  if (!name) {
    if (sawMolly) name = "Three Point Molly";
    else if (has(cleaned, /\biron\s*cross\b/)) name = "Iron Cross";
    else if (dont) name = "Don't Pass";
    else if (place.length === 2 && place.includes(6) && place.includes(8)) name = "Place 6 & 8";
    else if (point.concat(comeout).filter((b) => b.kind === "hard").length === 1) {
      const h = point.concat(comeout).find((b) => b.kind === "hard");
      name = h?.number ? `Hard ${h.number}` : "";
    } else name = "";
  }

  alignTakeDownLineSide(rules, comeout, point, pass, dont);

  return {
    name,
    pass,
    dont,
    field,
    place,
    comeout,
    point,
    rules,
    instructions: raw.trim() ? [raw.trim()] : [],
    unparsed,
  };
}

function isTakeDownPointOdds(action: StrategyAction): boolean {
  if (action.kind !== "pointOdds" || action.oddsAdjust === "add") return false;
  const amounts = action.amountsByPair;
  return Boolean(
    amounts && amounts["4/10"] === 0 && amounts["5/9"] === 0 && amounts["6/8"] === 0,
  );
}

/** A take-down that did not name a side follows the strategy's only line bet. */
function alignTakeDownLineSide(
  rules: StrategyRule[],
  comeout: StartBet[],
  point: StartBet[],
  pass: boolean,
  dont: boolean,
) {
  const hasDont = dont || strategyHasDontLine(comeout, point);
  const hasPass = pass || strategyHasPassLine(comeout, point);
  if (!hasDont || hasPass) return;
  for (const rule of rules) {
    const actions = rule.actions?.length ? rule.actions : [rule.action];
    let changed = false;
    for (const action of actions) {
      if (!isTakeDownPointOdds(action)) continue;
      if (takeDownNamesPass(rule.note)) continue;
      if (action.lineSide === "dontPass" && action.target === "dont") continue;
      action.lineSide = "dontPass";
      action.target = "dont";
      changed = true;
    }
    if (changed && rule.actions?.length) rule.action = rule.actions[0]!;
  }
}

function displayOf(ruleBody: string, display: string): string {
  const idx = display.toLowerCase().lastIndexOf(ruleBody.slice(0, 12));
  if (idx >= 0) return display.slice(idx).trim();
  return ruleBody;
}

function ruleSlice(display: string, ruleBody: string): string {
  const head = ruleBody.slice(0, 8);
  const idx = display.toLowerCase().indexOf(head);
  return idx >= 0 ? display.slice(idx).trim() : display;
}

function hasKindNumber(comeout: StartBet[], point: StartBet[], kind: BetKind, number?: Box): boolean {
  return [...comeout, ...point].some((b) => b.kind === kind && (number == null || b.number === number));
}

function ensureTargetBet(
  target: Pick<StrategyAction, "target" | "number" | "numbers">,
  when: StrategyWhen,
  comeout: StartBet[],
  point: StartBet[],
  phase: BetPhase,
) {
  const boxes = (target.numbers?.length ? target.numbers : target.number != null ? [target.number] : []) as Box[];
  if (target.target === "pass" && !hasKindNumber(comeout, point, "pass")) {
    pushBet(comeout, "pass", "comeout", { odds: true });
  }
  if (target.target === "dont" && !hasKindNumber(comeout, point, "dont")) {
    pushBet(comeout, "dont", "comeout", { odds: true });
  }
  if (target.target === "field" && !hasKindNumber(comeout, point, "field")) {
    pushBet(phase === "comeout" ? comeout : point, "field", phase === "comeout" ? "comeout" : "point");
  }
  if (target.target === "come" && !boxes.length && !hasKindNumber(comeout, point, "come")) {
    pushBet(point, "come", "point", { odds: true });
  }
  if (target.target === "dc" && !boxes.length && !hasKindNumber(comeout, point, "dc")) {
    pushBet(point, "dc", "point", { odds: true });
  }
  if (target.target === "place") {
    for (const n of boxes) {
      if (!hasKindNumber(comeout, point, "place", n)) pushBet(point, "place", "point", { number: n });
    }
  }
  if (target.target === "buy") {
    for (const n of boxes.filter((x) => BUY_BOXES.includes(x))) {
      if (!hasKindNumber(comeout, point, "buy", n)) pushBet(point, "buy", "point", { number: n });
    }
  }
  if (target.target === "lay") {
    for (const n of boxes) {
      if (!hasKindNumber(comeout, point, "lay", n)) pushBet(point, "lay", "point", { number: n });
    }
  }
  if (target.target === "hard") {
    for (const n of boxes.filter(isHardWay)) {
      if (!hasKindNumber(comeout, point, "hard", n)) pushBet(point, "hard", "point", { number: n, odds: false });
    }
  }
  if (when.kind === "roll" && target.target === "field" && !hasKindNumber(comeout, point, "field")) {
    pushBet(point, "field", "point");
  }
}

export function normalizeParsed(p: ParsedStrategy): ParsedStrategy {
  const place = uniqBox((p.place ?? []).filter((n): n is Box => BOXES.includes(Number(n) as Box)));
  let pass = Boolean(p.pass);
  let dont = Boolean(p.dont);
  if (pass && dont) {
    dont = true;
    pass = false;
  }
  return {
    name: (p.name || "").trim().slice(0, 48),
    pass,
    dont,
    field: Boolean(p.field),
    place,
    comeout: p.comeout ?? [],
    point: p.point ?? [],
    rules: p.rules ?? [],
    instructions: p.instructions ?? [],
    unparsed: p.unparsed ?? [],
  };
}

export function mergeParsed(into: ParsedStrategy, add: ParsedStrategy): ParsedStrategy {
  const comeout = [...into.comeout];
  const point = [...into.point];
  for (const b of add.comeout) {
    if (!comeout.some((x) => x.kind === b.kind && x.number === b.number)) comeout.push(b);
  }
  for (const b of add.point) {
    if (
      !point.some(
        (x) =>
          x.kind === b.kind &&
          x.number === b.number &&
          pointsKey(x.onPoints) === pointsKey(b.onPoints),
      )
    ) {
      point.push(b);
    }
  }
  const unparsed = [...(into.unparsed ?? [])];
  for (const u of add.unparsed ?? []) {
    if (u && !unparsed.includes(u)) unparsed.push(u);
  }
  return {
    name: add.name || into.name,
    pass: into.pass || add.pass,
    dont: into.dont || add.dont,
    field: into.field || add.field,
    place: uniqBox([...into.place, ...add.place]),
    comeout,
    point,
    rules: [...into.rules, ...add.rules],
    instructions: [...into.instructions, ...add.instructions.filter(Boolean)],
    unparsed,
  };
}

export function parsedToDraft(p: ParsedStrategy, name: string): Omit<CustomStrategy, "id" | "createdAt"> {
  const n = name.trim() || p.name || "Custom";
  return {
    name: n,
    instructions: p.instructions,
    comeout: p.comeout,
    point: p.point,
    rules: p.rules,
    pass: p.pass,
    dont: p.dont,
    field: p.field,
    place: p.place,
  };
}

export function draftFromCustom(c: CustomStrategy): ParsedStrategy {
  const m = migrateCustom(c);
  return {
    name: m.name,
    pass: Boolean(m.pass),
    dont: Boolean(m.dont),
    field: Boolean(m.field),
    place: m.place ?? [],
    comeout: m.comeout,
    point: m.point,
    rules: m.rules,
    instructions: m.instructions,
    unparsed: [],
  };
}

export function parseInstructions(clips: string[]): ParsedStrategy {
  let acc: ParsedStrategy = {
    name: "",
    pass: false,
    dont: false,
    field: false,
    place: [],
    comeout: [],
    point: [],
    rules: [],
    instructions: [],
    unparsed: [],
  };
  for (const clip of clips) {
    if (!clip.trim()) continue;
    acc = mergeParsed(acc, parseStrategyText(clip));
  }
  if (!acc.name) acc.name = "Custom";
  alignTakeDownLineSide(acc.rules, acc.comeout, acc.point, acc.pass, acc.dont);
  return acc;
}

export function emptyParsed(): ParsedStrategy {
  const e = emptyCustom();
  return {
    name: "",
    pass: false,
    dont: false,
    field: false,
    place: [],
    comeout: e.comeout,
    point: e.point,
    rules: e.rules,
    instructions: [],
    unparsed: [],
  };
}
