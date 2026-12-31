import { NextResponse } from "next/server";
import {
  mergeParsed,
  normalizeParsed,
  parseInstructions,
} from "@/lib/parseStrategy";
import { cleanPutUpBets, withRuleActions } from "@/lib/ruleActions";
import {
  cleanAction,
  cleanHitsCountOnly,
  cleanHitsMode,
  cleanOddsByPoint,
  cleanOnPoints,
  rid,
  startBet,
} from "@/lib/strategyEngine";
import type { Box, StartBet, StrategyRule } from "@/lib/types";

export const runtime = "nodejs";

export const STRATEGY_PARSE_SYSTEM = `You convert craps strategy instructions (typed or spoken, maybe several clips) into JSON.
The player is building a real rail strategy with moving parts — not just a flat list of numbers.

Phases:
- comeout: puck off. Pass and Don't Pass live here. Other bets stay off.
- point: after a point is established. Place, buy, lay, field, come, and hard ways live here.

Bets: pass, dont, field, place (4,5,6,8,9,10), buy (4,5,9,10), lay (4,5,6,8,9,10), come, dc (Don't Come), hard (4,6,8,10).
dollars: the wager. "$10", "12 dollars", and "5 bucks" are dollars on that bet. Never treat a dollar amount as a box or bet number.
workingComeout: true only if they say the bet stays working on the come-out.
odds: true on pass, don't pass, and come when they want odds.
oddsDollars: the exact odds wager when they name one. "$10 with $20 odds" is dollars 10 and oddsDollars 20. "max odds" or odds with no dollar amount leaves oddsDollars out, which means max odds. "no odds" is odds false.
oddsByPoint: paired odds by the point. Use keys "4/10", "5/9", and "6/8". "$20 odds on 4 and 10, $30 on 5 and 9" is oddsByPoint {"4/10":20,"5/9":30}. A missing or 0 pair means no odds on those points. Never turn odds-on-point numbers into place, buy, or lay bets. Keep each bet's by-point odds on that bet only.
onPoints: optional point filter on a point-on bet. "If the point is 6, place $12 on the 8" is Place 8 for 12 with onPoints [6]. Empty or missing means any point. Never turn the point-is numbers into extra place bets.
onlyOnPoints: optional point filter on a rule. "If 8 hits when the point is 6, press Place 8" is a hit-8 rule with onlyOnPoints [6]. "If point is 4 or 10, put up Place 6 $12" is pointOn with onlyOnPoints [4,10] and putUp dollars 12. Do not set onlyOnPoints on pointSet.

Come bets are point-on. A come bet wins on 7 or 11, loses on 2, 3, or 12, and travels to 4, 5, 6, 8, 9, or 10.
Don't Come (kind dc) is point-on. It wins on 2 or 3, loses on 7 or 11, pushes on 12, and travels to a box. After it travels, 7 wins and the number loses. A Don't Come on a box stays up through a come-out after the point is made.
"If a bet loses", "if these lose", "if the field loses", and "if hard 6 loses" are when.kind lose. when.numbers for a lose rule come only from the trigger clause, never from the Do. "If the field loses, press $5" targets field. "If don't come loses, press $5" targets dc. "If a bet loses, take down 8" has no when.numbers and takes down Place 8. Never turn a named lose trigger into target all.
Hard ways are Hard 4, Hard 6, Hard 8, and Hard 10 only.
Three Point Molly = pass with odds on the come-out, plus a come bet with odds while the point is on.

Rules (if / when / after). Use the trigger they actually said:
when.kind: comeout | pointOn | pointSet | pointMade | sevenOut | hit | hitsCount | lose | roll
when.numbers: every number the rule covers (both, either, and, inside). Do not keep only the first.
when.number: the first of those, or the roll total for "if 11 rolls"
when.hits: N for hitsCount. "twice" and "the second hit" are 2. "three hits" is 3.
when.hitsMode: total | each. "a total of 4 times", "4 hits total", and "4 total hits" are total. "each", "apiece", and "separately" are each. Omit hitsMode when they did not say.
when.hitsCountOnly: bet | any. "on numbers I have bets on" and "only my bets" are bet. "any of" and "whether or not I have a bet" are any. Omit when they did not say. Missing acts as bet.
action.kind: press | powerPress | regress | decrease | takeDown | putUp | pointOdds | betPoint | reset
Do not emit sameBet, off, or working. Put that phrase in unparsed instead.
action.target: pass | dont | field | place | buy | lay | come | dc | hard | this | all
Keep the bet type. A buy press targets buy, a lay press targets lay, a field press targets field, a come press targets come, a hardway press targets hard. Never use place for those.
action.number and action.numbers: the boxes, when the target is place, buy, lay, hard, or come.
action.dollars: exact put-up wager when they name one. Blank means table min. Only set dollars on putUp.
action.pressAmount: dollars to add on a Press. "press $5", "press by $5", and "press $6 on 6 and 8" set pressAmount 5 or 6. "press" with no amount leaves pressAmount out, which means the full press. "press to $30" is not a pressAmount.
action.pressAmountsByNumber: per-number Press dollars with keys 4, 5, 6, 8, 9, 10. "press $6 on 6 and 8 and $5 on 5 and 9" is pressAmountsByNumber {"5":5,"6":6,"8":6,"9":5}. Pair names such as 6/8 or 6 and 8 fill both numbers of that pair. "press $6 on 6 and 8 and on 5 and 9" carries $6 onto 5 and 9 and keeps every named number. Use pressAmountsByNumber when the amounts differ by number. A single shared amount stays on pressAmount, and every named number still stays on the Press. "press the number that hit" is target this. "press all bets" is target all. A Press followed by another Do keeps both Dos.
action.pressTimes: how many times a Press may fire. "press 2 times", "press twice", and "press two times" set pressTimes 2. "press" with no count leaves pressTimes out, which means every matching hit. "after two hits" is hitsCount, not pressTimes.
A rule can have more than one Do. "If 6 hits, press $5 and take down 8" is one hit-6 rule with actions Press Place 6 $5, then Take down Place 8. Never drop the second Do.
"If 6 hits, press 8" presses Place 8. "If 9 hits, take down 8" takes down Place 8. "press $5 and take down the come bet", "the field", or "hard 6" presses that named bet and then takes that same named bet down. "take down odds", "take the odds down", or "remove odds" is a pointOdds Set $0 take-down, never a Place bet. Keep every recognized Do in order. Put only an unrecognized fragment such as "collect", "take odds", or "take down the come odds" in unparsed, whatever order the fragments appear. "take down the come odds" is not a Come take-down.
pointOdds: "odds on the point" or "odds behind the point". amountsByPair uses keys "4/10", "5/9", and "6/8". "put $30 odds on 4 and 10 and $15 on 5 and 9 behind the point" is pointOdds with amountsByPair {"4/10":30,"5/9":15} and no come-out Pass bet. Pair names may be "4 and 10", "4/10", "4-10", or "6 and 8", in any order. A single dollar amount with no pairs fills all three pairs. "lay $40 odds on 4 and 10 and $30 on 6 and 8 behind the point" and "When the point is set, lay $40 odds on 4 and 10 and $30 on 6 and 8" are Don't Pass pointOdds. "Don't pass $10 with lay odds $40 on 4 and 10 and $24 on 6 and 8" is a Don't Pass line bet with oddsByPoint, not a rule. Lay odds or odds become pointOdds only with "behind the point", "on the point", or a point When such as "when the point is set". A hit trigger such as "If 6 hits" is not a point When. Bare "lay $40 odds on 4 and 10 and $30 on 6 and 8" is Lay 4 $40, Lay 10 $40, Lay 6 $30, and Lay 8 $30, never a Pass bet. "Lay odds $20 on 4" is Lay 4 $20. "If 6 hits, lay $40 odds on 4" is Lay 4 and Lay 6. lineSide is pass or dontPass. oddsAdjust is set or add. Missing oddsAdjust means set to. A missing pair does nothing on those points. In set mode, 0 takes the odds down on that pair and leaves the line bet up. Keep an explicit 0; do not drop it. Add mode does not use 0. "remove odds on the point", "take the odds down on the point", "take my odds down behind the point", "take down odds behind the point", "Remove don't pass odds on the point", and "take lay odds down behind the point" are set-mode pointOdds with amountsByPair {"4/10":0,"5/9":0,"6/8":0}. Determiners may be my, the, our, all, all my, or none. Don't Pass or lay in the take-down phrase means lineSide dontPass. If the take-down clause does not name a side, use the strategy's line bet: Don't Pass when that is the line, otherwise Pass. "Don't pass $10 with lay odds. Remove odds on the point" is a Don't Pass line bet plus a Don't Pass take-down rule. "take odds down" becomes that take-down only with a point When. Never turn these pair numbers into Place, Buy, or Lay bets, and never add a Pass bet unless they also said pass line.
betPoint: "place the point" or "buy the point". pointBetKind is place or buy. amountsByPair uses the same pair keys. "place the point $10 on 4 and 10, $12 on 6 and 8" is Place betPoint with {"4/10":10,"6/8":12}. A single dollar amount with no pairs fills all three pairs. Never turn the current point into a numbered Place or Buy bet.
If there is no single number, set target to field, pass, dont, come, all, or this so it matches a real choice.

Iron Cross = place 5,6,8 + field on point.
Inside = 5,6,8,9. Across = 4,5,6,8,9,10. Outside = 4,5,9,10.
Never set both pass and dont unless they clearly hedge.
One sentence can be come-out and then point-on. "Pass line $10 on the come out, then place $12 on the 6 and $12 on the 8" is pass 10 on comeout, place 6 for 12 and place 8 for 12 on point. No place 10.
unparsed: every fragment you could not turn into a bet or a rule. Never drop it and never guess a bet from a dollar amount.

JSON only:
{
  "name": "short name",
  "comeout": [{"kind":"pass","phase":"comeout","workingComeout":false,"odds":true,"units":1,"dollars":10,"oddsDollars":20}],
  "point": [{"kind":"place","number":6,"phase":"point","workingComeout":false,"odds":false,"units":1,"dollars":12},{"kind":"come","phase":"point","odds":true,"units":1},{"kind":"hard","number":8,"phase":"point","odds":false,"units":1,"dollars":5}],
  "rules": [{"when":{"kind":"hitsCount","number":6,"numbers":[6,8],"hits":2},"action":{"kind":"press","target":"place","number":6,"numbers":[6,8]},"note":""}],
  "unparsed": []
}`;

