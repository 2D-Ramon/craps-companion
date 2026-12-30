import type { Box, CustomStrategy, Session } from "./types";
import { ruleLine } from "./strategyEngine";

const BOXES: Box[] = [4, 5, 6, 8, 9, 10];

/** One glance line: what should be on the table right now. */
export function coachLine(session: Session, custom: CustomStrategy | null): string {
  const b = session.bets;
  const phase = session.puck.on ? `Point ${session.puck.point}` : "Come out";
  const bits: string[] = [];
  if (b.pass) bits.push(`Pass $${Math.round(b.pass)}`);
  if (b.passOdds) bits.push(`odds $${Math.round(b.passOdds)}`);
  if (b.dont) bits.push(`Don't $${Math.round(b.dont)}`);
  if (b.dontOdds) bits.push(`lay odds $${Math.round(b.dontOdds)}`);
  if (b.field) bits.push(`Field $${Math.round(b.field)}`);
  if (b.come) bits.push(`Come $${Math.round(b.come)}`);
  if (b.dc) bits.push(`Don't Come $${Math.round(b.dc)}`);
  for (const n of BOXES) {
    const comeFlat = b.comeOn?.[n];
    if (comeFlat) {
      const odds = b.comeOddsOn?.[n] ?? 0;
      bits.push(
        odds && session.puck.on
          ? `come ${n} $${Math.round(comeFlat)} + odds $${Math.round(odds)}`
          : `come ${n} $${Math.round(comeFlat)} odds off`,
      );
    }
    const dcFlat = b.dcOn?.[n];
    if (dcFlat) {
      const odds = b.dcOddsOn?.[n] ?? 0;
      bits.push(
        odds && session.puck.on
          ? `don't come ${n} $${Math.round(dcFlat)} + lay odds $${Math.round(odds)}`
          : `don't come ${n} $${Math.round(dcFlat)} odds off`,
      );
    }
    if (b.place[n]) bits.push(`place ${n} $${Math.round(b.place[n]!)}`);
    if (b.buy?.[n]) bits.push(`buy ${n} $${Math.round(b.buy[n]!)}`);
    if (b.lay?.[n]) bits.push(`lay ${n} $${Math.round(b.lay[n]!)}`);
  }
  for (const n of [4, 6, 8, 10] as const) {
    if (b.hard?.[n]) bits.push(`hard ${n} $${Math.round(b.hard[n])}`);
  }
  const table = bits.length ? bits.join(" · ") : "no chips out (track)";
  const next = nextRule(session, custom);
  return `${phase}: ${table}.${next ? ` Next: ${next}.` : ""}`;
}

function nextRule(session: Session, custom: CustomStrategy | null): string {
  if (!custom?.rules?.length) return "";
  const on = session.puck.on;
  for (const r of custom.rules) {
    const k = r.when.kind;
    if (k === "sevenOut") continue;
    if (k === "comeout" && on) continue;
    if ((k === "pointOn" || k === "hit" || k === "hitsCount" || k === "lose" || k === "pointSet") && !on) continue;
    return ruleLine(r);
  }
  return ruleLine(custom.rules[0]);
}
