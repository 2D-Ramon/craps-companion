import assert from "node:assert/strict";
import test from "node:test";
import { emptyBets } from "./payouts";
import {
  SESSION_STORAGE_KEY,
  applyDeleteChoice,
  canDeleteSession,
  deleteSession,
  deleteStoredSession,
  parsePersist,
  savePersist,
  sessionDeleteLabel,
  writeCustom,
  type Persist,
} from "./sessionPersist";
import { computeStats, sessionForStats } from "./stats";
import type { CustomStrategy, Roll, Session, Total } from "./types";

function roll(total: Total, shooter = 1): Roll {
  return { a: null, b: null, total, at: 1, shooter };
}

function session(over: Partial<Session> & Pick<Session, "id">): Session {
  return {
    casino: "River Spirit",
    startedAt: 1_700_000_000_000,
    endedAt: 1_700_003_600_000,
    buyIn: 300,
    unit: 15,
    winGoal: null,
    lossLimit: null,
    table: { min: 15, fieldTwo: 2, fieldTwelve: 3, odds: "3-4-5x", vigUpFront: false },
    strategyId: "place-68",
    puck: { on: false },
    rolls: [],
    shooter: 1,
    pnl: 0,
    shooterPnl: 0,
    bankroll: 300,
    bets: emptyBets(),
    goalHitAt: null,
    lossHitAt: null,
    notes: "",
    ...over,
  };
}

const custom: CustomStrategy = {
  id: "custom-press",
  name: "Press the 6",
  createdAt: 1,
  instructions: [],
  comeout: [],
  point: [],
  rules: [],
};

function sample(): Persist {
  const place = session({
    id: "place",
    strategyId: "place-68",
    pnl: 40,
    rolls: [roll(6), roll(6), roll(7), roll(8)],
  });
  const dont = session({
    id: "dont",
    casino: "Downstream",
    strategyId: "dont-pass",
    pnl: -15,
    rolls: [roll(7), roll(2)],
  });
  return {
    sessions: [place, dont],
    activeId: null,
    customStrategies: [custom],
  };
}

function memoryStorage() {
  const mem = new Map<string, string>();
  return {
    mem,
    setItem(key: string, value: string) {
      mem.set(key, value);
    },
    getItem(key: string) {
      return mem.get(key) ?? null;
    },
  };
}

test("saved Field pays keep stored fieldTwo and fieldTwelve, including older high-field tables", () => {
  const standard = session({
    id: "standard-field",
    table: { min: 15, fieldTwo: 2, fieldTwelve: 3, odds: "3-4-5x", vigUpFront: false },
  });
  const high = session({
    id: "high-field",
    table: { min: 15, fieldTwo: 3, fieldTwelve: 4, odds: "3-4-5x", vigUpFront: false },
  });
  const bothDouble = session({
    id: "both-double",
    table: { min: 15, fieldTwo: 2, fieldTwelve: 2, odds: "3-4-5x", vigUpFront: false },
  });
  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [standard, high, bothDouble],
    activeId: null,
    customStrategies: [],
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.deepEqual(
    loaded.sessions.map((s) => [s.id, s.table.fieldTwo, s.table.fieldTwelve]),
    [
      ["standard-field", 2, 3],
      ["high-field", 3, 4],
      ["both-double", 2, 2],
    ],
  );
});

test("store deleteSession removes the session from persistent storage", () => {
  const data = sample();
  const next = deleteSession(data, "place");
  assert.notEqual(next, data);
  assert.deepEqual(
    data.sessions.map((s) => s.id),
    ["place", "dont"],
  );
  assert.deepEqual(
    next.sessions.map((s) => s.id),
    ["dont"],
  );
  assert.equal(next.activeId, null);
  assert.equal(next.customStrategies, data.customStrategies);

  const storage = memoryStorage();
  savePersist(storage, next);
  const saved = JSON.parse(storage.getItem(SESSION_STORAGE_KEY) ?? "{}") as Persist;
  assert.equal(
    saved.sessions.some((s) => s.id === "place"),
    false,
  );
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].id, "dont");
  assert.equal(saved.customStrategies[0].id, "custom-press");

  const missing = deleteSession(next, "nope");
  assert.equal(missing, next);
});