function hydrateBets(raw: unknown): StartBet[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((b: Record<string, unknown>) =>
    startBet((b.kind as StartBet["kind"]) || "place", (b.phase as StartBet["phase"]) || "point", {
      number: b.number as Box | undefined,
      workingComeout: Boolean(b.workingComeout),
      odds: Boolean(b.odds),
      units: Number(b.units) || 1,
      dollars: b.dollars != null ? Number(b.dollars) : undefined,
      oddsDollars:
        b.oddsDollars != null && Number(b.oddsDollars) > 0 ? Number(b.oddsDollars) : undefined,
      oddsByPoint: b.oddsByPoint != null ? cleanOddsByPoint(b.oddsByPoint) ?? {} : undefined,
      onPoints: cleanOnPoints(b.onPoints),
    }),
  );
}

function withFallbackOdds(ai: StartBet[], local: StartBet[]): StartBet[] {
  return ai.map((bet) => {
    const match = local.find(
      (b) =>
        b.kind === bet.kind &&
        b.number === bet.number &&
        JSON.stringify(b.onPoints ?? []) === JSON.stringify(bet.onPoints ?? []),
    ) ?? local.find((b) => b.kind === bet.kind && b.number === bet.number);
    if (!match) return bet;
    return {
      ...bet,
      oddsDollars: bet.oddsDollars ?? match.oddsDollars,
      oddsByPoint: bet.oddsByPoint ?? match.oddsByPoint,
      onPoints: bet.onPoints ?? match.onPoints,
    };
  });
}

