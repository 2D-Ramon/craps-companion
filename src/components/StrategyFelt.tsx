"use client";

import { useEffect, useRef, useState } from "react";
import { chipLookFor } from "@/components/ChipDisc";
import {
  cueLine,
  presentRoll,
  layoutGapNote,
  layoutSummary,
  leavingAmounts,
  snapshotBets,
  type ChipCue,
} from "@/lib/feltMotion";
import { buyVig, layVig } from "@/lib/payouts";
import type { Box, CustomStrategy, OpenBets, Puck, Roll, TableRules } from "@/lib/types";

const POINTS: Box[] = [4, 5, 6, 8, 9, 10];
const HARDWAYS = [4, 6, 8, 10] as const;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function Disc({
  amount,
  tag,
  ghost = false,
}: {
  amount: number;
  tag?: string;
  ghost?: boolean;
}) {
  const look = chipLookFor(amount);
  return (
    <span
      className={ghost ? "sf-chip sf-ghost" : "sf-chip"}
      style={{ background: look.bg, color: look.fg, borderColor: look.ring }}
    >
      {tag ? <span className="sf-chip-tag">{tag}</span> : null}${Math.round(amount)}
    </span>
  );
}

function Money({
  spot,
  amount,
  tag,
  vig = 0,
  cues,
  ghosts,
}: {
  spot: string;
  amount: number;
  tag?: string;
  vig?: number;
  cues: Partial<Record<string, ChipCue>>;
  ghosts: Record<string, number>;
}) {
  const cue = cues[spot];
  const ghost = ghosts[spot] ?? 0;
  if (!amount && !ghost) return null;
  return (
    <span
      className="sf-bet"
      title={vig > 0 ? `$${vig} vig` : undefined}
      data-cue={cue || undefined}
      data-spot={spot}
    >
      <span className={cue ? `sf-cue sf-cue-${cue}` : "sf-cue"}>
        {amount > 0 ? <Disc amount={amount} tag={tag} /> : null}
        {ghost > 0 ? <Disc amount={ghost} tag={tag} ghost /> : null}
      </span>
      {vig > 0 && amount > 0 ? <span className="sf-vig">${vig} vig</span> : null}
    </span>
  );
}

function PuckDisc({ on }: { on: boolean }) {
  return <span className={on ? "sf-puck sf-puck-on" : "sf-puck sf-puck-off"}>{on ? "ON" : "OFF"}</span>;
}

