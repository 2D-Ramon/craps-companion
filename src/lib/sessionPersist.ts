import { money, when } from "./format";
import { strategyLabel } from "./strategies";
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
