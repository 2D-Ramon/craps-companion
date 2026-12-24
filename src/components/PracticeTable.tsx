"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChipDisc } from "@/components/ChipDisc";
import { DiceFace } from "@/components/DiceFace";
import { GlancePercents } from "@/components/GlancePercents";
import { HopBetsModal } from "@/components/HopBetsModal";
import { PracticeFelt } from "@/components/PracticeFelt";
import { PracticeLeaveDialog } from "@/components/PracticeLeaveDialog";
import { RollStrip } from "@/components/RollStrip";
import {
  CHIP_VALUES,
  TABLE_MINS,
  TOGGLE_SPOTS,
  betIsWorking,
  betsOnTable,
  handRollSinceSevenOut,
  spotAmount,
  usePractice,
} from "@/lib/practice";
import {
  learnCardForInspect,
  learnFeltTapInspects,
  hopsOnOffTapNote,
  learnHopsTapOpensModal,
  learnInspectAfterChipTap,
  learnInspectAfterHudModeToggle,
  learnTapInspects,
  previewLearnPlace,
  type LearnControlId,
  type LearnInspect,
} from "@/lib/practiceLearn";
import { trueDie } from "@/lib/dice";
import { money } from "@/lib/format";
import type { Die, HopKey, PracticeSpot, PracticeState } from "@/lib/types";

async function exitPracticeFullscreen() {
  if (!document.fullscreenElement) return;
  try {
    await document.exitFullscreen();
  } catch {
    /* already left */
  }
}