test("stats board follows the next saved session after a delete", () => {
  const data = sample();
  const before = sessionForStats(null, data.sessions);
  assert.equal(before?.id, "place");
  assert.equal(computeStats(before!.rolls).n, 4);

  const next = deleteSession(data, "place");
  const after = sessionForStats(null, next.sessions);
  assert.equal(after?.id, "dont");
  assert.equal(computeStats(after!.rolls).n, 2);
  assert.equal(computeStats(after!.rolls).totals[7].count, 1);
});

test("cancel leaves sessions unchanged", () => {
  const data = sample();
  const next = applyDeleteChoice(data, "place", "cancel");
  assert.equal(next, data);
  assert.equal(JSON.stringify(next), JSON.stringify(data));

  const confirmed = applyDeleteChoice(data, "dont", "delete");
  assert.deepEqual(
    confirmed.sessions.map((s) => s.id),
    ["place"],
  );
  assert.equal(sessionForStats(null, confirmed.sessions)?.id, "place");
});

test("deleting the last session clears history", () => {
  const only = session({
    id: "only",
    strategyId: "iron-cross",
    pnl: 12,
    rolls: [roll(4), roll(7)],
  });
  const data: Persist = { sessions: [only], activeId: null, customStrategies: [custom] };
  assert.equal(sessionForStats(null, data.sessions)?.id, "only");

  const next = deleteSession(data, "only");
  assert.deepEqual(next.sessions, []);
  assert.equal(next.activeId, null);
  assert.equal(next.customStrategies, data.customStrategies);
  assert.equal(sessionForStats(null, next.sessions), null);

  const storage = memoryStorage();
  savePersist(storage, next);
  const saved = JSON.parse(storage.getItem(SESSION_STORAGE_KEY) ?? "{}") as Persist;
  assert.deepEqual(saved.sessions, []);
});

test("deleting the active session clears it without dropping the others", () => {
  const live = session({ id: "live", endedAt: null, pnl: 5, rolls: [roll(11)] });
  const done = session({ id: "done", pnl: 8, rolls: [roll(6)] });
  const data: Persist = { sessions: [live, done], activeId: "live", customStrategies: [] };
  assert.equal(canDeleteSession("live", { id: "live" }), false);
  assert.equal(canDeleteSession("done", { id: "live" }), true);

  const next = deleteSession(data, "live");
  assert.equal(next.activeId, null);
  assert.deepEqual(
    next.sessions.map((s) => s.id),
    ["done"],
  );
  assert.equal(sessionForStats(null, next.sessions)?.id, "done");
  assert.equal(computeStats(sessionForStats(null, next.sessions)!.rolls).n, 1);
});

test("corrupt or old saved data does not crash delete, totals, or the label", () => {
  const junk = {
    sessions: [
      null,
      { id: "keep", pnl: 5, strategyId: "track", rolls: [roll(7)] },
      { id: "bad", rolls: "nope", pnl: "x" },
      { nope: true },
    ],
    activeId: "ghost",
    customStrategies: [],
  } as unknown as Persist;

  assert.doesNotThrow(() => deleteSession(junk, "keep"));
  const next = deleteSession(junk, "keep");
  assert.equal(next.activeId, "ghost");
  assert.equal(
    next.sessions.some((s) => s && (s as Session).id === "keep"),
    false,
  );
  assert.doesNotThrow(() => deleteSession(null as unknown as Persist, "x"));
  assert.equal(deleteSession({ sessions: "nope" } as unknown as Persist, "x").sessions, "nope");

  const label = sessionDeleteLabel(
    { startedAt: Number.NaN, pnl: Number.NaN, strategyId: "place-68" },
    [],
  );
  assert.match(label, /Unknown date/);
  assert.match(label, /Place 6 & 8/);
  assert.match(label, /—/);
  assert.equal(canDeleteSession("", null), false);
  assert.equal(canDeleteSession("done", null), true);
});

