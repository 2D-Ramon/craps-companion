"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DeleteSessionDialog } from "@/components/DeleteSessionDialog";
import { RollStrip } from "@/components/RollStrip";
import { money, when } from "@/lib/format";
import { canDeleteSession, sessionDeleteLabel } from "@/lib/sessionPersist";
import { usableRolls } from "@/lib/stats";
import {
  STRATEGIES,
  describeCustom,
  lookupCustom,
  simulateOnRolls,
  strategyLabel,
} from "@/lib/strategies";
import { useStore } from "@/lib/store";
import type { Roll, Session, StrategyId } from "@/lib/types";

const MAX_REPLAY = 5;

function stamp(ts: number | null | undefined): string {
  if (typeof ts !== "number" || !Number.isFinite(ts)) return "Unknown date";
  return when(ts);
}

function sessionRolls(session: Session): Roll[] {
  return usableRolls(session.rolls);
}

function sessionPnl(session: Session): number {
  return typeof session.pnl === "number" && Number.isFinite(session.pnl) ? session.pnl : 0;
}

export function HistoryBoard() {
  const { sessions, resume, active, customStrategies, deleteSession } = useStore();
  const router = useRouter();
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef<"trigger" | null>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusPlan = useRef<{ index: number } | null>(null);
  const list = (Array.isArray(sessions) ? sessions : []).filter(
    (s): s is Session => !!s && typeof s === "object" && typeof s.id === "string" && s.id.length > 0,
  );
  const session = list.find((s) => s.id === openId) ?? null;
  const pending = list.find((s) => s.id === pendingId) ?? null;

  useEffect(() => {
    if (pendingId) return;
    let target: HTMLElement | null = null;
    if (restoreFocus.current === "trigger") {
      const el = returnFocus.current;
      target = el?.isConnected ? el : null;
      restoreFocus.current = null;
      returnFocus.current = null;
      focusPlan.current = null;
    } else if (focusPlan.current) {
      const plan = focusPlan.current;
      focusPlan.current = null;
      const rows = list;
      if (!rows.length) target = headingRef.current;
      else {
        const index = plan.index >= rows.length ? rows.length - 1 : plan.index;
        target = rowRefs.current.get(rows[index].id) ?? headingRef.current;
      }
    }
    if (!target) return;
    const node = target;
    queueMicrotask(() => {
      if (node.isConnected) node.focus();
    });
  }, [pendingId, openId, sessions, list]);

  function askDelete(id: string, trigger: HTMLElement) {
    returnFocus.current = trigger;
    setPendingId(id);
  }

  function cancelDelete() {
    restoreFocus.current = "trigger";
    setPendingId(null);
  }

  function confirmDelete() {
    if (!pendingId) return;
    const id = pendingId;
    const index = list.findIndex((s) => s.id === id);
    focusPlan.current = { index: index < 0 ? 0 : index };
    restoreFocus.current = null;
    deleteSession(id);
    if (openId === id) setOpenId(null);
    setPendingId(null);
  }

  let body: ReactNode;
  if (!list.length) {
    body = (
      <div className="empty-help">
        <h1 ref={headingRef} tabIndex={-1} className="font-[family-name:var(--font-display)] text-2xl text-gold">
          History
        </h1>
        <p className="text-muted mt-3">
          Finished sessions land here. Replay those exact dice on up to five strategies — including
          track-only nights.
        </p>
        <Link href="/table" className="inline-block mt-4">
          Buy in on Table
        </Link>
      </div>
    );
  } else if (session) {
    body = (
      <ReplayView
        session={session}
        live={active?.id === session.id && !session.endedAt}
        onBack={() => setOpenId(null)}
        onResume={() => {
          resume(session.id);
          router.push("/table");
        }}
        onDelete={
          canDeleteSession(session.id, active)
            ? (trigger) => askDelete(session.id, trigger)
            : undefined
        }
      />
    );
  } else {
    body = (
      <div className="space-y-4">
        <h1 ref={headingRef} tabIndex={-1} className="font-[family-name:var(--font-display)] text-2xl text-gold">
          History
        </h1>
        <p className="text-sm text-muted">
          Open a session to replay those exact dice on up to {MAX_REPLAY} strategies — including
          track-only rolls.
        </p>
        {list.map((s) => {
          const live = active?.id === s.id && !s.endedAt;
          const rolls = sessionRolls(s);
          const pnl = sessionPnl(s);
          const allowDelete = canDeleteSession(s.id, active);
          return (
            <div key={s.id} className="pit-card session-row">
              <button
                type="button"
                ref={(node) => {
                  if (node) rowRefs.current.set(s.id, node);
                  else rowRefs.current.delete(s.id);
                }}
                onClick={() => {
                  if (live) router.push("/table");
                  else setOpenId(s.id);
                }}
                className="min-w-0 flex-1 text-left px-3 py-3"
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold truncate">{s.casino || "Table"}</span>
                  <span className={`shrink-0 ${pnl >= 0 ? "text-win" : "text-danger"}`}>
                    {money(pnl, true)}
                  </span>
                </div>
                <p className="text-xs text-muted mt-1">
                  {stamp(s.startedAt)}
                  {s.endedAt ? ` → ${stamp(s.endedAt)}` : " · open"} · {rolls.length} rolls ·{" "}
                  {typeof s.strategyId === "string"
                    ? strategyLabel(s.strategyId, customStrategies)
                    : "Unknown strategy"}
                  {live ? " · LIVE" : ""}
                </p>
                {rolls.length > 0 && (
                  <div className="mt-2 pointer-events-none">
                    <RollStrip rolls={rolls} n={12} />
                  </div>
                )}
                {(s.goalHitAt || s.lossHitAt) && (
                  <p className="text-xs text-gold mt-1">
                    {s.goalHitAt ? "Win goal hit" : ""}
                    {s.goalHitAt && s.lossHitAt ? " · " : ""}
                    {s.lossHitAt ? "Loss limit hit" : ""}
                  </p>
                )}
              </button>
              {allowDelete ? (
                <button
                  type="button"
                  className="session-delete"
                  aria-label={`Delete session ${sessionDeleteLabel(s, customStrategies)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    askDelete(s.id, event.currentTarget);
                  }}
                >
                  <TrashIcon />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <>
      {body}
      {pending ? (
        <DeleteSessionDialog
          summary={sessionDeleteLabel(pending, customStrategies)}
          onCancel={cancelDelete}
          onConfirm={confirmDelete}
        />
      ) : null}
    </>
  );
}

function TrashIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M8 7l1 13h6l1-13" />
    </svg>
  );
}

function ReplayView({
  session,
  live,
  onBack,
  onResume,
  onDelete,
}: {
  session: Session;
  live: boolean;
  onBack: () => void;
  onResume: () => void;
  onDelete?: (trigger: HTMLElement) => void;
}) {
  const { customStrategies } = useStore();
  const original = session.strategyId;
  const rolls = sessionRolls(session);
  const pnl = sessionPnl(session);
  const buyIn = typeof session.buyIn === "number" && Number.isFinite(session.buyIn) ? session.buyIn : 0;
  const [picked, setPicked] = useState<StrategyId[]>(() => [original]);

  const options: { id: StrategyId; name: string; blurb: string }[] = [
    ...STRATEGIES.map((id) => ({
      id,
      name: strategyLabel(id),
      blurb: "",
    })),
    ...customStrategies.map((c) => ({
      id: c.id,
      name: c.name,
      blurb: describeCustom(c),
    })),
  ];
  if (original && !options.some((o) => o.id === original)) {
    options.unshift({
      id: original,
      name: strategyLabel(original, customStrategies),
      blurb: "Followed this session",
    });
  }

  function toggle(id: StrategyId) {
    setPicked((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= MAX_REPLAY) return cur;
      return [...cur, id];
    });
  }

  const results = useMemo(() => {
    if (!rolls.length || !session.table) return [];
    try {
      return picked.map((id) => {
        const custom = lookupCustom(id, customStrategies);
        const { pnl: replayPnl } = simulateOnRolls(id, session.table, rolls, custom);
        return { id, pnl: replayPnl, original: id === original };
      });
    } catch {
      return [];
    }
  }, [picked, rolls, session.table, customStrategies, original]);

  const ranked = [...results].sort((a, b) => b.pnl - a.pnl);
  const deleteLabel = sessionDeleteLabel(session, customStrategies);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={onBack} className="text-sm text-gold min-h-11 px-1">
          ← History
        </button>
        {onDelete ? (
          <button
            type="button"
            className="session-delete"
            aria-label={`Delete session ${deleteLabel}`}
            onClick={(event) => onDelete(event.currentTarget)}
          >
            <TrashIcon />
          </button>
        ) : null}
      </div>
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl text-gold">
          {session.casino || "Table"}
        </h1>
        <p className="text-sm text-muted mt-1">
          {stamp(session.startedAt)}
          {session.endedAt ? ` → ${stamp(session.endedAt)}` : " · open"} · {rolls.length} rolls ·
          followed{" "}
          {typeof original === "string" ? strategyLabel(original, customStrategies) : "Unknown strategy"}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-black/30 border border-gold/15 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-muted">Actual P/L</p>
          <p className={`text-xl font-semibold ${pnl >= 0 ? "text-win" : "text-danger"}`}>
            {money(pnl, true)}
          </p>
        </div>
        <div className="rounded-xl bg-black/30 border border-gold/15 px-3 py-2.5">
          <p className="text-[10px] uppercase tracking-widest text-muted">Buy-in</p>
          <p className="text-xl font-semibold">{money(buyIn)}</p>
        </div>
      </div>

      {rolls.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-widest text-muted mb-2">These dice</p>
          <RollStrip rolls={rolls} n={21} withPuck />
        </div>
      )}

      {!session.endedAt && (
        <button
          type="button"
          onClick={onResume}
          className="w-full h-12 rounded-xl bg-gold text-felt-deep font-semibold"
        >
          {live ? "Back to live table" : "Resume session"}
        </button>
      )}

      {rolls.length === 0 ? (
        <p className="text-sm text-muted">No rolls on this session yet — nothing to replay.</p>
      ) : (
        <>
          <div>
            <p className="text-sm font-semibold">Replay on other strategies</p>
            <p className="text-xs text-muted mt-1">
              Same dice, same table min / field. Pick up to {MAX_REPLAY}. Works for a strategy you
              followed and for track-only sessions.
            </p>
          </div>
          <div className="space-y-2">
            {options.map((opt) => {
              const on = picked.includes(opt.id);
              const full = !on && picked.length >= MAX_REPLAY;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={full}
                  onClick={() => toggle(opt.id)}
                  className={`w-full text-left rounded-xl px-3 py-3 border ${
                    on ? "border-gold bg-gold/15" : "border-gold/20 bg-black/20"
                  } ${full ? "opacity-40" : ""}`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">{opt.name}</span>
                    {opt.id === original && (
                      <span className="text-[10px] uppercase tracking-widest text-gold">Followed</span>
                    )}
                  </div>
                  {opt.blurb ? <p className="text-xs text-muted mt-0.5">{opt.blurb}</p> : null}
                </button>
              );
            })}
          </div>
          <p className="text-xs text-muted">
            {picked.length}/{MAX_REPLAY} selected
          </p>

          {ranked.length > 0 && (
            <div className="rounded-xl border border-gold/20 bg-black/25 overflow-hidden">
              <p className="px-3 py-2 text-[11px] uppercase tracking-widest text-muted">
                Result on these {rolls.length} rolls
              </p>
              <ul>
                {ranked.map((r) => (
                  <li
                    key={r.id}
                    className="flex justify-between px-3 py-2.5 border-t border-gold/10 text-sm"
                  >
                    <span>
                      {strategyLabel(r.id, customStrategies)}
                      {r.original ? " · followed" : ""}
                    </span>
                    <span className={r.pnl >= 0 ? "text-win font-semibold" : "text-danger font-semibold"}>
                      {money(r.pnl, true)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