export function PracticeTable() {
  const {
    state,
    tapSpot,
    clearSpot,
    setChip,
    toggleTake,
    cycleOff,
    rollOnce,
    cycleDown,
    undoBet,
    moveBet,
    repeatBets,
    placeAcross,
    placeInside,
    placeOutside,
    pause,
    resume,
    endGame,
    saveAndExit,
    tapHop,
    clearHop,
    clearHops,
    noteHopsOnOff,
    setBankSettings,
  } = usePractice();
  const router = useRouter();
  const [rolling, setRolling] = useState(false);
  const [preview, setPreview] = useState<{ a: Die; b: Die } | null>(null);
  const [sheet, setSheet] = useState(false);
  const [settings, setSettings] = useState(false);
  const [hopsOpen, setHopsOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [buyDraft, setBuyDraft] = useState(String(state.buyIn));
  const [minDraft, setMinDraft] = useState(String(state.tableMin));
  const [isFull, setIsFull] = useState(false);
  const [fsNudge, setFsNudge] = useState(true);
  const [learnOn, setLearnOn] = useState(false);
  const [inspect, setInspect] = useState<LearnInspect | null>(null);
  const lock = useRef(false);
  const ivRef = useRef<number>(0);

  useEffect(() => () => window.clearInterval(ivRef.current), []);

  const last = preview ?? (state.last ? { a: state.last.a, b: state.last.b } : null);
  const onTable = betsOnTable(state.bets);
  const totalStack = state.bank + onTable;
  const offSpots = new Set<string>();
  for (const spot of TOGGLE_SPOTS) {
    if (spotAmount(state.bets, spot) > 0 && !betIsWorking(state.betOn, spot, state.puck.on)) {
      offSpots.add(spot);
    }
  }
  const pl = state.lastDelta;
  const overall = state.bank + onTable - (state.buyIn || 0);
  const paused = state.paused;
  const handRoll = last
    ? handRollSinceSevenOut(state.rolls, state.shooter, rolling)
    : 0;

  useEffect(() => {
    let sentinel: WakeLockSentinel | undefined;
    const grab = async () => {
      try {
        sentinel = await navigator.wakeLock?.request("screen");
      } catch {
        /* unsupported */
      }
    };
    grab();
    const vis = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", vis);
    const onFs = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    onFs();
    return () => {
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("fullscreenchange", onFs);
      void sentinel?.release();
    };
  }, [pause]);

  function enterFullscreen() {
    const node = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => void;
      webkitRequestFullScreen?: () => void;
    };
    const req =
      node.requestFullscreen?.bind(node) ||
      node.webkitRequestFullscreen?.bind(node) ||
      node.webkitRequestFullScreen?.bind(node);
    if (req && !document.fullscreenElement) {
      const out = req();
      if (out && typeof (out as Promise<void>).catch === "function") {
        void (out as Promise<void>).catch(() => {
          try {
            void node.requestFullscreen?.({ navigationUI: "hide" });
          } catch {
            /* blocked */
          }
        });
      }
    }
    try {
      const orient = screen.orientation as ScreenOrientation & { lock?: (m: string) => Promise<void> };
      void orient.lock?.("landscape");
    } catch {
      /* not supported */
    }
    window.scrollTo(0, 0);
  }

  function inspectIfLearn(next: LearnInspect) {
    if (!learnTapInspects(learnOn)) return;
    setInspect(next);
  }

  function onFeltTap(spot: PracticeSpot) {
    if (learnFeltTapInspects(learnOn, state.take, state.offMode)) {
      setInspect({ kind: "spot", spot });
      return;
    }
    tapSpot(spot);
  }

  function onHopsTap() {
    const note = hopsOnOffTapNote(state.offMode);
    if (note) {
      setInspect(null);
      noteHopsOnOff();
      return;
    }
    if (!learnHopsTapOpensModal(learnOn, state.take, state.offMode)) {
      setInspect({ kind: "hops" });
      return;
    }
    setInspect(null);
    setHopsOpen(true);
  }

  function onHopCell(hop: HopKey) {
    tapHop(hop);
  }

  async function leaveSaveExit() {
    saveAndExit();
    setLeaveOpen(false);
    await exitPracticeFullscreen();
    router.push("/");
  }

  function leaveEndGame() {
    endGame();
    setLeaveOpen(false);
  }

  function placeFromLearn() {
    if (!inspect || inspect.kind !== "spot") return;
    const preview = previewLearnPlace(state, inspect.spot);
    if (!preview.legal) return;
    if (state.take || state.offMode) setChip(state.chip);
    tapSpot(inspect.spot);
  }

  function onControl(id: LearnControlId, action: () => void) {
    if (id === "down" || id === "onoff") setInspect(null);
    else inspectIfLearn({ kind: "control", id });
    action();
  }

  function roll() {
    if (lock.current || paused) return;
    lock.current = true;
    setRolling(true);
    let ticks = 0;
    ivRef.current = window.setInterval(() => {
      setPreview({ a: trueDie(), b: trueDie() });
      ticks += 1;
      if (ticks >= 7) {
        window.clearInterval(ivRef.current);
        const pair = rollOnce();
        setPreview({ a: pair.a, b: pair.b });
        setRolling(false);
        lock.current = false;
        if (navigator.vibrate) navigator.vibrate(18);
      }
    }, 55);
  }

  return (
    <div className="practice-stage">
      <div className="practice-hud">
        {!isFull && !fsNudge ? (
          <button type="button" className="hud-leave hud-full" onClick={enterFullscreen}>
            Full screen
          </button>
        ) : null}
        <button
          type="button"
          className={`hud-learn ${learnOn ? "on" : ""}`}
          aria-pressed={learnOn}
          aria-label={learnOn ? "Learn on" : "Learn off"}
          onClick={() => {
            setLearnOn((on) => {
              if (on) setInspect(null);
              return !on;
            });
          }}
        >
          <span>Learn</span>
          <b>{learnOn ? "ON" : "OFF"}</b>
        </button>
        <button
          type="button"
          className="hud-stat hud-bank-btn"
          onClick={() => {
            inspectIfLearn({ kind: "control", id: "bank" });
            setBuyDraft(String(state.buyIn || state.bank));
            setMinDraft(String(state.tableMin || 5));
            setSettings(true);
          }}
        >
          <span>Bank · min ${state.tableMin || 5}</span>
          <b>{money(state.bank)}</b>
        </button>
        <div className="hud-stat">
          <span>Working</span>
          <b>{money(onTable)}</b>
        </div>
        <div className="hud-stat" title="Bank plus chips on the table">
          <span>Total</span>
          <b>{money(totalStack)}</b>
        </div>
        <div className="hud-stat">
          <span>
            {state.rolls.some((r) => r.shooter === state.shooter) || !state.lastShooterPnl
              ? "Shooter"
              : "Last shooter"}
          </span>
          <b
            className={
              (state.rolls.some((r) => r.shooter === state.shooter) || !state.lastShooterPnl
                ? state.shooterPnl
                : state.lastShooterPnl) >= 0
                ? "text-win"
                : "text-danger"
            }
          >
            {money(
              state.rolls.some((r) => r.shooter === state.shooter) || !state.lastShooterPnl
                ? state.shooterPnl || 0
                : state.lastShooterPnl || 0,
              true
            )}
          </b>
        </div>
        <div className="hud-stat">
          <span>Overall</span>
          <b className={overall >= 0 ? "text-win" : "text-danger"}>{money(overall, true)}</b>
        </div>
        <div className={`hud-dice ${rolling ? "is-rolling" : ""}`}>
          {learnOn ? (
            <button
              type="button"
              className="hud-puck hud-puck-btn"
              onClick={() => setInspect({ kind: "puck" })}
            >
              <span>{state.puck.on ? "Puck on" : "Puck off"}</span>
              <b>{state.puck.on ? `POINT ${state.puck.point}` : "COME OUT"}</b>
            </button>
          ) : (
            <div className="hud-puck">
              <span>{state.puck.on ? "Puck on" : "Puck off"}</span>
              <b>{state.puck.on ? `POINT ${state.puck.point}` : "COME OUT"}</b>
            </div>
          )}
          {last ? (
            <>
              <DiceFace n={last.a} size={34} rolling={rolling} />
              <DiceFace n={last.b} size={34} rolling={rolling} />
              <div className="hud-total">
                <span>Roll {handRoll}</span>
                <b className={state.last?.total === 7 && !rolling ? "text-seven" : ""}>
                  {last.a + last.b}
                </b>
              </div>
              <div
                className={`hud-pl ${pl > 0 ? "win" : pl < 0 ? "loss" : "flat"}`}
              >
                {rolling ? "DICE OUT" : money(pl, true)}
              </div>
            </>
          ) : (
            <span className="hud-wait">Place a bet, then roll</span>
          )}
        </div>
        <button
          type="button"
          className={`hud-mode ${state.take ? "taking" : ""}`}
          onClick={() => {
            setInspect(learnInspectAfterHudModeToggle());
            toggleTake();
          }}
        >
          {state.take ? "REMOVE" : "PLACE"}
        </button>
        <button type="button" className="hud-roll" onClick={roll} disabled={rolling || paused}>
          {rolling ? "OUT" : "ROLL"}
        </button>
      </div>

      <p className="practice-msg">{state.msg || "\u00a0"}</p>

      <div className="roll-ticker" aria-label="Last 30 rolls">
        {(state.log || []).length === 0 ? (
          <span className="roll-ticker-empty">Rolls and win/loss show here</span>
        ) : (
          [...state.log].reverse().map((r, i) => (
            <div
              key={`${r.at}-${i}`}
              className={`roll-tick ${r.delta > 0 ? "win" : r.delta < 0 ? "loss" : ""} ${r.total === 7 ? "seven" : ""}`}
            >
              {r.handRoll ? <span className="roll-tick-r">R{r.handRoll}</span> : null}
              <span className="roll-tick-n">{r.total}</span>
              <span className="roll-tick-amt">{money(r.delta, true)}</span>
            </div>
          ))
        )}
      </div>

      <div className="table-rail">
        <div className="table-gutter">
          <div className="table-felt">
            <PracticeFelt
              bets={state.bets}
              puck={state.puck}
              lastTotal={rolling ? null : state.last?.total ?? null}
              take={state.take}
              onTap={onFeltTap}
              onSwipeOff={clearSpot}
              onMove={moveBet}
              offSpots={offSpots}
              onPuckTap={learnOn ? () => setInspect({ kind: "puck" }) : undefined}
              onHopsTap={onHopsTap}
            />
          </div>
        </div>
      </div>

      {learnOn && inspect ? (
        <LearnerInfoBox
          inspect={inspect}
          state={state}
          onClose={() => setInspect(null)}
          onPlace={placeFromLearn}
          onOpenHops={() => {
            setInspect(null);
            setHopsOpen(true);
          }}
        />
      ) : null}

      <div className="practice-rail-bottom">
        <div className="chip-tray" role="group" aria-label="Chip rack">
          {CHIP_VALUES.map((c) => (
            <ChipDisc
              key={c}
              denom={c}
              selected={!state.take && state.chip === c}
              onClick={() => {
                setChip(c);
                if (learnTapInspects(learnOn)) {
                  setInspect((cur) => learnInspectAfterChipTap(cur, c));
                }
              }}
              size={36}
            />
          ))}
        </div>
        <div className="rail-actions">
          <button type="button" onClick={() => onControl("across", placeAcross)}>
            Across
          </button>
          <button type="button" onClick={() => onControl("inside", placeInside)}>
            Inside
          </button>
          <button type="button" onClick={() => onControl("outside", placeOutside)}>
            Outside
          </button>
          <button type="button" className={state.offStep ? "on" : ""} onClick={() => onControl("onoff", cycleOff)}>
            on/off
          </button>
          <button type="button" onClick={() => onControl("repeat", repeatBets)}>
            Repeat
          </button>
          <button type="button" onClick={undoBet}>
            Undo
          </button>
          <button type="button" className={state.take ? "on" : ""} onClick={() => onControl("down", cycleDown)}>
            Down
          </button>
          <button type="button" onClick={() => onControl("stats", () => setSheet(true))}>
            Stats
          </button>
          <button type="button" className="end-btn" onClick={() => setLeaveOpen(true)}>
            Leave
          </button>
        </div>
      </div>

      {!isFull && fsNudge && !paused ? (
        <div className="fs-nudge" role="dialog" aria-label="Full screen">
          <button type="button" className="fs-nudge-go" onClick={enterFullscreen}>
            Full screen
          </button>
          <p>Fills the phone. Hides the browser bar.</p>
          <button type="button" className="fs-nudge-skip" onClick={() => setFsNudge(false)}>
            Not now
          </button>
        </div>
      ) : null}

      {paused ? (
        <div className="pause-overlay" role="dialog" aria-label="Practice paused">
          <p>Practice paused</p>
          <span>You left the table. Resume this game or end it and start over.</span>
          <div>
            <button type="button" className="hud-roll" onClick={resume}>
              Resume
            </button>
            <button type="button" className="end-btn" onClick={() => setLeaveOpen(true)}>
              Leave
            </button>
          </div>
        </div>
      ) : null}

      {settings ? (
        <div className="practice-sheet" role="dialog" aria-label="Bank settings">
          <div className="practice-sheet-bar">
            <p>Bankroll &amp; table min</p>
            <button type="button" onClick={() => setSettings(false)}>
              Close
            </button>
          </div>
          <div className="practice-sheet-body settings-form">
            <label>
              Starting bankroll $
              <input
                inputMode="numeric"
                value={buyDraft}
                onChange={(e) => setBuyDraft(e.target.value.replace(/[^0-9]/g, ""))}
              />
            </label>
            <label>
              Table min
              <select value={minDraft} onChange={(e) => setMinDraft(e.target.value)}>
                {TABLE_MINS.map((m) => (
                  <option key={m} value={m}>
                    ${m}
                  </option>
                ))}
              </select>
            </label>
            <p className="settings-note">
              Save sets your pocket bank now. A new bet is never below table min — $5 chip on a $10
              table still puts $10 on 4/5/9/10. Place 6 and 8 stay $6 units ($10 table → $12).
              Buy 4 and 10 start at $20. Buy and lay take 5% vig up front (buy = 5% of the wager,
              lay = 5% of the win). Across / Inside / Outside add onto whatever is already on those
              numbers (buy stays buy). The on/off button cycles: tap bets on or
              off, then all on, then all off, then back to placing chips. Pass,
              don&apos;t, and come flats always stay working. Down once, then tap a
              bet to take that bet down. Down again takes every bet down. Total
              is bank plus every chip on the table.
            </p>
            <button
              type="button"
              className="sheet-fill"
              onClick={() => {
                const bank = Number(buyDraft);
                const min = Number(minDraft);
                if (!(bank > 0)) return;
                setBankSettings(bank, min);
                setSettings(false);
              }}
            >
              Save
            </button>
          </div>
        </div>
      ) : null}

      {hopsOpen ? (
        <HopBetsModal
          bets={state.bets}
          take={state.take}
          chip={state.chip}
          onTap={onHopCell}
          onClear={clearHop}
          onClearAll={clearHops}
          onClose={() => setHopsOpen(false)}
        />
      ) : null}

      {leaveOpen ? (
        <PracticeLeaveDialog
          onSaveExit={() => {
            void leaveSaveExit();
          }}
          onEnd={leaveEndGame}
          onCancel={() => setLeaveOpen(false)}
        />
      ) : null}

      {sheet ? (
        <div className="practice-sheet" role="dialog" aria-label="Practice stats">
          <div className="practice-sheet-bar">
            <p>Last rolls</p>
            <button type="button" onClick={() => setSheet(false)}>
              Close
            </button>
          </div>
          <div className="practice-sheet-body">
            <RollStrip rolls={state.rolls} n={72} withPuck />
            <GlancePercents rolls={state.rolls} windowSize={72} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function LearnerInfoBox({
  inspect,
  state,
  onClose,
  onPlace,
  onOpenHops,
}: {
  inspect: LearnInspect;
  state: PracticeState;
  onClose: () => void;
  onPlace: () => void;
  onOpenHops: () => void;
}) {
  const card = learnCardForInspect(inspect, state);
  const preview = inspect.kind === "spot" ? previewLearnPlace(state, inspect.spot) : null;
  return (
    <aside className="learn-info" role="dialog" aria-label="Learner info">
      <div className="learn-info-bar">
        <div>
          <p className="learn-info-kicker">{card.kicker}</p>
          <h2>{card.title}</h2>
        </div>
        <button type="button" className="learn-info-x" onClick={onClose} aria-label="Close learner info">
          ×
        </button>
      </div>
      <div className="learn-info-body">
        <dl className="learn-info-facts">
          {card.facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
        <p className="learn-info-line">
          <b>Wins</b> {card.wins} <b>Loses</b> {card.loses} <b>Push</b> {card.pushes}
        </p>
        {!preview ? <p className="learn-info-note">{card.note}</p> : null}
      </div>
      {preview ? (
        <div className="learn-info-act">
          <button
            type="button"
            className="learn-info-place"
            onClick={onPlace}
            disabled={!preview.legal}
          >
            {preview.button}
          </button>
          {preview.reason ? <span className="learn-info-why">{preview.reason}</span> : null}
        </div>
      ) : inspect.kind === "hops" ? (
        <div className="learn-info-act">
          <button type="button" className="learn-info-place" onClick={onOpenHops}>
            Open Hop Bets
          </button>
        </div>
      ) : null}
    </aside>
  );
}

export function RotatePrompt() {
  return (
    <div className="rotate-prompt">
      <p className="rotate-mark">CRAPS</p>
      <div className="rotate-phone" aria-hidden>
        <div className="rotate-phone-body">
          <div className="rotate-mini-felt" />
        </div>
      </div>
      <h1>
        Turn the phone
        <br />
        sideways
      </h1>
      <p>A real table layout. Landscape is how the pit is built.</p>
    </div>
  );
}