test("two tabs deleting different sessions do not restore each other", () => {
  const storage = memoryStorage();
  const one = session({ id: "1", pnl: 10, rolls: [roll(7)] });
  const two = session({ id: "2", pnl: 20, rolls: [roll(8)] });
  const three = session({ id: "3", pnl: 30, rolls: [roll(9)] });
  const live = session({
    id: "4",
    endedAt: null,
    pnl: 1,
    strategyId: "place-68",
    rolls: [roll(6)],
  });
  const start: Persist = {
    sessions: [one, two, three, live],
    activeId: "4",
    customStrategies: [custom],
  };
  savePersist(storage, start);

  // Tab A deletes session 1 from a fresh read.
  deleteStoredSession(storage, "1");

  // The other tab keeps logging the live session after that delete.
  const mid = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  savePersist(storage, {
    ...mid,
    sessions: mid.sessions.map((s) =>
      s.id === "4" ? { ...s, pnl: 99, rolls: [...s.rolls, roll(5)] } : s,
    ),
  });

  // Tab B still holds the original list. Writing that stale list would bring 1 back
  // and drop the live update. The stored delete re-reads instead.
  const staleDelete = deleteSession(start, "2");
  assert.equal(
    staleDelete.sessions.some((s) => s.id === "1"),
    true,
  );

  deleteStoredSession(storage, "2");
  const saved = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.deepEqual(
    saved.sessions.map((s) => s.id),
    ["3", "4"],
  );
  const kept = saved.sessions.find((s) => s.id === "4");
  assert.equal(kept?.pnl, 99);
  assert.equal(kept?.rolls.length, 2);
  assert.equal(saved.activeId, "4");
  assert.equal(saved.customStrategies[0]?.id, "custom-press");
  assert.equal(saved.sessions[0]?.pnl, mid.sessions.find((s) => s.id === "3")?.pnl);
});

test("updating a saved custom strategy keeps its id, selection, and storage", () => {
  const older: CustomStrategy = {
    id: "custom-old",
    name: "Old press",
    createdAt: 11,
    comeout: [
      {
        id: "p",
        kind: "pass",
        phase: "comeout",
        workingComeout: false,
        odds: true,
        units: 1,
        dollars: 10,
      },
    ],
    point: [],
    rules: [],
  } as CustomStrategy;
  const other: CustomStrategy = {
    id: "custom-other",
    name: "Other",
    createdAt: 12,
    instructions: ["place 6"],
    comeout: [],
    point: [],
    rules: [],
  };
  const start = writeCustom([], {
    name: older.name,
    instructions: [],
    comeout: older.comeout,
    point: [],
    rules: [],
  }, undefined, 11, "custom-old");
  const withOther = writeCustom(start.customs, {
    name: other.name,
    instructions: other.instructions,
    comeout: [],
    point: [],
    rules: [],
  }, undefined, 12, "custom-other");
  assert.equal(withOther.customs.length, 2);

  const updated = writeCustom(
    withOther.customs,
    {
      name: "Old press edited",
      instructions: ["pass line $10 with $20 odds"],
      comeout: [
        {
          id: "p",
          kind: "pass",
          phase: "comeout",
          workingComeout: false,
          odds: true,
          units: 1,
          dollars: 10,
          oddsDollars: 20,
        },
      ],
      point: [
        {
          id: "c",
          kind: "come",
          phase: "point",
          workingComeout: false,
          odds: true,
          units: 1,
          dollars: 10,
          oddsDollars: 15,
        },
      ],
      rules: [],
    },
    "custom-old",
  );
  assert.equal(updated.customs.length, 2);
  assert.equal(updated.saved.id, "custom-old");
  assert.equal(updated.saved.createdAt, 11);
  assert.equal(updated.saved.name, "Old press edited");
  assert.deepEqual(updated.saved.instructions, ["pass line $10 with $20 odds"]);
  assert.equal(updated.saved.comeout[0]?.oddsDollars, 20);
  assert.equal(updated.customs.filter((c) => c.id === "custom-old").length, 1);
  assert.equal(updated.customs.some((c) => c.id === "custom-other"), true);

  const selectedId = "custom-old";
  assert.equal(updated.saved.id, selectedId);

  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: updated.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(loaded.customStrategies.length, 2);
  const saved = loaded.customStrategies.find((c) => c.id === "custom-old");
  assert.equal(saved?.name, "Old press edited");
  assert.equal(saved?.comeout[0]?.oddsDollars, 20);
  assert.deepEqual(saved?.instructions, ["pass line $10 with $20 odds"]);

  const legacy = parsePersist(
    JSON.stringify({
      sessions: [],
      activeId: null,
      customStrategies: [
        {
          id: "custom-legacy",
          name: "Legacy",
          createdAt: 1,
          pass: true,
        },
      ],
    }),
  );
  assert.deepEqual(legacy.customStrategies[0]?.instructions, []);
  assert.equal(legacy.customStrategies[0]?.comeout[0]?.kind, "pass");
  assert.equal(legacy.customStrategies[0]?.comeout[0]?.odds, true);
  assert.equal(legacy.customStrategies[0]?.comeout[0]?.oddsDollars, undefined);
});