function withFallbackRules(ai: StrategyRule[], local: StrategyRule[]): StrategyRule[] {
  return ai.map((rule, i) => {
    const match = local[i];
    if (!match) return rule;
    const next: StrategyRule = {
      ...rule,
      when: {
        ...rule.when,
        onlyOnPoints: rule.when.onlyOnPoints ?? match.when.onlyOnPoints,
        hitsMode: rule.when.hitsMode ?? match.when.hitsMode,
        hitsCountOnly: rule.when.hitsCountOnly ?? match.when.hitsCountOnly,
      },
      step: rule.step ?? match.step,
      action: {
        ...rule.action,
        dollars: rule.action.dollars ?? match.action.dollars,
        bets: rule.action.bets ?? match.action.bets,
        amountsByPair: rule.action.amountsByPair ?? match.action.amountsByPair,
        lineSide: rule.action.lineSide ?? match.action.lineSide,
        pointBetKind: rule.action.pointBetKind ?? match.action.pointBetKind,
        oddsAdjust: rule.action.oddsAdjust ?? match.action.oddsAdjust,
        pressAmount: rule.action.pressAmount ?? match.action.pressAmount,
        pressAmountsByNumber: rule.action.pressAmountsByNumber ?? match.action.pressAmountsByNumber,
        pressTimes: rule.action.pressTimes ?? match.action.pressTimes,
      },
    };
    const aiActions = rule.actions?.length ? rule.actions : [rule.action];
    const localActions = match.actions?.length ? match.actions : [match.action];
    if (localActions.length > aiActions.length) return withRuleActions(next, localActions);
    if (rule.actions?.length) return withRuleActions(next, rule.actions);
    if (match.actions?.length) return withRuleActions(next, match.actions);
    if (
      match.action.kind === "press" &&
      (match.action.target === "come" || match.action.target === "field" || match.action.target === "hard") &&
      rule.action.kind === "press" &&
      rule.action.target === "place"
    ) {
      return { ...next, action: { ...next.action, target: match.action.target, number: match.action.number, numbers: match.action.numbers } };
    }
    return next;
  });
}

