import { money, when } from "./format";
import { strategyLabel } from "./strategies";
import { migrateCustom } from "./strategyEngine";
import type { CustomStrategy, Session } from "./types";

/** localStorage key written by the store. History is this record, not a second cache. */
export const SESSION_STORAGE_KEY = "craps.v1";

export type Persist = {
  sessions: Session[];
  activeId: string | null;
  customStrategies: CustomStrategy[];
};

export function emptyPersist(): Persist {
  return { sessions: [], activeId: null, customStrategies: [] };
}

/**
 * Save a new custom strategy, or replace an existing one in place.
 * Same id and createdAt stay put so a selected strategy remains selected.
 */
export function writeCustom(
  customs: CustomStrategy[],
  input: Omit<CustomStrategy, "id" | "createdAt">,
  existingId?: string,
  now = Date.now(),
  newId?: string,
): { customs: CustomStrategy[]; saved: CustomStrategy } {
  const name = input.name.trim();
  const list = Array.isArray(customs) ? customs : [];
  if (existingId) {
    const idx = list.findIndex((c) => c && c.id === existingId);
    if (idx >= 0) {
      const prev = list[idx];
      const saved = migrateCustom({
        ...prev,
        ...input,
        name,
        id: prev.id,
        createdAt: prev.createdAt,
      });
      const next = list.slice();
      next[idx] = saved;
      return { customs: next, saved };
    }
  }
  const saved = migrateCustom({
    ...input,
    name,
    id: newId ?? `custom-${now}`,
    createdAt: now,
  });
  return { customs: [saved, ...list], saved };
}

/**
 * The live session stays on the History list as a way back to the table.
 * Delete is withheld for that row so a tap cannot drop the game in progress.
 * The store still clears `activeId` if that id is removed some other way.
 */
export function canDeleteSession(
  sessionId: string | null | undefined,
  active: { id?: string | null } | null | undefined,
): boolean {
  if (typeof sessionId !== "string" || sessionId.length === 0) return false;
  return active?.id !== sessionId;
}

/** Date, strategy, and result, safe for missing or old saved fields. */
export function sessionDeleteLabel(
  session: Partial<Session> | null | undefined,
  customs: CustomStrategy[] = [],
): string {
  const date =
    session && typeof session.startedAt === "number" && Number.isFinite(session.startedAt)
      ? when(session.startedAt)
      : "Unknown date";
  let strategy = "Unknown strategy";
  if (session && typeof session.strategyId === "string" && session.strategyId) {
    try {
      strategy = strategyLabel(session.strategyId, Array.isArray(customs) ? customs : []);
    } catch {
      strategy = "Unknown strategy";
    }
  }
  const result =
    session && typeof session.pnl === "number" && Number.isFinite(session.pnl)
      ? money(session.pnl, true)
      : "—";
  return `${date} · ${strategy} · ${result}`;
}

/**
 * Drop one session from the persisted record.
 * Returns the same object when nothing matches, so a no-op does not rewrite storage.
 * Does not mutate `data`.
 */
export function deleteSession(data: Persist, id: string): Persist {
  if (!data || typeof data !== "object") return data;
  if (!Array.isArray(data.sessions) || typeof id !== "string" || id.length === 0) return data;

  let removed = false;
  const sessions = data.sessions.filter((s) => {
    if (!s || typeof s !== "object") return true;
    if (s.id !== id) return true;
    removed = true;
    return false;
  });
  const clearActive = data.activeId === id;
  if (!removed && !clearActive) return data;
  return {
    sessions,
    activeId: clearActive ? null : (data.activeId ?? null),
    customStrategies: data.customStrategies,
  };
}

/** Cancel keeps the record. Delete commits `deleteSession`. */
export function applyDeleteChoice(
  data: Persist,
  id: string,
  choice: "cancel" | "delete",
): Persist {
  if (choice !== "delete") return data;
  return deleteSession(data, id);
}

export function savePersist(
  storage: { setItem(key: string, value: string): void },
  data: Persist,
): void {
  try {
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage blocked */
  }
}

/** Same shape the store reads from `craps.v1`. */
export function parsePersist(raw: string | null): Persist {
  if (!raw) return emptyPersist();
  try {
    const p = JSON.parse(raw) as Persist;
    if (!p || typeof p !== "object" || !Array.isArray(p.sessions)) return emptyPersist();
    return {
      sessions: p.sessions,
      activeId: p.activeId ?? null,
      customStrategies: Array.isArray(p.customStrategies)
        ? p.customStrategies.map(migrateCustom)
        : [],
    };
  } catch {
    return emptyPersist();
  }
}

/**
 * Re-read storage, drop one session id, and write that copy back.
 * Other sessions, `activeId`, and custom strategies come from the fresh record,
 * so a stale tab cannot put a session another tab already deleted back on disk
 * or overwrite a live session that tab is saving.
 */
export function deleteStoredSession(
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void },
  id: string,
): Persist {
  const fresh = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  const next = deleteSession(fresh, id);
  if (next === fresh) return fresh;
  savePersist(storage, next);
  return next;
}