test("by-point odds survive edit in place and a reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Don't by point",
      instructions: ["don't pass $10 with $40 odds on 4 and 10, $30 on 5 and 9"],
      comeout: [
        {
          id: "d",
          kind: "dont",
          phase: "comeout",
          workingComeout: false,
          odds: true,
          units: 1,
          dollars: 10,
          oddsByPoint: { "4/10": 40, "5/9": 30 },
        },
      ],
      point: [],
      rules: [],
    },
    undefined,
    21,
    "custom-by-point",
  );
  const updated = writeCustom(
    saved.customs,
    {
      name: "Don't by point edited",
      instructions: ["don't pass $10 with $40 odds on 4/10, $30 on 5/9"],
      comeout: [
        {
          id: "d",
          kind: "dont",
          phase: "comeout",
          workingComeout: false,
          odds: true,
          units: 1,
          dollars: 10,
          oddsByPoint: { "4/10": 40, "5/9": 30 },
        },
      ],
      point: [],
      rules: [],
    },
    "custom-by-point",
  );
  assert.equal(updated.saved.id, "custom-by-point");
  assert.deepEqual(updated.saved.comeout[0]?.oddsByPoint, { "4/10": 40, "5/9": 30 });

  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: updated.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.deepEqual(loaded.customStrategies[0]?.comeout[0]?.oddsByPoint, { "4/10": 40, "5/9": 30 });
  assert.equal(loaded.customStrategies[0]?.comeout[0]?.oddsByPoint?.["6/8"], undefined);
});

test("onPoints, onlyOnPoints, and putUp dollars survive edit in place and a reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Point scoped",
      instructions: ["If the point is 6, place $12 on the 8."],
      comeout: [],
      point: [
        {
          id: "p8",
          kind: "place",
          phase: "point",
          number: 8,
          workingComeout: false,
          odds: false,
          units: 1,
          dollars: 12,
          onPoints: [6],
        },
      ],
      rules: [
        {
          id: "r1",
          when: { kind: "hit", numbers: [8], onlyOnPoints: [6] },
          action: { kind: "press", target: "place", number: 8 },
          note: "",
        },
        {
          id: "r2",
          when: { kind: "pointOn", onlyOnPoints: [4, 10] },
          action: { kind: "putUp", target: "place", number: 6, dollars: 12 },
          note: "",
        },
      ],
    },
    undefined,
    22,
    "custom-on-points",
  );
  const updated = writeCustom(
    saved.customs,
    {
      name: "Point scoped edited",
      instructions: ["If the point is 6, place $12 on the 8."],
      comeout: [],
      point: saved.saved.point,
      rules: saved.saved.rules,
    },
    "custom-on-points",
  );
  assert.equal(updated.saved.id, "custom-on-points");
  assert.deepEqual(updated.saved.point[0]?.onPoints, [6]);
  assert.deepEqual(updated.saved.rules[0]?.when.onlyOnPoints, [6]);
  assert.equal(updated.saved.rules[1]?.action.dollars, 12);

  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: updated.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.deepEqual(loaded.customStrategies[0]?.point[0]?.onPoints, [6]);
  assert.deepEqual(loaded.customStrategies[0]?.rules[0]?.when.onlyOnPoints, [6]);
  assert.deepEqual(loaded.customStrategies[0]?.rules[1]?.when.onlyOnPoints, [4, 10]);
  assert.equal(loaded.customStrategies[0]?.rules[1]?.action.dollars, 12);
});