function hydrateAction(raw: unknown): StrategyRule["action"] {
  const action = (raw ?? {}) as Record<string, unknown>;
  return cleanAction({
    kind: (action.kind as StrategyRule["action"]["kind"]) || "press",
    target: (action.target as StrategyRule["action"]["target"]) || "place",
    number: action.number != null ? (Number(action.number) as Box) : undefined,
    numbers: Array.isArray(action.numbers)
      ? (action.numbers.map(Number).filter((n) => [4, 5, 6, 8, 9, 10].includes(n)) as Box[])
      : undefined,
    units: action.units != null ? Number(action.units) : undefined,
    dollars:
      (action.kind as StrategyRule["action"]["kind"]) === "putUp" &&
      action.dollars != null &&
      Number(action.dollars) > 0
        ? Math.round(Number(action.dollars))
        : undefined,
    bets:
      (action.kind as StrategyRule["action"]["kind"]) === "putUp" && Array.isArray(action.bets)
        ? cleanPutUpBets(action.bets)
        : undefined,
    amountsByPair:
      action.amountsByPair != null ? (action.amountsByPair as StrategyRule["action"]["amountsByPair"]) : undefined,
    lineSide: action.lineSide === "dontPass" || action.lineSide === "pass" ? action.lineSide : undefined,
    pointBetKind:
      action.pointBetKind === "buy" || action.pointBetKind === "place" ? action.pointBetKind : undefined,
    oddsAdjust: action.oddsAdjust === "add" || action.oddsAdjust === "set" ? action.oddsAdjust : undefined,
    pressAmount:
      (action.kind as StrategyRule["action"]["kind"]) === "press" &&
      action.pressAmount != null &&
      Number(action.pressAmount) > 0
        ? Math.round(Number(action.pressAmount))
        : undefined,
    pressAmountsByNumber:
      (action.kind as StrategyRule["action"]["kind"]) === "press" && action.pressAmountsByNumber != null
        ? (action.pressAmountsByNumber as StrategyRule["action"]["pressAmountsByNumber"])
        : undefined,
    pressTimes:
      (action.kind as StrategyRule["action"]["kind"]) === "press" &&
      action.pressTimes != null &&
      Number(action.pressTimes) > 0
        ? Math.round(Number(action.pressTimes))
        : undefined,
  });
}

