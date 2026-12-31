import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/strategy-parse/route";
import { parseStrategyText } from "./parseStrategy";

async function apiParse(text: string) {
  const res = await POST(
    new Request("http://local/api/strategy-parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, instructions: [text] }),
    }),
  );
  return (await res.json()) as ReturnType<typeof parseStrategyText>;
}

function actionsOf(parsed: ReturnType<typeof parseStrategyText>) {
  const rule = parsed.rules[0];
  return rule ? (rule.actions ?? [rule.action]) : [];
}

test("strategy-parse API matches the local parser on Press plus later Dos", async () => {
  const phrases = [
    "Place 6 and 8. If 6 hits, press $5 and put up $12 on 9",
    "Place 6 and 8. If 6 hits, press $5 and take down 8 and put up $10 on 5",
    "Place 6 and 8. If 6 hits, press $5 and put up $12 on 9 and take down 8",
    "Place 6 and 8. If 6 hits, press $5 on 6 and put up $12 on 9",
    "Place 6 and 8. If 6 hits, press $5 twice and put up $12 on 9",
    "Place 6 and 8. If 6 hits, press and put up $12 on 9",
    "Place 6 and 8. If 6 hits, press $6 on 6 and $5 on 9 and take down 8",
    "Place 6 and 8. If 6 hits, put up $12 on 9 and press $5",
    "Place 6 and 8. If 6 hits, press $5, then put up $12 on 9",
    "Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and on 5 and 9, 2 times",
    "Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and $6 on 5 and 9",
    "Place 5, 6, 8 and 9. If 6 hits, press $6 on 6 and 8 and $5 on 5 and $6 on 9",
    "If 6 hits, press the number that hit $6 on 6 and $5 on 9",
    "If 6 hits, press all bets $6 on 6 and $5 on 9",
  ];
  for (const phrase of phrases) {
    const local = parseStrategyText(phrase);
    const api = await apiParse(phrase);
    assert.deepEqual(
      actionsOf(api).map((action) => ({
        kind: action.kind,
        target: action.target,
        number: action.number,
        numbers: action.numbers,
        dollars: action.dollars,
        pressAmount: action.pressAmount,
        pressAmountsByNumber: action.pressAmountsByNumber,
        pressTimes: action.pressTimes,
      })),
      actionsOf(local).map((action) => ({
        kind: action.kind,
        target: action.target,
        number: action.number,
        numbers: action.numbers,
        dollars: action.dollars,
        pressAmount: action.pressAmount,
        pressAmountsByNumber: action.pressAmountsByNumber,
        pressTimes: action.pressTimes,
      })),
      phrase,
    );
    assert.deepEqual(api.unparsed, local.unparsed, phrase);
  }
});
