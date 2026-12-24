"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
} from "react";
import type {
  CustomStrategy,
  Die,
  Goal,
  Roll,
  Session,
  StrategyId,
  TableRules,
  Total,
} from "./types";
import { asTotal } from "./dice";
import { replayTable } from "./lastRoll";
import { emptyBets, settle, upFrontVigCharge, workingAmount } from "./payouts";
import {
  deleteStoredSession,
  emptyPersist,
  parsePersist,
  savePersist,
  SESSION_STORAGE_KEY,
  writeCustom,
  type Persist,
} from "./sessionPersist";
import {
  alignBetsToPuck,
  betsAfterRoll,
  lookupCustom,
  seedBets,
} from "./strategies";

const MAX_LIVE = 200;

type StartInput = {
  casino: string;
  buyIn: number;
  unit: number;
  winGoal: Goal | null;
  lossLimit: Goal | null;
  table: TableRules;
  strategyId: StrategyId;
  puckOn: boolean;
  point: 4 | 5 | 6 | 8 | 9 | 10;
};

type Action =
  | { type: "hydrate"; data: Persist }
  | { type: "replace"; data: Persist };

function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* insecure http origin */
  }
  return `s-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function load(): Persist {
  if (typeof window === "undefined") return emptyPersist();
  return parsePersist(localStorage.getItem(SESSION_STORAGE_KEY));
}

function save(p: Persist) {
  if (typeof window === "undefined") return;
  savePersist(localStorage, p);
}

function dollarsFromGoal(g: Goal | null, buyIn: number, unit: number, elapsedMin: number): number | null {
  if (!g) return null;
  if (g.kind === "dollars") return g.value;
  if (g.kind === "percent") return buyIn * (g.value / 100);
  if (g.kind === "units") return unit * g.value;
  if (g.kind === "minutes") return elapsedMin >= g.value ? 0 : null;
  return null;
}

function activeOf(data: Persist): Session | null {
  if (!data.activeId) return null;
  return data.sessions.find((s) => s.id === data.activeId && !s.endedAt) ?? null;
}

function seedFor(
  id: StrategyId,
  table: TableRules,
  customs: CustomStrategy[],
  puckOn: boolean,
  point?: 4 | 5 | 6 | 8 | 9 | 10,
) {
  return seedBets(id, table, lookupCustom(id, customs), puckOn, puckOn ? point : undefined);
}

function rebuild(base: Session, rolls: Roll[], customs: CustomStrategy[]): Session {
  const played = replayTable({
    strategyId: base.strategyId,
    table: base.table,
    rolls,
    customs,
    startPuck: base.startPuck,
    puckMarks: base.puckMarks,
    buyIn: base.buyIn,
  });
  return {
    ...base,
    rolls: played.rolls,
    puck: played.puck,
    bets: played.bets,
    pnl: played.pnl,
    shooterPnl: played.shooterPnl,
    shooter: played.shooter,
    bankroll: base.buyIn + played.pnl,
    hitCounts: played.hits,
    lastShooter: played.lastShooter,
    lastShooterPnl: played.lastShooterPnl,
    puckMarks: (base.puckMarks ?? []).filter((m) => m.atRoll <= rolls.length),
  };
}

function reducer(state: Persist, action: Action): Persist {
  if (action.type === "hydrate" || action.type === "replace") return action.data;
  return state;
}

type Store = {
  hydrated: boolean;
  sessions: Session[];
  customStrategies: CustomStrategy[];
  active: Session | null;
  start: (input: StartInput) => string;
  end: () => void;
  addPair: (a: Die, b: Die) => void;
  addTotal: (total: Total) => void;
  undo: () => void;
  replaceLast: (a: Die | null, b: Die | null, total: Total) => void;
  setPuck: (on: boolean, point?: 4 | 5 | 6 | 8 | 9 | 10) => void;
  resume: (id: string) => void;
  deleteSession: (id: string) => void;
  saveCustom: (input: Omit<CustomStrategy, "id" | "createdAt">, existingId?: string) => string;
  deleteCustom: (id: string) => void;
  goalBanner: string | null;
  clearBanner: () => void;
};

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [data, dispatch] = useReducer(reducer, emptyPersist());
  const [ready, setReady] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    const p = load();
    dispatch({ type: "hydrate", data: p });
    setReady(true);
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SESSION_STORAGE_KEY) return;
      dispatch({ type: "hydrate", data: load() });
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const commit = useCallback((next: Persist) => {
    save(next);
    dispatch({ type: "replace", data: next });
  }, []);

  const start = useCallback(
    (input: StartInput) => {
      const id = uid();
      const prev = load();
      const puck = input.puckOn ? { on: true as const, point: input.point } : { on: false as const };
      const bets = seedFor(
        input.strategyId,
        input.table,
        prev.customStrategies,
        input.puckOn,
        input.puckOn ? input.point : undefined,
      );
      const seedVig = upFrontVigCharge(emptyBets(), bets, input.table);
      const session: Session = {
        id,
        casino: input.casino,
        startedAt: Date.now(),
        endedAt: null,
        buyIn: input.buyIn,
        unit: input.unit,
        winGoal: input.winGoal,
        lossLimit: input.lossLimit,
        table: input.table,
        strategyId: input.strategyId,
        puck,
        startPuck: puck,
        rolls: [],
        shooter: 1,
        pnl: -seedVig,
        shooterPnl: -seedVig,
        bankroll: input.buyIn - seedVig,
        bets,
        goalHitAt: null,
        lossHitAt: null,
        notes: "",
      };
      commit({
        sessions: [session, ...prev.sessions],
        activeId: id,
        customStrategies: prev.customStrategies,
      });
      setBanner(null);
      return id;
    },
    [commit]
  );

  const patchActive = useCallback(
    (fn: (s: Session) => Session) => {
      const cur = activeOf(data);
      if (!cur) return;
      const nextS = fn(cur);
      commit({
        sessions: data.sessions.map((s) => (s.id === cur.id ? nextS : s)),
        activeId: data.activeId,
        customStrategies: data.customStrategies,
      });
    },
    [commit, data]
  );

  const applyRoll = useCallback(
    (roll: Omit<Roll, "shooter" | "at">) => {
      patchActive((s) => {
        if (s.rolls.length >= MAX_LIVE) return s;
        const full: Roll = { ...roll, shooter: s.shooter, at: Date.now() };
        const custom = lookupCustom(s.strategyId, data.customStrategies);
        const settled = settle(s.bets, s.puck, full, s.table, !custom);
        const { delta, call } = settled;
        let shooter = s.shooter;
        let shooterPnl = s.shooterPnl + delta;
        const cash = custom
          ? Math.max(0, s.buyIn + s.pnl + delta - workingAmount(settled.bets))
          : undefined;
        const stepped = betsAfterRoll(
          s.strategyId,
          settled.bets,
          s.table,
          s.puck,
          call,
          full,
          s.hitCounts ?? {},
          custom,
          cash,
        );
        const bets = stepped.bets;
        const placedVig = upFrontVigCharge(settled.bets, bets, s.table);
        let hitCounts = stepped.hits;
        shooterPnl -= placedVig;
        if (call.sevenOut) {
          s.lastShooter = s.shooter;
          s.lastShooterPnl = shooterPnl;
          shooter += 1;
          shooterPnl = 0;
          hitCounts = {};
        }
        const pnl = s.pnl + delta - placedVig;
        const elapsed = (Date.now() - s.startedAt) / 60000;
        let goalHitAt = s.goalHitAt;
        let lossHitAt = s.lossHitAt;
        let nextBanner: string | null = null;
        const winNeed = dollarsFromGoal(s.winGoal, s.buyIn, s.unit, elapsed);
        const lossNeed = dollarsFromGoal(s.lossLimit, s.buyIn, s.unit, elapsed);
        if (!goalHitAt && winNeed != null && s.winGoal?.kind === "minutes" && elapsed >= s.winGoal.value) {
          goalHitAt = Date.now();
          nextBanner = "Time goal — check your stack.";
        } else if (!goalHitAt && winNeed != null && s.winGoal?.kind !== "minutes" && pnl >= winNeed) {
          goalHitAt = Date.now();
          nextBanner = "Goal hit — walk.";
        }
        if (!lossHitAt && lossNeed != null && s.lossLimit?.kind !== "minutes" && pnl <= -Math.abs(lossNeed)) {
          lossHitAt = Date.now();
          nextBanner = "Loss limit — walk.";
        }
        if (nextBanner) {
          setBanner(nextBanner);
          if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate([90, 50, 90]);
        }
        return {
          ...s,
          rolls: [...s.rolls, full],
          puck: call.puck,
          bets,
          pnl,
          shooterPnl,
          bankroll: s.buyIn + pnl,
          shooter,
          hitCounts,
          goalHitAt,
          lossHitAt,
        };
      });
    },
    [patchActive, data.customStrategies]
  );

  const addPair = useCallback((a: Die, b: Die) => {
    applyRoll({ a, b, total: asTotal(a + b) });
  }, [applyRoll]);

  const addTotal = useCallback((total: Total) => {
    applyRoll({ a: null, b: null, total });
  }, [applyRoll]);

  const undo = useCallback(() => {
    const cur = activeOf(data);
    if (!cur || cur.rolls.length === 0) return;
    commit({
      sessions: data.sessions.map((s) =>
        s.id === cur.id ? rebuild(cur, cur.rolls.slice(0, -1), data.customStrategies) : s,
      ),
      activeId: data.activeId,
      customStrategies: data.customStrategies,
    });
  }, [commit, data]);

  const replaceLast = useCallback(
    (a: Die | null, b: Die | null, total: Total) => {
      const cur = activeOf(data);
      if (!cur || cur.rolls.length === 0) return;
      const last = cur.rolls[cur.rolls.length - 1];
      const rolls = [...cur.rolls.slice(0, -1), { ...last, a, b, total }];
      commit({
        sessions: data.sessions.map((s) =>
          s.id === cur.id ? rebuild(cur, rolls, data.customStrategies) : s,
        ),
        activeId: data.activeId,
        customStrategies: data.customStrategies,
      });
    },
    [commit, data]
  );

  const setPuck = useCallback(
    (on: boolean, point?: 4 | 5 | 6 | 8 | 9 | 10) => {
      const custom = lookupCustom(
        activeOf(data)?.strategyId ?? "track",
        data.customStrategies,
      );
      patchActive((s) => {
        const puck = on && point ? { on: true as const, point } : { on: false as const };
        const puckMarks = [
          ...(s.puckMarks ?? []).filter((m) => m.atRoll !== s.rolls.length),
          { atRoll: s.rolls.length, puck },
        ];
        const bets =
          s.puck.on === puck.on
            ? s.bets
            : alignBetsToPuck(
                s.strategyId,
                s.bets,
                s.table,
                puck.on,
                custom,
                puck.on ? puck.point : undefined,
              );
        const vig = s.puck.on === puck.on ? 0 : upFrontVigCharge(s.bets, bets, s.table);
        return {
          ...s,
          puck,
          puckMarks,
          bets,
          pnl: s.pnl - vig,
          shooterPnl: s.shooterPnl - vig,
          bankroll: s.buyIn + s.pnl - vig,
        };
      });
    },
    [data, patchActive]
  );

  const end = useCallback(() => {
    const cur = activeOf(data);
    if (!cur) return;
    commit({
      sessions: data.sessions.map((s) => (s.id === cur.id ? { ...s, endedAt: Date.now() } : s)),
      activeId: null,
      customStrategies: data.customStrategies,
    });
    setBanner(null);
  }, [commit, data]);

  const resume = useCallback(
    (id: string) => {
      commit({ ...data, activeId: id });
    },
    [commit, data]
  );

  const deleteSession = useCallback((id: string) => {
    if (typeof window === "undefined") return;
    const fresh = parsePersist(localStorage.getItem(SESSION_STORAGE_KEY));
    const next = deleteStoredSession(localStorage, id);
    dispatch({ type: "replace", data: next });
    if (fresh.activeId === id) setBanner(null);
  }, []);

  const saveCustom = useCallback(
    (input: Omit<CustomStrategy, "id" | "createdAt">, existingId?: string) => {
      const written = writeCustom(
        data.customStrategies,
        input,
        existingId,
        Date.now(),
        `custom-${uid()}`,
      );
      commit({
        ...data,
        customStrategies: written.customs,
      });
      return written.saved.id;
    },
    [commit, data]
  );

  const deleteCustom = useCallback(
    (id: string) => {
      commit({
        ...data,
        customStrategies: data.customStrategies.filter((c) => c.id !== id),
      });
    },
    [commit, data]
  );

  const active = useMemo(() => activeOf(data), [data]);

  const value: Store = {
    hydrated: ready,
    sessions: data.sessions,
    customStrategies: data.customStrategies,
    active,
    start,
    end,
    addPair,
    addTotal,
    undo,
    replaceLast,
    setPuck,
    resume,
    deleteSession,
    saveCustom,
    deleteCustom,
    goalBanner: banner,
    clearBanner: () => setBanner(null),
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error("store");
  return v;
}
