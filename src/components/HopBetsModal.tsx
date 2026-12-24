"use client";

import { useEffect, useRef } from "react";
import { ChipStack } from "@/components/ChipDisc";
import {
  EASY_HOPS,
  HARD_HOPS,
  hopDice,
  hopPaysToOne,
  hopsTotal,
} from "@/lib/practice";
import type { Die, HopKey, PracticeBets } from "@/lib/types";

function DiePip({ n, size = 16 }: { n: Die; size?: number }) {
  const pips: Record<Die, [number, number][]> = {
    1: [[50, 50]],
    2: [
      [28, 28],
      [72, 72],
    ],
    3: [
      [28, 28],
      [50, 50],
      [72, 72],
    ],
    4: [
      [28, 28],
      [72, 28],
      [28, 72],
      [72, 72],
    ],
    5: [
      [28, 28],
      [72, 28],
      [50, 50],
      [28, 72],
      [72, 72],
    ],
    6: [
      [28, 28],
      [72, 28],
      [28, 50],
      [72, 50],
      [28, 72],
      [72, 72],
    ],
  };
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className="cs-die" aria-hidden>
      <rect x="6" y="6" width="88" height="88" rx="16" fill="#b42318" />
      {pips[n].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={n === 6 ? 8 : 9} fill="#fff" />
      ))}
    </svg>
  );
}

function HopCell({
  hop,
  amount,
  take,
  onTap,
  onClear,
}: {
  hop: HopKey;
  amount: number;
  take: boolean;
  onTap: (hop: HopKey) => void;
  onClear: (hop: HopKey) => void;
}) {
  const { a, b } = hopDice(hop);
  return (
    <div className={`hop-cell ${amount ? "has-bet" : ""}`}>
      <button
        type="button"
        className="hop-cell-main"
        onClick={() => onTap(hop)}
        aria-label={`${take ? "Remove from" : "Place on"} hop ${hop}${amount ? `, $${Math.round(amount)} up` : ""}`}
      >
        <span className="hop-pips">
          <DiePip n={a} />
          <DiePip n={b} />
        </span>
        <span className="hop-pair">{hop}</span>
        <span className="hop-pay">{hopPaysToOne(hop)}:1</span>
        {amount > 0 ? <ChipStack amount={amount} compact /> : null}
      </button>
      {amount > 0 ? (
        <button
          type="button"
          className="hop-cell-x"
          onClick={() => onClear(hop)}
          aria-label={`Clear hop ${hop}`}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

export function HopBetsModal({
  bets,
  take,
  chip,
  onTap,
  onClear,
  onClearAll,
  onClose,
}: {
  bets: PracticeBets;
  take: boolean;
  chip: number;
  onTap: (hop: HopKey) => void;
  onClear: (hop: HopKey) => void;
  onClearAll: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const total = hopsTotal(bets);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="hop-modal" role="dialog" aria-modal="true" aria-labelledby="hop-modal-title">
      <div className="hop-modal-bar">
        <div>
          <p className="hop-modal-kicker">One-roll · exact pair</p>
          <h2 id="hop-modal-title">Hop Bets</h2>
        </div>
        <button ref={closeRef} type="button" className="hop-modal-x" onClick={onClose} aria-label="Close hop bets">
          ×
        </button>
      </div>
      <p className="hop-modal-note">
        {take ? "REMOVE" : "PLACE"} · ${chip} chip
        {total ? ` · $${Math.round(total)} up` : ""}. Easy hops pay 15:1. Hard hops pay 30:1.
        A pair wins in either order.
      </p>
      <div className="hop-modal-body">
        <section>
          <h3>Easy hops · 15:1</h3>
          <div className="hop-grid">
            {EASY_HOPS.map((hop) => (
              <HopCell
                key={hop}
                hop={hop}
                amount={bets.hops?.[hop] || 0}
                take={take}
                onTap={onTap}
                onClear={onClear}
              />
            ))}
          </div>
        </section>
        <section>
          <h3>Hard hops · 30:1</h3>
          <div className="hop-grid hop-grid-hard">
            {HARD_HOPS.map((hop) => (
              <HopCell
                key={hop}
                hop={hop}
                amount={bets.hops?.[hop] || 0}
                take={take}
                onTap={onTap}
                onClear={onClear}
              />
            ))}
          </div>
        </section>
      </div>
      <div className="hop-modal-act">
        <button type="button" className="hop-clear" onClick={onClearAll}>
          Clear hops
        </button>
        <button type="button" className="hop-done" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