export function StrategyFelt({
  bets,
  puck,
  rolls,
  table,
  custom,
}: {
  bets: OpenBets;
  puck: Puck;
  rolls: Roll[];
  table: TableRules;
  custom: CustomStrategy | null;
}) {
  const [open, setOpen] = useState(true);
  const userSet = useRef(false);
  const prev = useRef<{ bets: OpenBets; puck: Puck; n: number; total: number | null } | null>(null);
  const [cues, setCues] = useState<Partial<Record<string, ChipCue>>>({});
  const [ghosts, setGhosts] = useState<Record<string, number>>({});
  const [line, setLine] = useState("");

  useEffect(() => {
    const mq = window.matchMedia("(max-height: 520px)");
    const apply = () => {
      if (!userSet.current) setOpen(!mq.matches);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const last = rolls[rolls.length - 1];

  useEffect(() => {
    const previous = prev.current;
    const total = last?.total ?? null;
    prev.current = { bets: snapshotBets(bets), puck, n: rolls.length, total };

    if (!previous || rolls.length !== previous.n + 1 || !last) {
      if (!previous || rolls.length !== previous.n || previous.total !== total) {
        setLine("");
        setCues({});
        setGhosts({});
      }
      return;
    }

    const presented = presentRoll(previous.bets, bets, previous.puck, last, table);
    const nextCues = presented.cues;
    const text = cueLine(nextCues, previous.bets, bets, presented.marks);
    setLine(text);
    if (prefersReducedMotion()) {
      setCues({});
      setGhosts({});
      return;
    }
    setCues(nextCues);
    setGhosts(leavingAmounts(previous.bets, bets, nextCues));
    const id = window.setTimeout(() => {
      setCues({});
      setGhosts({});
    }, 720);
    return () => window.clearTimeout(id);
  }, [bets, last, puck, rolls.length, table]);

  const summary = layoutSummary(bets, puck);
  const gap = layoutGapNote(custom);
  const lastTotal = last?.total ?? null;
  const hardHit =
    last?.a != null && last?.b != null && last.a === last.b ? last.total : null;

  function toggle() {
    userSet.current = true;
    setOpen((v) => !v);
  }

  return (
    <div className={`sf-wrap ${open ? "is-open" : "is-closed"}`}>
      <button
        type="button"
        className="sf-toggle"
        aria-expanded={open}
        aria-label={open ? `Hide layout. ${summary}` : `Show layout. ${line || summary}`}
        onClick={toggle}
      >
        <span className="sf-toggle-kicker">Layout</span>
        <span className="sf-summary">{!open && line ? line : summary}</span>
        <span className="sf-toggle-act">{open ? "Hide" : "Show"}</span>
      </button>

      {open ? (
        <div className="sf-felt" aria-hidden="true">
          <div className="sf-points">
            {POINTS.map((n) => {
              const onPoint = puck.on && puck.point === n;
              return (
                <div key={n} className={`sf-point ${onPoint ? "is-point" : ""} ${lastTotal === n ? "is-hit" : ""}`}>
                  <span className="sf-point-bets">
                    <Money
                      spot={`lay:${n}`}
                      amount={bets.lay?.[n] || 0}
                      tag="LAY"
                      vig={layVig(n, bets.lay?.[n] || 0)}
                      cues={cues}
                      ghosts={ghosts}
                    />
                    <Money
                      spot={`buy:${n}`}
                      amount={bets.buy?.[n] || 0}
                      tag="BUY"
                      vig={buyVig(bets.buy?.[n] || 0)}
                      cues={cues}
                      ghosts={ghosts}
                    />
                  </span>
                  <span className="sf-num">
                    {onPoint ? <PuckDisc on /> : null}
                    {n}
                  </span>
                  <span className="sf-point-bets">
                    <Money spot={`place:${n}`} amount={bets.place?.[n] || 0} tag="PL" cues={cues} ghosts={ghosts} />
                    <Money spot={`comeOn:${n}`} amount={bets.comeOn?.[n] || 0} tag="C" cues={cues} ghosts={ghosts} />
                    <Money
                      spot={`comeOdds:${n}`}
                      amount={bets.comeOddsOn?.[n] || 0}
                      tag="OD"
                      cues={cues}
                      ghosts={ghosts}
                    />
                    <Money spot={`dcOn:${n}`} amount={bets.dcOn?.[n] || 0} tag="DC" cues={cues} ghosts={ghosts} />
                    <Money
                      spot={`dcOdds:${n}`}
                      amount={bets.dcOddsOn?.[n] || 0}
                      tag="LO"
                      cues={cues}
                      ghosts={ghosts}
                    />
                  </span>
                </div>
              );
            })}
          </div>

          <div className="sf-body">
            <div className="sf-lines">
              <div className={`sf-line sf-come ${lastTotal === 7 || lastTotal === 11 ? "is-hit" : ""}`}>
                <span className="sf-line-lab">COME</span>
                <span className="sf-line-chips">
                  <Money spot="come" amount={bets.come || 0} cues={cues} ghosts={ghosts} />
                </span>
              </div>
              <div
                className={`sf-line sf-field ${
                  lastTotal === 2 ||
                  lastTotal === 3 ||
                  lastTotal === 4 ||
                  lastTotal === 9 ||
                  lastTotal === 10 ||
                  lastTotal === 11 ||
                  lastTotal === 12
                    ? "is-hit"
                    : ""
                }`}
              >
                <span className="sf-line-lab">FIELD</span>
                <span className="sf-field-nums">2 3 4 9 10 11 12</span>
                <span className="sf-line-chips">
                  <Money spot="field" amount={bets.field || 0} cues={cues} ghosts={ghosts} />
                </span>
              </div>
              <div className="sf-line sf-dont">
                <span className="sf-line-lab">DON&apos;T PASS</span>
                <span className="sf-line-chips">
                  <Money spot="dont" amount={bets.dont || 0} cues={cues} ghosts={ghosts} />
                  <Money spot="dontOdds" amount={bets.dontOdds || 0} tag="OD" cues={cues} ghosts={ghosts} />
                </span>
              </div>
              <div className={`sf-line sf-pass ${!puck.on && (lastTotal === 7 || lastTotal === 11) ? "is-hit" : ""}`}>
                <span className="sf-line-lab">PASS LINE</span>
                <span className="sf-line-chips">
                  <Money spot="pass" amount={bets.pass || 0} cues={cues} ghosts={ghosts} />
                  <Money spot="passOdds" amount={bets.passOdds || 0} tag="OD" cues={cues} ghosts={ghosts} />
                </span>
              </div>
            </div>

            <div className="sf-side">
              <div className="sf-dc" title="Don't Come">
                {!puck.on ? <PuckDisc on={false} /> : null}
                <span>
                  Don&apos;t
                  <br />
                  Come
                </span>
                <Money spot="dc" amount={bets.dc || 0} cues={cues} ghosts={ghosts} />
              </div>
              <div className="sf-hard" title="Hard ways">
                {HARDWAYS.map((n) => {
                  const amount = bets.hard?.[n] || 0;
                  return (
                    <div key={n} className={`sf-hard-cell ${hardHit === n ? "is-hit" : ""}`}>
                      <span>H{n}</span>
                      <Money spot={`hard:${n}`} amount={amount} cues={cues} ghosts={ghosts} />
                      {amount ? null : (
                        <span className="sf-hard-pay">{n === 4 || n === 10 ? "7-1" : "9-1"}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {line ? (
        <p className={open ? "sf-note" : "sf-live"} aria-live="polite">
          {line}
        </p>
      ) : null}
      {open && gap ? <p className="sf-gap">{gap}</p> : null}
    </div>
  );
}