test("multi-bet putUp specs survive edit in place and a reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Multi put up",
      instructions: ["When the point is on, put up Place 6 and Field."],
      comeout: [],
      point: [],
      rules: [
        {
          id: "r-up",
          when: { kind: "pointOn" },
          action: {
            kind: "putUp",
            target: "place",
            number: 6,
            dollars: 12,
            bets: [
              { target: "place", number: 6, dollars: 12 },
              { target: "field", dollars: 10 },
            ],
          },
          note: "",
        },
      ],
    },
    undefined,
    33,
    "custom-multi-putup",
  );
  assert.equal(saved.saved.rules[0]?.action.bets?.length, 2);
  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: saved.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(loaded.customStrategies[0]?.rules[0]?.action.bets?.[0]?.dollars, 12);
  assert.equal(loaded.customStrategies[0]?.rules[0]?.action.bets?.[1]?.target, "field");
});

test("multi-Do actions survive edit in place and a reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Swap the six",
      instructions: [],
      comeout: [],
      point: [],
      rules: [
        {
          id: "r-swap",
          when: { kind: "hit", numbers: [6] },
          action: { kind: "takeDown", target: "place", number: 6 },
          actions: [
            { kind: "takeDown", target: "place", number: 6 },
            { kind: "putUp", target: "place", number: 8, dollars: 12 },
          ],
          note: "",
        },
      ],
    },
    undefined,
    44,
    "custom-multi-do",
  );
  assert.equal(saved.saved.rules[0]?.action.kind, "takeDown");
  assert.equal(saved.saved.rules[0]?.actions?.length, 2);
  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: saved.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(loaded.customStrategies[0]?.rules[0]?.actions?.[1]?.kind, "putUp");
  assert.equal(loaded.customStrategies[0]?.rules[0]?.actions?.[1]?.dollars, 12);
  assert.equal(loaded.customStrategies[0]?.rules[0]?.action.kind, "takeDown");
});

test("hitsMode survives save, edit, and reload", () => {
  const saved = writeCustom(
    [],
    {
      name: "Total of any",
      instructions: [],
      comeout: [],
      point: [],
      rules: [
        {
          id: "r-hits",
          when: {
            kind: "hitsCount",
            numbers: [2, 3, 4, 5, 6, 8, 9, 10, 11, 12],
            hits: 4,
            hitsMode: "total",
          },
          action: { kind: "press", target: "place", number: 6 },
          note: "",
        },
      ],
    },
    undefined,
    61,
    "custom-hits-mode-save",
  );
  assert.equal(saved.saved.rules[0]?.when.hitsMode, "total");

  const updated = writeCustom(
    saved.customs,
    {
      name: "Each number",
      instructions: [],
      comeout: [],
      point: [],
      rules: [
        {
          ...saved.saved.rules[0]!,
          when: { ...saved.saved.rules[0]!.when, hitsMode: "each" },
        },
      ],
    },
    "custom-hits-mode-save",
  );
  assert.equal(updated.saved.rules[0]?.when.hitsMode, "each");

  const storage = memoryStorage();
  savePersist(storage, {
    sessions: [],
    activeId: null,
    customStrategies: updated.customs,
  });
  const loaded = parsePersist(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(loaded.customStrategies[0]?.rules[0]?.when.hitsMode, "each");
  assert.equal(loaded.customStrategies[0]?.rules[0]?.when.hits, 4);
});
