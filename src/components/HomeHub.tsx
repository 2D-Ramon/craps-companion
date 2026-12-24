"use client";

import Link from "next/link";
import { LookSwitch } from "@/components/LookSwitch";
import { money } from "@/lib/format";
import { CRAPS_RULES, RAIL_ETIQUETTE_RULES } from "@/lib/rules";
import { useStore } from "@/lib/store";

export function HomeHub() {
  const { active } = useStore();
  const live = Boolean(active && !active.endedAt);

  return (
    <div className="home-hub">
      <h1 className="font-[family-name:var(--font-display)] text-2xl text-gold">Home</h1>

      <section className="pit-card home-card">
        <p className="home-kicker">Live table</p>
        {live && active ? (
          <>
            <p className="home-title">Session in progress</p>
            <p className="home-copy">
              {active.casino || "Table"} · buy-in {money(active.buyIn)} · {active.rolls.length} rolls
            </p>
            <Link href="/table" className="pit-btn pit-btn-gold home-cta">
              Resume live session
            </Link>
          </>
        ) : (
          <>
            <p className="home-title">Ready when you are</p>
            <p className="home-copy">
              Buy in, pick the system you will follow, then step off the rail and tap the roll.
            </p>
            <Link href="/table" className="pit-btn pit-btn-gold home-cta">
              Start a live table
            </Link>
          </>
        )}
        <div className="home-quick">
          <Link href="/learn" className="pit-btn home-quick-link">
            Learn craps
          </Link>
          <Link href="/practice" className="pit-btn home-quick-link">
            Practice
          </Link>
        </div>
      </section>

      <LookSwitch />

      <section className="pit-card home-card">
        <p className="home-kicker">Account & membership</p>
        <p className="home-title">Guest · Saved on this device</p>
        <p className="home-copy">
          Sessions stay on this phone until accounts exist. Sign in and Free / Pro Monthly Membership
          are coming soon.
        </p>
      </section>

      <section className="pit-card home-card">
        <p className="font-semibold text-gold">How this app works at the rail</p>
        <ol className="list-decimal pl-4 text-muted space-y-1">
          <li>Buy in on Table. Pick or create the strategy you will actually bet.</li>
          <li>Phones are usually banned on the rail — step away, tap the two dice or the total.</li>
          <li>Glance puck, last roll, bank, session P/L. Then get back.</li>
          <li>History replays those exact dice on other systems. Practice is a full layout with computer dice.</li>
        </ol>
      </section>

      <section className="pit-card home-card home-rules-card">
        <p className="home-kicker">Craps Table Etiquette</p>
        <h2 className="home-title">Rail Rules</h2>
        <p className="home-copy">Keep the game moving and the crew on your side.</p>
        <ol className="home-rule-list">
          {RAIL_ETIQUETTE_RULES.map((r) => (
            <li key={r.n} className="home-rule-item">
              <p className="home-rule-n">Rule {r.n}</p>
              <p className="home-rule-body">{r.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="pit-card home-card home-rules-card">
        <p className="home-kicker">Rules 1–12</p>
        <h2 className="home-title">Craps Companion&apos;s Discipline Rules</h2>
        <p className="home-copy">
          These are discipline rules, not a betting system. Strategies live on the Table buy-in screen.
        </p>
        <ol className="home-rule-list">
          {CRAPS_RULES.map((r) => (
            <li key={r.n} className="home-rule-item">
              <p className="home-rule-n">Rule {r.n}</p>
              <p className="font-semibold mt-0.5">{r.title}</p>
              <p className="text-sm text-muted mt-1">
                {r.parts
                  ? r.parts.map((part, i) =>
                      part.kind === "link" ? (
                        <Link key={`${part.href}-${i}`} href={part.href} className="home-rule-link">
                          {part.text}
                        </Link>
                      ) : (
                        <span key={`text-${i}`}>{part.text}</span>
                      ),
                    )
                  : r.body}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