function hydrateRules(raw: unknown): StrategyRule[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r: Record<string, unknown>) => {
    const when = (r.when ?? {}) as Record<string, unknown>;
    const extras = Array.isArray(r.actions) ? r.actions.map(hydrateAction) : [];
    const action = extras[0] ?? hydrateAction(r.action);
    const step = Number(r.step);
    const rule: StrategyRule = {
      id: rid(),
      ...(Number.isFinite(step) && step >= 1 ? { step: Math.round(step) } : {}),
      when: {
        kind: (when.kind as StrategyRule["when"]["kind"]) || "hit",
        number: when.number != null ? Number(when.number) : undefined,
        numbers: Array.isArray(when.numbers)
          ? when.numbers.map(Number)
          : when.number != null
            ? [Number(when.number)]
            : undefined,
        hits: when.hits != null ? Number(when.hits) : undefined,
        ...(cleanHitsMode(when.hitsMode) ? { hitsMode: cleanHitsMode(when.hitsMode) } : {}),
        ...(cleanHitsCountOnly(when.hitsCountOnly) ? { hitsCountOnly: cleanHitsCountOnly(when.hitsCountOnly) } : {}),
        onlyOnPoints:
          (when.kind as StrategyRule["when"]["kind"]) === "pointSet"
            ? undefined
            : cleanOnPoints(when.onlyOnPoints),
      },
      action,
      note: String(r.note ?? ""),
    };
    return extras.length > 1 ? withRuleActions(rule, extras) : rule;
  });
}

export async function POST(req: Request) {
  let text = "";
  let instructions: string[] = [];
  try {
    const body = (await req.json()) as { text?: string; instructions?: string[] };
    instructions = Array.isArray(body.instructions)
      ? body.instructions.map((s) => String(s).trim()).filter(Boolean)
      : [];
    text = String(body.text ?? "").trim();
    if (!instructions.length && text) instructions = [text];
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!instructions.length) {
    return NextResponse.json({ error: "Say or type a strategy first." }, { status: 400 });
  }

  const fallback = parseInstructions(instructions);
  const key = process.env.XAI_API_KEY;
  const localPointDo = fallback.rules.some((rule) =>
    [rule.action, ...(rule.actions ?? [])].some((action) => action.kind === "pointOdds" || action.kind === "betPoint"),
  );
  const localByPoint = [...fallback.comeout, ...fallback.point].some((bet) => bet.oddsByPoint);
  const localLayOdds = instructions.some((clip) => /\blay\b/i.test(clip) && /\bodds\b/i.test(clip));
  if (!key || ((localPointDo || localByPoint || localLayOdds) && fallback.unparsed.length === 0)) {
    return NextResponse.json({ ...fallback, source: "local" });
  }

  try {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "grok-4.5",
        temperature: 0,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: STRATEGY_PARSE_SYSTEM },
          {
            role: "user",
            content: instructions.map((c, i) => `${i + 1}. ${c}`).join("\n"),
          },
        ],
      }),
    });
    if (!res.ok) {
      return NextResponse.json({ ...fallback, source: "local" });
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const raw = data.choices?.[0]?.message?.content ?? "";
    const parsed = JSON.parse(raw) as {
      name?: string;
      comeout?: unknown;
      point?: unknown;
      rules?: unknown;
      pass?: boolean;
      dont?: boolean;
      field?: boolean;
      place?: number[];
      unparsed?: unknown;
    };
    const aiUnparsed = Array.isArray(parsed.unparsed)
      ? parsed.unparsed.map((s) => String(s).trim()).filter(Boolean)
      : [];
    const comeout = withFallbackOdds(hydrateBets(parsed.comeout), fallback.comeout);
    const point = withFallbackOdds(hydrateBets(parsed.point), fallback.point);
    const rules = withFallbackRules(hydrateRules(parsed.rules), fallback.rules);
    const merged = mergeParsed(fallback, {
      ...normalizeParsed({
        name: parsed.name || fallback.name,
        pass: Boolean(parsed.pass),
        dont: Boolean(parsed.dont),
        field: Boolean(parsed.field),
        place: (parsed.place ?? fallback.place) as Box[],
        comeout,
        point,
        rules,
        instructions,
        unparsed: [...new Set([...aiUnparsed, ...fallback.unparsed])],
      }),
      comeout: comeout.length ? comeout : fallback.comeout,
      point: point.length ? point : fallback.point,
      rules: rules.length ? rules : fallback.rules,
    });
    return NextResponse.json({
      ...merged,
      unparsed: Array.isArray(parsed.unparsed)
        ? [...new Set([...aiUnparsed, ...fallback.unparsed])]
        : fallback.unparsed,
      source: "ai",
    });
  } catch {
    return NextResponse.json({ ...fallback, source: "local" });
  }
}
