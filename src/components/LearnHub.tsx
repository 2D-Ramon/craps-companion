"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { DiceFace } from "@/components/DiceFace";
import {
  LEARN_BETS,
  LEARN_SECTIONS,
  LEARN_VIDEO,
  WALKTHROUGH_STEP_COUNT,
  WALKTHROUGH_STEPS,
  walkthroughStepLabel,
  type LearnSectionId,
} from "@/lib/learn";

export function LearnHub() {
  const [section, setSection] = useState<LearnSectionId>("basics");
  const tablistId = useId();
  const refs = useRef<Partial<Record<LearnSectionId, HTMLButtonElement | null>>>({});

  function select(next: LearnSectionId, focus = false) {
    setSection(next);
    if (focus) queueMicrotask(() => refs.current[next]?.focus());
  }

  function moveTab(from: LearnSectionId, dir: -1 | 1) {
    const i = LEARN_SECTIONS.findIndex((s) => s.id === from);
    const next = LEARN_SECTIONS[(i + dir + LEARN_SECTIONS.length) % LEARN_SECTIONS.length];
    if (next) select(next.id, true);
  }

  return (
    <div className="learn-hub">
      <h1 className="font-[family-name:var(--font-display)] text-2xl text-gold">Learn</h1>

      <div className="learn-tabs is-three" role="tablist" aria-label="Learn sections" id={tablistId}>
        {LEARN_SECTIONS.map((item) => {
          const selected = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`${tablistId}-${item.id}`}
              aria-selected={selected}
              aria-controls={`${tablistId}-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              className={selected ? "learn-tab is-on" : "learn-tab"}
              ref={(node) => {
                refs.current[item.id] = node;
              }}
              onClick={() => select(item.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                  event.preventDefault();
                  moveTab(item.id, 1);
                } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                  event.preventDefault();
                  moveTab(item.id, -1);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  select(LEARN_SECTIONS[0].id, true);
                } else if (event.key === "End") {
                  event.preventDefault();
                  select(LEARN_SECTIONS[LEARN_SECTIONS.length - 1].id, true);
                }
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${tablistId}-panel-${section}`}
        aria-labelledby={`${tablistId}-${section}`}
        className="learn-panel"
      >
        {section === "basics" ? <BasicsSection /> : null}
        {section === "bets" ? <BetsSection /> : null}
        {section === "walkthrough" ? <WalkthroughSection /> : null}
      </div>
    </div>
  );
}

function BasicsSection() {
  return (
    <div className="learn-stack">
      <section className="pit-card learn-card">
        <h2>How to play</h2>
        <div className="learn-video">
          <iframe
            src={LEARN_VIDEO.embedSrc}
            title={LEARN_VIDEO.title}
            allowFullScreen
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
        <a
          className="learn-yt"
          href={LEARN_VIDEO.watchUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Open on YouTube
        </a>
      </section>

      <section className="pit-card learn-card">
        <h2>How a shooter&apos;s turn works</h2>
        <p className="learn-lead">
          Craps is two phases. The puck tells you which one you are in.
        </p>

        <article className="learn-phase">
          <p className="learn-kicker">Come-out roll</p>
          <p className="learn-puck is-off">Puck OFF</p>
          <ol className="learn-steps">
            <li>
              <strong>7 or 11</strong> wins the Pass Line. The shooter keeps the dice.
            </li>
            <li>
              <strong>2, 3, or 12</strong> is craps. Pass Line loses. The shooter still rolls again.
            </li>
            <li>
              <strong>4, 5, 6, 8, 9, or 10</strong> sets the Point. The puck flips ON that number.
            </li>
          </ol>
        </article>

        <article className="learn-phase">
          <p className="learn-kicker">Point phase</p>
          <p className="learn-puck is-on">Puck ON</p>
          <ol className="learn-steps">
            <li>
              Roll the <strong>Point</strong> before a 7 and Pass Line wins. The puck flips OFF and a
              new come-out begins.
            </li>
            <li>
              A <strong>7-out</strong> ends the shooter&apos;s turn. Pass Line loses, the puck flips
              OFF, and the dice pass to the next shooter.
            </li>
          </ol>
        </article>
      </section>
    </div>
  );
}

function BetsSection() {
  return (
    <div className="learn-stack">
      <p className="learn-lead">
        Standard payouts and house edges. Always confirm the felt in front of you — some tables bar a
        different number or pay Field differently.
      </p>
      <ul className="learn-bets">
        {LEARN_BETS.map((bet) => (
          <li key={bet.id} className="pit-card learn-bet">
            <div className="learn-bet-head">
              <p className="learn-bet-name">{bet.name}</p>
              <p className="learn-bet-pays">{bet.pays}</p>
            </div>
            <p className="learn-bet-edge">House edge {bet.edge}</p>
            <p className="learn-bet-note">{bet.note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function WalkthroughSection() {
  const [index, setIndex] = useState(0);
  const step = WALKTHROUGH_STEPS[index] ?? WALKTHROUGH_STEPS[0];
  const last = index >= WALKTHROUGH_STEP_COUNT - 1;

  return (
    <div className="learn-stack">
      <section className="pit-card learn-card">
        <div className="learn-walk-head">
          <h2>{step.title}</h2>
          <p className="learn-step-ind" aria-live="polite">
            {walkthroughStepLabel(step.n)}
          </p>
        </div>

        <p className={step.puck === "OFF" ? "learn-puck is-off" : "learn-puck is-on"}>
          Puck {step.puck}
        </p>

        {step.rolls.length ? (
          <div className="learn-rolls">
            {step.rolls.map((roll) => (
              <div key={`${step.n}-${roll.label}-${roll.total}`} className="learn-roll">
                <p className="learn-kicker">{roll.label}</p>
                <div className="learn-dice" aria-label={`Rolled ${roll.a} and ${roll.b}, total ${roll.total}`}>
                  <DiceFace n={roll.a} size={48} />
                  <DiceFace n={roll.b} size={48} />
                  <p className="learn-total">{roll.total}</p>
                </div>
                {roll.puckAfter ? (
                  <p className={roll.puckAfter === "OFF" ? "learn-puck is-off" : "learn-puck is-on"}>
                    Puck {roll.puckAfter}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="learn-ready">Dice are with the shooter. Ready to roll.</p>
        )}

        <div className="learn-walk-grid">
          <div>
            <p className="learn-kicker">Active bets</p>
            <ul className="learn-active">
              {step.bets.map((bet) => (
                <li key={bet.name}>
                  <span>{bet.name}</span>
                  <span>{bet.amount > 0 ? `$${bet.amount}` : "—"}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="learn-kicker">This roll</p>
            <p className={step.result > 0 ? "learn-result is-win" : step.result < 0 ? "learn-result is-loss" : "learn-result"}>
              {step.resultLabel}
            </p>
          </div>
        </div>

        <p className="learn-why">
          <strong>Why. </strong>
          {step.why}
        </p>

        <div className="learn-walk-nav">
          <button
            type="button"
            className="pit-btn learn-nav-btn"
            onClick={() => setIndex((n) => Math.max(0, n - 1))}
            disabled={index === 0}
          >
            Back
          </button>
          <button
            type="button"
            className="pit-btn learn-nav-btn"
            onClick={() => setIndex(0)}
          >
            Reset
          </button>
          <button
            type="button"
            className="pit-btn pit-btn-gold learn-nav-btn"
            onClick={() => setIndex((n) => Math.min(WALKTHROUGH_STEP_COUNT - 1, n + 1))}
            disabled={last}
          >
            Next
          </button>
        </div>
      </section>

      <Link href="/practice" className="pit-btn pit-btn-gold learn-practice">
        Try it on the Practice Table
      </Link>
    </div>
  );
}
