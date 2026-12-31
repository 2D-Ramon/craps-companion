"use client";

import { useRef, useState, type ReactNode } from "react";
import { draftFromCustom, parseInstructions } from "@/lib/parseStrategy";
import {
  BUY_NUMBERS,
  HARD_NUMBERS,
  LAY_NUMBERS,
  PLACE_NUMBERS,
  POINT_BOXES,
  addBetToBlock,
  addPointBlock,
  MISSING_POINTS_SAVE_ERROR,
  blockMissingPoints,
  flattenPointGroups,
  groupPointBets,
  hasPopulatedBlockWithoutPoints,
  pointRuleHeader,
  removeGroupedBet,
  removePointBlock,
  replaceAnyPoint,
  toggleBlockPoint,
  updateGroupedBet,
  type PointGroups,
  type PointQuickKind,
  type PointRuleBlock,
} from "@/lib/pointGroups";
import {
  EMPTY_NUMBERS_WARNING,
  EMPTY_PAIR_AMOUNTS_WARNING,
  EMPTY_PRESS_AMOUNT_WARNING,
  EMPTY_PRESS_NUMBER_WARNING,
  EMPTY_PUT_UP_WARNING,
  PUT_UP_QUICK,
  actionBoxes,
  addPutUpBet,
  isNumberedTarget,
  lineSideOf,
  numberedTargetMissingNumbers,
  numbersForTarget,
  oddsAdjustOf,
  addOddsZeroInvalid,
  ADD_ODDS_ZERO_WARNING,
  pairAmountsMissing,
  pressAmountBoxes,
  pressAmountForBox,
  pressAmountMissing,
  prunePressAmounts,
  usesPerNumberPress,
  pointBetKindOf,
  putUpBetLabel,
  putUpBetsFromAction,
  putUpMissingBets,
  putUpTargetOf,
  removePutUpBet,
  ruleActions,
  rulesSaveError,
  setActionTarget,
  switchActionKind,
  toggleActionNumber,
  updatePutUpBet,
  withRuleActions,
} from "@/lib/ruleActions";
import {
  ACTION_OPTIONS,
  LEGACY_ACTION_OPTIONS,
  LEGACY_WHEN_OPTIONS,
  WHEN_OPTIONS,
  hitsCountOnlyHelper,
  hitsCountOnlyOf,
  hitsModeHelper,
  kindLabel,
  phaseLabel,
  rid,
  lastStrategyStep,
  assignRuleSteps,
  migrateCustom,
  ruleLine,
  rulesInStep,
  startBet,
} from "@/lib/strategyEngine";
import { customIsValid } from "@/lib/strategies";
import { useStore } from "@/lib/store";
import type {
  ActionKind,
  BetKind,
  BetPhase,
  Box,
  CustomStrategy,
  HardWay,
  OddsByPoint,
  OddsPair,
  StartBet,
  StrategyAction,
  StrategyId,
  StrategyRule,
  WhenKind,
} from "@/lib/types";

const ODDS_PAIRS: { key: OddsPair; label: string }[] = [
  { key: "4/10", label: "4/10" },
  { key: "5/9", label: "5/9" },
  { key: "6/8", label: "6/8" },
];

function OddsDollarsInput({
  value,
  onCommit,
}: {
  value?: number;
  onCommit: (n: number | undefined) => void;
}) {
  const [raw, setRaw] = useState(value && value > 0 ? String(value) : "");
  const [focused, setFocused] = useState(false);
  const shown = focused ? raw : value && value > 0 ? String(value) : "";
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      placeholder="Max"
      aria-label="Odds dollars, blank for max"
      value={shown}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={() => {
        setFocused(true);
        setRaw(value && value > 0 ? String(value) : "");
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/[^0-9]/g, "");
        setRaw(v);
        if (v === "") onCommit(undefined);
        else {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 1) onCommit(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (raw === "") onCommit(undefined);
        else {
          const n = Number(raw);
          onCommit(Number.isFinite(n) && n >= 1 ? n : undefined);
        }
      }}
      className="w-16 h-11 rounded-lg bg-black/40 border border-gold/20 px-2 text-base"
    />
  );
}

function pairOddsShown(value: number | undefined, allowZero: boolean): string {
  if (value == null) return "";
  if (value > 0) return String(value);
  if (allowZero && value === 0) return "0";
  return "";
}

function PairOddsInput({
  label,
  value,
  onCommit,
  ariaLabel,
  placeholder = "None",
  allowZero = false,
}: {
  label: string;
  value?: number;
  onCommit: (n: number | undefined) => void;
  ariaLabel?: string;
  placeholder?: string;
  allowZero?: boolean;
}) {
  const [raw, setRaw] = useState(pairOddsShown(value, allowZero));
  const [focused, setFocused] = useState(false);
  const shown = focused ? raw : pairOddsShown(value, allowZero);
  function commitRaw(v: string) {
    if (v === "") {
      onCommit(undefined);
      return;
    }
    if (v === "0") {
      onCommit(allowZero ? 0 : undefined);
      return;
    }
    const n = Number(v);
    onCommit(Number.isFinite(n) && n >= 1 ? n : undefined);
  }
  return (
    <label className="min-w-0 flex flex-col gap-1 text-xs">
      <span className="text-muted">{label}</span>
      <span className="flex items-center gap-1">
        $
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder={placeholder}
          aria-label={ariaLabel ?? `${label} odds dollars, blank or 0 for no odds`}
          value={shown}
          onPointerDown={(e) => e.stopPropagation()}
          onFocus={() => {
            setFocused(true);
            setRaw(pairOddsShown(value, allowZero));
          }}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9]/g, "");
            setRaw(v);
            commitRaw(v);
          }}
          onBlur={() => {
            setFocused(false);
            commitRaw(raw);
          }}
          className="w-full min-w-0 h-11 rounded-lg bg-black/40 border border-gold/20 px-2 text-base"
        />
      </span>
    </label>
  );
}

function OddsModeSwitch({
  byPoint,
  onFlat,
  onByPoint,
}: {
  byPoint: boolean;
  onFlat: () => void;
  onByPoint: () => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-1 w-full" role="group" aria-label="Odds amount mode">
      <button
        type="button"
        onClick={onFlat}
        className={`h-11 rounded-lg border text-sm font-semibold ${
          byPoint ? "border-gold/30 bg-black/30" : "border-gold bg-gold text-felt-deep"
        }`}
      >
        $
      </button>
      <button
        type="button"
        onClick={onByPoint}
        className={`h-11 rounded-lg border text-sm font-semibold ${
          byPoint ? "border-gold bg-gold text-felt-deep" : "border-gold/30 bg-black/30"
        }`}
      >
        By point
      </button>
    </div>
  );
}

function setPairAmount(
  current: OddsByPoint | undefined,
  pair: OddsPair,
  amount: number | undefined,
  keepZero = false,
): OddsByPoint {
  const next: OddsByPoint = { ...(current ?? {}) };
  if (amount != null && (amount > 0 || (keepZero && amount === 0))) next[pair] = amount;
  else delete next[pair];
  return next;
}

function DollarsInput({
  value,
  min = 1,
  onCommit,
  className = "w-24 h-11 rounded-lg bg-black/40 border border-gold/20 px-2 text-base",
}: {
  value: number;
  min?: number;
  onCommit: (n: number) => void;
  className?: string;
}) {
  const [raw, setRaw] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const shown = focused ? raw : String(value);
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      value={shown}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={() => {
        setFocused(true);
        setRaw(String(value));
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/[^0-9]/g, "");
        setRaw(v);
        if (v !== "") {
          const n = Number(v);
          if (Number.isFinite(n) && n >= min) onCommit(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const n = Number(raw);
        onCommit(Number.isFinite(n) && n >= min ? n : min);
      }}
      className={className}
    />
  );
}

const PLACE: Box[] = [4, 5, 6, 8, 9, 10];

function sortedPoints(points: Box[]): Box[] {
  return PLACE.filter((n) => points.includes(n));
}

function togglePoint(current: Box[] | undefined, n: Box): Box[] | undefined {
  const cur = current?.length ? current : [];
  const next = cur.includes(n) ? cur.filter((x) => x !== n) : sortedPoints([...cur, n]);
  return next.length ? next : undefined;
}

function PointFilterChips({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: Box[];
  onChange: (next: Box[] | undefined) => void;
}) {
  const selected = value?.length ? value : [];
  const any = selected.length === 0;
  return (
    <div className="w-full basis-full min-w-0">
      <p className="text-xs mb-1">{label}</p>
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          aria-pressed={any}
          onClick={() => onChange(undefined)}
          className={`h-11 min-w-11 px-2 rounded-md text-xs border ${
            any ? "border-gold bg-gold text-felt-deep font-semibold" : "border-gold/30 bg-black/30"
          }`}
        >
          Any
        </button>
        {PLACE.map((n) => {
          const on = selected.includes(n);
          return (
            <button
              key={n}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(togglePoint(value, n))}
              className={`h-11 min-w-11 px-2 rounded-md text-xs border ${
                on ? "border-gold bg-gold text-felt-deep font-semibold" : "border-gold/30 bg-black/30"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function OptionalDollarsInput({
  value,
  onCommit,
  ariaLabel,
  placeholder,
}: {
  value?: number;
  onCommit: (n: number | undefined) => void;
  ariaLabel: string;
  placeholder: string;
}) {
  const [raw, setRaw] = useState(value && value > 0 ? String(value) : "");
  const [focused, setFocused] = useState(false);
  const shown = focused ? raw : value && value > 0 ? String(value) : "";
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      placeholder={placeholder}
      aria-label={ariaLabel}
      value={shown}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={() => {
        setFocused(true);
        setRaw(value && value > 0 ? String(value) : "");
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/[^0-9]/g, "");
        setRaw(v);
        if (v === "") onCommit(undefined);
        else {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 1) onCommit(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (raw === "") onCommit(undefined);
        else {
          const n = Number(raw);
          onCommit(Number.isFinite(n) && n >= 1 ? n : undefined);
        }
      }}
      className="w-16 h-11 rounded-lg bg-black/40 border border-gold/20 px-2 text-base"
    />
  );
}
const BUY: Box[] = [4, 5, 9, 10];
const HARD: HardWay[] = [4, 6, 8, 10];
const ROLLS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const KINDS: BetKind[] = ["pass", "dont", "field", "come", "dc"];

function blankRule(step: number): StrategyRule {
  return {
    id: rid(),
    step,
    when: step <= 2 ? { kind: step === 1 ? "comeout" : "pointSet" } : { kind: "hit", numbers: [6, 8] },
    action: { kind: "press", target: "place", number: 6, pressAmountsByNumber: {} },
    note: "",
  };
}

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (ev: {
    resultIndex: number;
    results: { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } };
  }) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
};

export function StrategyBuilder({
  tableMin,
  onCancel,
  onSaved,
  editing = null,
}: {
  tableMin: number;
  onCancel: () => void;
  onSaved: (id: StrategyId) => void;
  editing?: CustomStrategy | null;
}) {
  const { saveCustom } = useStore();
  const seed = editing ? draftFromCustom(migrateCustom(editing)) : null;
  const [step, setStep] = useState<"collect" | "preview">(seed ? "preview" : "collect");
  const [name, setName] = useState(seed?.name ?? "");
  const [clips, setClips] = useState<string[]>(seed?.instructions ?? []);
  const [clip, setClip] = useState("");
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState(false);
  const [building, setBuilding] = useState(false);
  const [err, setErr] = useState("");
  const [comeout, setComeout] = useState<StartBet[]>(seed?.comeout ?? []);
  const [pointGroups, setPointGroups] = useState<PointGroups>(() => groupPointBets(seed?.point ?? []));
  const point = flattenPointGroups(pointGroups);
  const [rules, setRules] = useState<StrategyRule[]>(seed?.rules ?? []);
  const [unparsed, setUnparsed] = useState<string[]>([]);
  const wantListen = useRef(false);
  const recRef = useRef<SpeechRec | null>(null);
  const committedRef = useRef("");
  const interimRef = useRef("");
  const seenFinals = useRef(0);

  function joinSpeech(prev: string, next: string): string {
    const n = next.trim();
    const p = prev.trim();
    if (!n) return p;
    if (!p) return n;
    if (p.endsWith(n)) return p;
    if (n.startsWith(p)) return n;
    const last = p.split(" ").slice(-8).join(" ");
    if (n.startsWith(last) && last.length > 0) {
      return `${p.slice(0, p.length - last.length)}${n}`.replace(/\s+/g, " ").trim();
    }
    return `${p} ${n}`.replace(/\s+/g, " ").trim();
  }

  function stopListen() {
    wantListen.current = false;
    try {
      recRef.current?.stop();
    } catch {
      /* already stopped */
    }
    recRef.current = null;
    const leftover = interimRef.current.trim();
    if (leftover) {
      committedRef.current = joinSpeech(committedRef.current, leftover);
      setClip(committedRef.current);
    }
    interimRef.current = "";
    setInterim("");
    setListening(false);
  }

  function startListen() {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRec;
      webkitSpeechRecognition?: new () => SpeechRec;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setErr("This browser can't listen. Type the instruction instead.");
      return;
    }
    if (listening) return;
    committedRef.current = clip;
    seenFinals.current = 0;
    wantListen.current = true;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = true;
    rec.continuous = true;
    rec.onresult = (ev) => {
      const results = ev.results;
      if (results.length < seenFinals.current) seenFinals.current = 0;
      let mid = "";
      for (let i = seenFinals.current; i < results.length; i++) {
        const row = results[i];
        const said = row[0]?.transcript ?? "";
        if (row.isFinal) {
          committedRef.current = joinSpeech(committedRef.current, said);
          seenFinals.current = i + 1;
          setClip(committedRef.current);
        } else {
          mid += said;
        }
      }
      interimRef.current = mid;
      setInterim(mid);
    };
    rec.onerror = () => {
      /* keep listening until Stop; onend will restart */
    };
    rec.onend = () => {
      if (!wantListen.current) {
        recRef.current = null;
        setListening(false);
        return;
      }
      seenFinals.current = 0;
      try {
        rec.start();
      } catch {
        setListening(false);
      }
    };
    recRef.current = rec;
    setListening(true);
    setErr("");
    rec.start();
  }

  function addInstruction() {
    const text = `${clip} ${interim}`.replace(/\s+/g, " ").trim();
    if (!text) {
      setErr("Speak or type this instruction first.");
      return;
    }
    stopListen();
    setClips((c) => [...c, text]);
    committedRef.current = "";
    setClip("");
    setInterim("");
    setErr("");
  }

  async function startStrategy() {
    const pending = `${clip} ${interim}`.replace(/\s+/g, " ").trim();
    const all = pending ? [...clips, pending] : clips;
    if (!all.length) {
      setErr("Add at least one instruction, or pick bets below after starting.");
      return;
    }
    stopListen();
    if (pending) {
      setClips(all);
      setClip("");
    }
    setBuilding(true);
    setErr("");
    try {
      const res = await fetch("/api/strategy-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instructions: all, text: all.join(". ") }),
      });
      const data = (await res.json()) as {
        name?: string;
        comeout?: StartBet[];
        point?: StartBet[];
        rules?: StrategyRule[];
        pass?: boolean;
        dont?: boolean;
        field?: boolean;
        place?: Box[];
        unparsed?: string[];
        error?: string;
      };
      const local = parseInstructions(all);
      setName((n) => n || data.name || local.name || "Custom");
      setComeout(data.comeout?.length ? data.comeout : local.comeout);
      setPointGroups(groupPointBets(data.point?.length ? data.point : local.point));
      setRules(assignRuleSteps(data.rules?.length ? data.rules : local.rules));
      setUnparsed(data.unparsed?.length ? data.unparsed : local.unparsed ?? []);
      if (!data.comeout?.length && !local.comeout.length && local.pass) {
        setComeout([startBet("pass", "comeout", { odds: true })]);
      }
      setStep("preview");
    } catch {
      const local = parseInstructions(all);
      setName((n) => n || local.name || "Custom");
      setComeout(local.comeout);
      setPointGroups(groupPointBets(local.point));
      setRules(assignRuleSteps(local.rules));
      setUnparsed(local.unparsed ?? []);
      setStep("preview");
    } finally {
      setBuilding(false);
    }
  }

  function confirm() {
    if (hasPopulatedBlockWithoutPoints(pointGroups)) {
      setErr(MISSING_POINTS_SAVE_ERROR);
      return;
    }
    const ruleProblem = rulesSaveError(rules);
    if (ruleProblem) {
      setErr(ruleProblem);
      return;
    }
    const draft: Omit<CustomStrategy, "id" | "createdAt"> = {
      name,
      instructions: clips,
      comeout,
      point,
      rules,
      pass: comeout.some((b) => b.kind === "pass"),
      dont: comeout.some((b) => b.kind === "dont"),
      field: [...comeout, ...point].some((b) => b.kind === "field"),
      place: [...comeout, ...point]
        .filter((b) => b.kind === "place" && b.number)
        .map((b) => b.number as Box),
    };
    const problem = customIsValid(draft);
    if (problem) {
      setErr(problem);
      return;
    }
    const id = saveCustom(draft, editing?.id);
    onSaved(id);
  }

  if (step === "preview") {
    return (
      <Preview
        name={name}
        setName={setName}
        tableMin={tableMin}
        comeout={comeout}
        setComeout={setComeout}
        pointGroups={pointGroups}
        setPointGroups={setPointGroups}
        rules={rules}
        setRules={setRules}
        unparsed={unparsed}
        clips={clips}
        err={err}
        onBack={() => setStep("collect")}
        onConfirm={confirm}
        onCancel={onCancel}
        editing={Boolean(editing)}
      />
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-gold/40 bg-black/35 p-3 space-y-3">
      <p className="font-semibold text-gold">{editing ? "Edit strategy" : "Create a strategy"}</p>
      <p className="text-xs text-muted">
        Say it the way you&apos;d tell the dealer. Listening stays on until you press Stop. Example: On
        come out, pass line. When the point is on, place 6 and 8. If 6 hits twice, press.
      </p>
      <label className="block text-sm">
        Name (optional until preview)
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Inside press"
          className="mt-1 w-full h-11 rounded-lg bg-black/30 border border-gold/25 px-3 text-base"
        />
      </label>

      {clips.length > 0 && (
        <ol className="space-y-1.5">
          {clips.map((c, i) => (
            <li
              key={`${i}-${c.slice(0, 12)}`}
              className="flex gap-2 items-start rounded-lg bg-black/30 border border-gold/15 px-2 py-2 text-sm"
            >
              <span className="text-gold text-xs mt-0.5">{i + 1}.</span>
              <span className="flex-1">{c}</span>
              <button
                type="button"
                className="text-xs text-danger"
                onClick={() => setClips((xs) => xs.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}

      <label className="block text-sm">
        {clips.length ? "Next instruction" : "Instruction"}
        <textarea
          value={listening && interim ? `${clip} ${interim}`.trim() : clip}
          readOnly={listening}
          onChange={(e) => {
            if (listening) return;
            committedRef.current = e.target.value;
            setClip(e.target.value);
            setInterim("");
          }}
          rows={3}
          placeholder='On come out, pass line $10. When the point is on, place $12 on the 6 and $12 on the 8. If 6 hits twice, press.'
          className="mt-1 w-full rounded-lg bg-black/30 border border-gold/25 px-3 py-2 text-base"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => (listening ? stopListen() : startListen())}
          className={`h-12 rounded-lg border text-sm font-semibold ${
            listening ? "border-gold bg-gold text-felt-deep" : "border-gold/40 text-gold"
          }`}
        >
          {listening ? "Stop" : "Speak"}
        </button>
        <button
          type="button"
          onClick={addInstruction}
          className="h-12 rounded-lg border border-gold/40 text-gold text-sm font-semibold"
        >
          Add another instruction
        </button>
      </div>
      {listening && <p className="text-xs text-gold">Listening… press Stop when that part is done.</p>}
      {err && <p className="text-sm text-danger">{err}</p>}
      <button
        type="button"
        onClick={() => void startStrategy()}
        disabled={building}
        className="w-full h-12 rounded-xl bg-gold text-felt-deep font-semibold disabled:opacity-60"
      >
        {building ? "Building…" : "Start strategy"}
      </button>
      <button type="button" onClick={onCancel} className="w-full h-11 rounded-lg bg-black/30 text-sm">
        Cancel
      </button>
    </div>
  );
}

function Preview({
  name,
  setName,
  tableMin,
  comeout,
  setComeout,
  pointGroups,
  setPointGroups,
  rules,
  setRules,
  unparsed,
  clips,
  err,
  onBack,
  onConfirm,
  onCancel,
  editing = false,
}: {
  name: string;
  setName: (v: string) => void;
  tableMin: number;
  comeout: StartBet[];
  setComeout: (v: StartBet[]) => void;
  pointGroups: PointGroups;
  setPointGroups: (v: PointGroups) => void;
  rules: StrategyRule[];
  setRules: (v: StrategyRule[]) => void;
  unparsed: string[];
  clips: string[];
  err: string;
  onBack: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  editing?: boolean;
}) {
  return (
    <div className="sb-preview mt-3 rounded-xl border border-gold/40 bg-black/35 p-3 space-y-4">
      <p className="font-semibold text-gold">{editing ? "Edit strategy" : "Preview — confirm or edit"}</p>
      <p className="text-xs text-muted">
        Step 1 is the come-out roll. Step 2 is what to do when the point is set. Later steps follow
        hits, losses, presses, and regresses in order. A seven-out starts over at Step 1.
      </p>
      {unparsed.length > 0 && (
        <div className="rounded-lg border border-gold px-3 py-2 text-sm" role="note">
          <p className="font-semibold text-gold">We couldn&apos;t turn this into a bet or a rule</p>
          <ul className="mt-1 space-y-1">
            {unparsed.map((bit) => (
              <li key={bit}>&ldquo;{bit}&rdquo;</li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-muted">
            Left out on purpose, so it isn&apos;t guessed. Add it with the controls below, or ignore it.
          </p>
        </div>
      )}
      {clips.length > 0 && (
        <div className="text-xs text-muted space-y-1">
          {clips.map((c, i) => (
            <p key={i}>
              <span className="text-gold">{i + 1}.</span> {c}
            </p>
          ))}
        </div>
      )}
      <label className="block text-sm">
        Name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full h-11 rounded-lg bg-black/30 border border-gold/25 px-3 text-base"
        />
      </label>

      <StepCard
        step={1}
        title="Step 1 — Come-out roll"
        hint="Pass Line, Don't Pass, odds, Field, Come, Hard Ways, and any other come-out bets. Add more than one bet or instruction."
      >
        <BetSection
          title=""
          hint="These work on the come-out. Other bets wait until the point is on."
          list={comeout}
          setList={setComeout}
          defaultPhase="comeout"
          tableMin={tableMin}
        />
        <StepRules
          step={1}
          rules={rules}
          setRules={setRules}
          tableMin={tableMin}
        />
      </StepCard>

      <StepCard
        step={2}
        title="Step 2 — When the point is set"
        hint="Place, Buy, Lay, Field, Come, Don't Come, Hard Ways, odds on the point, and If point is… blocks."
      >
        <p className="sb-prompt">What would you like to do?</p>
        <PointOnSection groups={pointGroups} setGroups={setPointGroups} tableMin={tableMin} />
        <StepRules
          step={2}
          rules={rules}
          setRules={setRules}
          tableMin={tableMin}
        />
      </StepCard>

      {Array.from({ length: Math.max(1, lastStrategyStep(rules) - 2) }, (_, i) => i + 3).map((step) => (
        <StepCard
          key={step}
          step={step}
          title={`Step ${step}`}
          hint="If these hit or if these lose, then regress, press, take down, put up, odds on the point, or bet the point. This step waits until the previous step is complete."
        >
          <StepRules
            step={step}
            rules={rules}
            setRules={setRules}
            tableMin={tableMin}
          />
        </StepCard>
      ))}

      <button
        type="button"
        className="sb-add-step"
        onClick={() => setRules([...rules, blankRule(lastStrategyStep(rules) + 1)])}
      >
        + Add Step {lastStrategyStep(rules) + 1}
      </button>

      {err && (
        <p className="sb-warn" role="alert">
          {err}
        </p>
      )}
      <button
        type="button"
        onClick={onConfirm}
        className="w-full h-12 rounded-xl bg-gold text-felt-deep font-semibold"
      >
        {editing ? "Save changes" : "Confirm & use"}
      </button>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onBack} className="h-11 rounded-lg bg-black/30 text-sm">
          Back to instructions
        </button>
        <button type="button" onClick={onCancel} className="h-11 rounded-lg bg-black/30 text-sm">
          Cancel
        </button>
      </div>
    </div>
  );
}

function StepCard({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section className="sb-step-card pit-card p-3" aria-label={title} data-step={step}>
      <h2 className="sb-step-title">{title}</h2>
      <p className="sb-hint">{hint}</p>
      {children}
    </section>
  );
}

function StepRules({
  step,
  rules,
  setRules,
  tableMin,
}: {
  step: number;
  rules: StrategyRule[];
  setRules: (v: StrategyRule[]) => void;
  tableMin: number;
}) {
  const mine = rulesInStep(rules, step);
  return (
    <div className="sb-step-rules">
      <div className="flex justify-end mt-2 mb-2">
        <button
          type="button"
          className="sb-add-rule"
          onClick={() => setRules([...rules, blankRule(step)])}
        >
          + Add another rule in Step {step}
        </button>
      </div>
      <div className="space-y-2">
        {mine.length === 0 && (
          <p className="text-xs text-muted">No rules in this step yet.</p>
        )}
        {mine.map((r) => (
          <RuleRow
            key={r.id}
            rule={r}
            tableMin={tableMin}
            onChange={(n) => setRules(rules.map((x) => (x.id === r.id ? { ...n, step } : x)))}
            onRemove={() => setRules(rules.filter((x) => x.id !== r.id))}
          />
        ))}
      </div>
    </div>
  );
}

function BetSection({
  title,
  hint,
  list,
  setList,
  defaultPhase,
  tableMin,
  hidePointFilter = false,
}: {
  title: string;
  hint: string;
  list: StartBet[];
  setList: (v: StartBet[]) => void;
  defaultPhase: BetPhase;
  tableMin: number;
  hidePointFilter?: boolean;
}) {
  function add(kind: BetKind, number?: Box) {
    setList([
      ...list,
      startBet(kind, defaultPhase, {
        number,
        dollars: tableMin,
        workingComeout:
          defaultPhase === "comeout" &&
          (kind === "place" || kind === "buy" || kind === "lay" || kind === "hard"),
      }),
    ]);
  }
  return (
    <div>
      {title ? <p className="text-sm font-semibold">{title}</p> : null}
      <p className="text-xs text-muted mb-2">{hint}</p>
      <div className="space-y-2 mb-2">
        <ChipRow label="Line">
          {KINDS.map((k) => (
            <Chip key={k} onClick={() => add(k)}>
              {kindLabel(k)}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Place">
          {PLACE.map((n) => (
            <Chip key={`p${n}`} onClick={() => add("place", n)}>
              {n}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Buy">
          {BUY.map((n) => (
            <Chip key={`b${n}`} onClick={() => add("buy", n)}>
              {n}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Lay">
          {PLACE.map((n) => (
            <Chip key={`l${n}`} onClick={() => add("lay", n)}>
              {n}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="Hard">
          {HARD.map((n) => (
            <Chip key={`h${n}`} onClick={() => add("hard", n)}>
              {n}
            </Chip>
          ))}
        </ChipRow>
      </div>
      <div className="space-y-2">
        {list.length === 0 && <p className="text-xs text-muted">None yet.</p>}
        {list.map((b) => (
          <div key={b.id} className="rounded-lg border border-gold/15 bg-black/25 px-2 py-2 text-sm space-y-1">
            <div className="flex justify-between gap-2">
              <span className="font-semibold">
                {kindLabel(b.kind, b.number)} · {phaseLabel(b.phase)}
              </span>
              <button
                type="button"
                className="sb-remove-bet"
                onClick={() => setList(list.filter((x) => x.id !== b.id))}
              >
                Remove
              </button>
            </div>
            <div className="flex flex-wrap gap-2 text-sm items-center">
              <label className="flex items-center gap-1 relative z-10">
                $
                <DollarsInput
                  value={b.dollars ?? tableMin}
                  min={1}
                  onCommit={(n) =>
                    setList(list.map((x) => (x.id === b.id ? { ...x, dollars: n } : x)))
                  }
                />
              </label>
              {(b.kind === "pass" || b.kind === "dont" || b.kind === "come" || b.kind === "dc") && (
                <label className="flex items-center gap-1 min-h-11">
                  <input
                    type="checkbox"
                    checked={b.odds}
                    onChange={(e) =>
                      setList(
                        list.map((x) =>
                          x.id === b.id
                            ? {
                                ...x,
                                odds: e.target.checked,
                                oddsDollars: e.target.checked ? x.oddsDollars : undefined,
                                oddsByPoint: e.target.checked ? x.oddsByPoint : undefined,
                              }
                            : x,
                        ),
                      )
                    }
                  />
                  Odds
                </label>
              )}
              {(b.kind === "pass" || b.kind === "dont" || b.kind === "come" || b.kind === "dc") && b.odds && (
                <div className="w-full basis-full space-y-2">
                  <OddsModeSwitch
                    byPoint={b.oddsByPoint != null}
                    onFlat={() =>
                      setList(
                        list.map((x) =>
                          x.id === b.id ? { ...x, odds: true, oddsByPoint: undefined } : x,
                        ),
                      )
                    }
                    onByPoint={() =>
                      setList(
                        list.map((x) =>
                          x.id === b.id
                            ? { ...x, odds: true, oddsDollars: undefined, oddsByPoint: x.oddsByPoint ?? {} }
                            : x,
                        ),
                      )
                    }
                  />
                  {b.oddsByPoint != null ? (
                    <div className="space-y-1">
                      <div className="grid grid-cols-3 gap-1 w-full">
                        {ODDS_PAIRS.map((pair) => (
                          <PairOddsInput
                            key={`${b.id}-${pair.key}`}
                            label={pair.label}
                            value={b.oddsByPoint?.[pair.key]}
                            onCommit={(n) =>
                              setList(
                                list.map((x) =>
                                  x.id === b.id
                                    ? {
                                        ...x,
                                        odds: true,
                                        oddsDollars: undefined,
                                        oddsByPoint: setPairAmount(x.oddsByPoint, pair.key, n),
                                      }
                                    : x,
                                ),
                              )
                            }
                          />
                        ))}
                      </div>
                      <p className="text-xs text-muted">Blank or 0 means no odds on those points.</p>
                    </div>
                  ) : (
                    <label className="flex items-center gap-1 relative z-10">
                      $
                      <OddsDollarsInput
                        value={b.oddsDollars}
                        onCommit={(n) =>
                          setList(
                            list.map((x) =>
                              x.id === b.id
                                ? { ...x, odds: true, oddsDollars: n, oddsByPoint: undefined }
                                : x,
                            ),
                          )
                        }
                      />
                    </label>
                  )}
                </div>
              )}
              {(b.kind === "place" || b.kind === "buy" || b.kind === "lay" || b.kind === "hard") && (
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={b.workingComeout}
                    onChange={(e) =>
                      setList(
                        list.map((x) =>
                          x.id === b.id ? { ...x, workingComeout: e.target.checked } : x,
                        ),
                      )
                    }
                  />
                  Working on come out
                </label>
              )}
              {defaultPhase === "point" && !hidePointFilter && (
                <PointFilterChips
                  label="Point:"
                  value={b.onPoints}
                  onChange={(onPoints) =>
                    setList(list.map((x) => (x.id === b.id ? { ...x, onPoints } : x)))
                  }
                />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const POINT_QUICK: { id: PointQuickKind; label: string }[] = [
  { id: "place", label: "Place" },
  { id: "buy", label: "Buy" },
  { id: "lay", label: "Lay" },
  { id: "field", label: "Field" },
  { id: "come", label: "Come" },
  { id: "dc", label: "Don't Come" },
  { id: "hard", label: "Hard ways" },
];

function PointOnSection({
  groups,
  setGroups,
  tableMin,
}: {
  groups: PointGroups;
  setGroups: (v: PointGroups) => void;
  tableMin: number;
}) {
  function commit(next: PointGroups) {
    setGroups(next);
  }

  return (
    <div className="sb-point">
      <p className="text-xs text-muted">
        Any-point bets go up whenever a point is on. Use If point is... when a bet should wait for
        specific points.
      </p>
      <section className="sb-any">
        <p className="sb-kicker">Any point</p>
        <BetSection
          title=""
          hint="These go up on every point. Place, buy, lay, field, come, don't come, odds, and hard ways."
          list={groups.anyPoint}
          setList={(anyPoint) => commit(replaceAnyPoint(groups, anyPoint))}
          defaultPhase="point"
          tableMin={tableMin}
          hidePointFilter
        />
      </section>
      <button
        type="button"
        className="sb-if-btn"
        onClick={() => commit(addPointBlock(groups))}
      >
        + If point is...
      </button>
      <div className="sb-blocks">
        {groups.blocks.map((block) => (
          <PointRuleCard
            key={block.id}
            block={block}
            tableMin={tableMin}
            onTogglePoint={(n) => commit(toggleBlockPoint(groups, block.id, n))}
            onAdd={(kind, number) =>
              commit(
                addBetToBlock(groups, block.id, kind, tableMin, {
                  number,
                  dollars: tableMin,
                  odds: kind === "come" || kind === "dc",
                }),
              )
            }
            onPatch={(betId, patch) => commit(updateGroupedBet(groups, betId, patch))}
            onRemoveBet={(betId) => commit(removeGroupedBet(groups, betId))}
            onRemoveBlock={() => commit(removePointBlock(groups, block.id))}
          />
        ))}
      </div>
    </div>
  );
}

function PointRuleCard({
  block,
  tableMin,
  onTogglePoint,
  onAdd,
  onPatch,
  onRemoveBet,
  onRemoveBlock,
}: {
  block: PointRuleBlock;
  tableMin: number;
  onTogglePoint: (n: Box) => void;
  onAdd: (kind: PointQuickKind, number?: Box) => void;
  onPatch: (betId: string, patch: Partial<StartBet>) => void;
  onRemoveBet: (betId: string) => void;
  onRemoveBlock: () => void;
}) {
  const [quick, setQuick] = useState<PointQuickKind | null>(null);
  const header = pointRuleHeader(block.points);
  const numbers =
    quick === "place"
      ? PLACE_NUMBERS
      : quick === "buy"
        ? BUY_NUMBERS
        : quick === "lay"
          ? LAY_NUMBERS
          : quick === "hard"
            ? HARD_NUMBERS
            : [];

  function pickKind(kind: PointQuickKind) {
    if (kind === "field" || kind === "come" || kind === "dc") {
      onAdd(kind);
      setQuick(null);
      return;
    }
    setQuick((cur) => (cur === kind ? null : kind));
  }

  return (
    <article className="sb-block" aria-label={header}>
      <div className="sb-block-head">
        <h3 className="sb-block-title">{header}</h3>
        <button type="button" className="sb-remove-block" onClick={onRemoveBlock}>
          Remove block
        </button>
      </div>
      <div>
        <p className="sb-step">1. Pick the point(s)</p>
        <div className="sb-chips" role="group" aria-label="Points for this block">
          {POINT_BOXES.map((n) => {
            const on = block.points.includes(n);
            return (
              <button
                key={n}
                type="button"
                className="sb-chip"
                aria-pressed={on}
                onClick={() => onTogglePoint(n)}
              >
                {n}
              </button>
            );
          })}
        </div>
        {blockMissingPoints(block) && (
          <p className="sb-warn" role="alert">
            Pick at least one point above
          </p>
        )}
      </div>
      <div className="sb-quick">
        <p className="sb-step">2. Quick-add bets for that point</p>
        <div className="sb-types" role="group" aria-label="Bet type">
          {POINT_QUICK.map((item) => (
            <button
              key={item.id}
              type="button"
              className="sb-type"
              aria-pressed={quick === item.id}
              onClick={() => pickKind(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {quick && numbers.length > 0 && (
          <div
            className={quick === "hard" ? "sb-chips sb-chips-hard" : "sb-chips"}
            role="group"
            aria-label={`${quick} numbers`}
            style={{ marginTop: "0.4rem" }}
          >
            {numbers.map((n) => (
              <button
                key={`${quick}-${n}`}
                type="button"
                className="sb-chip"
                onClick={() => onAdd(quick, n)}
              >
                {quick === "hard" ? `Hard ${n}` : n}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-2">
        {block.bets.length === 0 && <p className="sb-empty">No bets in this block yet.</p>}
        {block.bets.map((b) => (
          <PointBetRow
            key={b.id}
            bet={b}
            tableMin={tableMin}
            onPatch={(patch) => onPatch(b.id, patch)}
            onRemove={() => onRemoveBet(b.id)}
          />
        ))}
      </div>
    </article>
  );
}

function PointBetRow({
  bet,
  tableMin,
  onPatch,
  onRemove,
}: {
  bet: StartBet;
  tableMin: number;
  onPatch: (patch: Partial<StartBet>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="sb-bet">
      <div className="sb-bet-top">
        <span className="sb-bet-name">{kindLabel(bet.kind, bet.number)}</span>
        <button
          type="button"
          className="sb-remove-bet"
          aria-label={`Remove ${kindLabel(bet.kind, bet.number)}`}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      <div className="sb-bet-edit">
        <label className="sb-dollars">
          $
          <DollarsInput
            value={bet.dollars ?? tableMin}
            min={1}
            onCommit={(n) => onPatch({ dollars: n })}
          />
        </label>
        {(bet.kind === "place" || bet.kind === "buy" || bet.kind === "lay" || bet.kind === "hard") && (
          <label className="sb-work">
            <input
              type="checkbox"
              checked={bet.workingComeout}
              onChange={(e) => onPatch({ workingComeout: e.target.checked })}
            />
            Working on come out
          </label>
        )}
        {bet.kind === "come" && (
          <label className="sb-odds-toggle">
            <input
              type="checkbox"
              checked={bet.odds}
              onChange={(e) =>
                onPatch({
                  odds: e.target.checked,
                  oddsDollars: e.target.checked ? bet.oddsDollars : undefined,
                  oddsByPoint: e.target.checked ? bet.oddsByPoint : undefined,
                })
              }
            />
            Odds
          </label>
        )}
        {bet.kind === "come" && bet.odds && (
          <label className="sb-odds sb-dollars">
            $
            <OddsDollarsInput
              value={bet.oddsDollars}
              onCommit={(n) => onPatch({ odds: true, oddsDollars: n, oddsByPoint: undefined })}
            />
          </label>
        )}
      </div>
    </div>
  );
}

function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-12 shrink-0 text-[10px] uppercase tracking-widest text-muted">{label}</span>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

function Chip({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-11 min-w-11 px-2 rounded-md text-xs border border-gold/30 bg-black/30"
    >
      {children}
    </button>
  );
}

const DO_TARGETS: { id: StrategyAction["target"]; label: string }[] = [
  { id: "this", label: "Number that hit" },
  { id: "all", label: "All bets" },
  { id: "place", label: "Place" },
  { id: "buy", label: "Buy" },
  { id: "lay", label: "Lay" },
  { id: "field", label: "Field" },
  { id: "come", label: "Come" },
  { id: "hard", label: "Hard ways" },
  { id: "pass", label: "Pass line" },
  { id: "dont", label: "Don't Pass" },
];

function PutUpDoEditor({
  action,
  tableMin,
  onChange,
}: {
  action: StrategyAction;
  tableMin: number;
  onChange: (action: StrategyAction) => void;
}) {
  const [quick, setQuick] = useState<BetKind | null>(null);
  const bets = putUpBetsFromAction(action);
  const numbers = quick ? numbersForTarget(quick) : [];

  function pickKind(kind: BetKind) {
    if (kind === "field" || kind === "come" || kind === "dc") {
      onChange(addPutUpBet(action, { target: kind }));
      setQuick(null);
      return;
    }
    setQuick((cur) => (cur === kind ? null : kind));
  }

  return (
    <div className="sb-do sb-quick">
      <p className="sb-step">Quick-add bets</p>
      <div className="sb-types" role="group" aria-label="Put up bet type">
        {PUT_UP_QUICK.map((item) => (
          <button
            key={item.id}
            type="button"
            className="sb-type"
            aria-pressed={quick === item.id}
            onClick={() => pickKind(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {quick && numbers.length > 0 && (
        <div
          className={quick === "hard" ? "sb-chips sb-chips-hard" : "sb-chips"}
          role="group"
          aria-label={`${quick} numbers`}
          style={{ marginTop: "0.4rem" }}
        >
          {numbers.map((n) => (
            <button
              key={`${quick}-${n}`}
              type="button"
              className="sb-chip"
              onClick={() => {
                onChange(addPutUpBet(action, { target: quick, number: n }));
              }}
            >
              {quick === "hard" ? `Hard ${n}` : n}
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2" style={{ marginTop: "0.55rem" }}>
        {bets.length === 0 && <p className="sb-empty">No bets in this Put up rule yet.</p>}
        {bets.map((bet, index) => {
          const name = putUpBetLabel(bet);
          return (
            <div key={`${putUpTargetOf(bet) ?? "bet"}-${bet.number ?? "x"}-${index}`} className="sb-bet">
              <div className="sb-bet-top">
                <span className="sb-bet-name">{name}</span>
                <button
                  type="button"
                  className="sb-remove-bet"
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange(removePutUpBet(action, index))}
                >
                  ×
                </button>
              </div>
              <div className="sb-bet-edit">
                <label className="sb-dollars">
                  $
                  <OptionalDollarsInput
                    value={bet.dollars}
                    placeholder="Min"
                    ariaLabel={`${name} put up dollars, blank for table min ${tableMin}`}
                    onCommit={(n) => onChange(updatePutUpBet(action, index, { dollars: n }))}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
      {putUpMissingBets(action) && (
        <p className="sb-warn" role="alert">
          {EMPTY_PUT_UP_WARNING}
        </p>
      )}
    </div>
  );
}

function setActionPairAmount(
  action: StrategyAction,
  pair: OddsPair,
  amount: number | undefined,
  keepZero = false,
): StrategyAction {
  return { ...action, amountsByPair: setPairAmount(action.amountsByPair, pair, amount, keepZero) };
}

function PairAmountBoxes({
  action,
  kindLabel,
  onChange,
  allowZero = false,
  hint,
}: {
  action: StrategyAction;
  kindLabel: string;
  onChange: (action: StrategyAction) => void;
  allowZero?: boolean;
  hint: string;
}) {
  return (
    <div className="space-y-1">
      <div className="sb-pair-grid">
        {ODDS_PAIRS.map((pair) => (
          <PairOddsInput
            key={`${action.kind}-${pair.key}`}
            label={pair.label}
            value={action.amountsByPair?.[pair.key]}
            placeholder="None"
            allowZero={allowZero}
            ariaLabel={
              allowZero
                ? `${pair.label} ${kindLabel} dollars, blank for no change`
                : `${pair.label} ${kindLabel} dollars, blank or 0 for nothing`
            }
            onCommit={(n) => onChange(setActionPairAmount(action, pair.key, n, allowZero))}
          />
        ))}
      </div>
      <p className="text-xs text-muted">{hint}</p>
    </div>
  );
}

function PointOddsDoEditor({
  action,
  onChange,
}: {
  action: StrategyAction;
  onChange: (action: StrategyAction) => void;
}) {
  const side = lineSideOf(action);
  const adjust = oddsAdjustOf(action);
  return (
    <div className="sb-do">
      <p className="sb-step">Which line</p>
      <div className="sb-hits-modes" role="group" aria-label="Odds line">
        <button
          type="button"
          className="sb-type"
          aria-pressed={side === "pass"}
          onClick={() => onChange({ ...action, kind: "pointOdds", target: "pass", lineSide: "pass" })}
        >
          Pass line
        </button>
        <button
          type="button"
          className="sb-type"
          aria-pressed={side === "dontPass"}
          onClick={() =>
            onChange({ ...action, kind: "pointOdds", target: "dont", lineSide: "dontPass" })
          }
        >
          Don&apos;t pass
        </button>
      </div>
      <p className="sb-step">Amount</p>
      <div className="sb-hits-modes" role="group" aria-label="Odds amount change">
        <button
          type="button"
          className="sb-type"
          aria-pressed={adjust === "set"}
          onClick={() => onChange({ ...action, kind: "pointOdds", oddsAdjust: "set" })}
        >
          Set odds to
        </button>
        <button
          type="button"
          className="sb-type"
          aria-pressed={adjust === "add"}
          onClick={() => onChange({ ...action, kind: "pointOdds", oddsAdjust: "add" })}
        >
          Add odds
        </button>
      </div>
      <p className="sb-step">Odds by point</p>
      <PairAmountBoxes
        action={action}
        kindLabel="odds"
        onChange={onChange}
        allowZero
        hint={
          adjust === "set"
            ? "Blank = no change. $0 = take odds down."
            : "Blank = no change. $0 only works with Set odds to."
        }
      />
      {addOddsZeroInvalid(action) && (
        <p className="sb-warn" role="alert">
          {ADD_ODDS_ZERO_WARNING}
        </p>
      )}
      {pairAmountsMissing(action) && !addOddsZeroInvalid(action) && (
        <p className="sb-warn" role="alert">
          {EMPTY_PAIR_AMOUNTS_WARNING}
        </p>
      )}
    </div>
  );
}

function BetPointDoEditor({
  action,
  onChange,
}: {
  action: StrategyAction;
  onChange: (action: StrategyAction) => void;
}) {
  const kind = pointBetKindOf(action);
  return (
    <div className="sb-do">
      <p className="sb-step">Bet type</p>
      <div className="sb-hits-modes" role="group" aria-label="Point bet type">
        <button
          type="button"
          className="sb-type"
          aria-pressed={kind === "place"}
          onClick={() =>
            onChange({ ...action, kind: "betPoint", target: "place", pointBetKind: "place" })
          }
        >
          Place
        </button>
        <button
          type="button"
          className="sb-type"
          aria-pressed={kind === "buy"}
          onClick={() => onChange({ ...action, kind: "betPoint", target: "buy", pointBetKind: "buy" })}
        >
          Buy
        </button>
      </div>
      <p className="sb-step">Amount by point</p>
      <PairAmountBoxes
        action={action}
        kindLabel={kind === "buy" ? "buy" : "place"}
        onChange={onChange}
        hint="Blank or 0 means nothing happens on that point pair."
      />
      {pairAmountsMissing(action) && (
        <p className="sb-warn" role="alert">
          {EMPTY_PAIR_AMOUNTS_WARNING}
        </p>
      )}
    </div>
  );
}

function PressTimesInput({
  value,
  onCommit,
}: {
  value?: number;
  onCommit: (n: number | undefined) => void;
}) {
  const [raw, setRaw] = useState(value && value > 0 ? String(value) : "");
  const [focused, setFocused] = useState(false);
  const shown = focused ? raw : value && value > 0 ? String(value) : "";
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      placeholder="Every time"
      aria-label="Press how many times, blank for every time"
      value={shown}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={() => {
        setFocused(true);
        setRaw(value && value > 0 ? String(value) : "");
      }}
      onChange={(e) => {
        const v = e.target.value.replace(/[^0-9]/g, "");
        setRaw(v);
        if (v === "") onCommit(undefined);
        else {
          const n = Number(v);
          if (Number.isFinite(n) && n >= 1) onCommit(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (raw === "") onCommit(undefined);
        else {
          const n = Number(raw);
          onCommit(Number.isFinite(n) && n >= 1 ? n : undefined);
        }
      }}
      className="w-full min-w-0 h-11 rounded-lg bg-black/40 border border-gold/20 px-2 text-base"
    />
  );
}

function PressAmountEditor({
  action,
  onChange,
}: {
  action: StrategyAction;
  onChange: (action: StrategyAction) => void;
}) {
  const boxes = pressAmountBoxes(action);
  const perNumber = usesPerNumberPress(action);
  const legacyFull = action.pressAmount == null && action.pressAmountsByNumber == null;
  const showOther =
    perNumber && (action.target === "this" || action.target === "all") && !legacyFull;

  function commitTimes(n: number | undefined) {
    const next = { ...action };
    if (n && n > 0) next.pressTimes = Math.round(n);
    else delete next.pressTimes;
    onChange(next);
  }

  function commitSingle(n: number | undefined) {
    const next = { ...action };
    if (n && n > 0) next.pressAmount = Math.round(n);
    else if (action.pressAmount == null && action.pressAmountsByNumber == null) delete next.pressAmount;
    else next.pressAmount = 0;
    onChange(next);
  }

  function commitBox(box: Box, n: number | undefined) {
    const next: StrategyAction = { ...action };
    const shown = pressAmountBoxes(action);
    const amounts: Partial<Record<Box, number>> = { ...(action.pressAmountsByNumber ?? {}) };
    if (action.pressAmountsByNumber == null && action.pressAmount && action.pressAmount > 0) {
      for (const shownBox of shown) amounts[shownBox] = action.pressAmount;
    }
    if (n && n > 0) amounts[box] = Math.round(n);
    else delete amounts[box];
    next.pressAmountsByNumber = amounts;
    if (action.target !== "this" && action.target !== "all") delete next.pressAmount;
    onChange(prunePressAmounts(next));
  }

  return (
    <div className="sb-press-amount">
      {perNumber ? (
        <>
          <p className="sb-step">Press amount by number</p>
          {boxes.length ? (
            <div className="sb-press-grid">
              {boxes.map((box) => (
                <PairOddsInput
                  key={`press-${action.target}-${box}`}
                  label={String(box)}
                  value={pressAmountForBox(action, box)}
                  placeholder={legacyFull ? "Full" : "Amount"}
                  ariaLabel={`Press amount for ${box} in dollars`}
                  onCommit={(n) => commitBox(box, n)}
                />
              ))}
            </div>
          ) : (
            <p className="sb-hint">Pick at least one number to set a press amount.</p>
          )}
          {showOther && (
            <PairOddsInput
              label="Other bets"
              value={action.pressAmount && action.pressAmount > 0 ? action.pressAmount : undefined}
              placeholder="Amount"
              ariaLabel="Press amount for Field, Pass, Don't Pass, flat Come and Don't Come, and Hard ways"
              onCommit={commitSingle}
            />
          )}
          <p className="sb-hint">
            Each pressed bet uses its own number&apos;s amount, then snaps up to the table unit.
            {action.target === "this" || action.target === "all"
              ? " Field, Pass and Don't Pass, flat Come and Don't Come, and Hard ways use Other bets, while Come and Don't Come points use their number's box."
              : ""}{" "}
            Leave a saved full press blank to keep pressing by one table unit.
          </p>
        </>
      ) : (
        <>
          <PairOddsInput
            label="Press amount"
            value={action.pressAmount && action.pressAmount > 0 ? action.pressAmount : undefined}
            placeholder={action.pressAmount == null ? "Full" : "Amount"}
            ariaLabel="Press amount in dollars"
            onCommit={commitSingle}
          />
          <p className="sb-hint">
            Field, Pass, Come, Don&apos;t Pass, Don&apos;t Come, and Hard ways keep one press amount.
            Adds this many dollars to each targeted bet that is up. Leave a saved full press blank to
            keep pressing by one table unit.
          </p>
        </>
      )}
      <label className="sb-press-times">
        <span className="text-muted">Press how many times</span>
        <PressTimesInput value={action.pressTimes} onCommit={commitTimes} />
      </label>
      <p className="sb-hint">Blank or Every time keeps pressing on every matching hit. A number stops after that many presses.</p>
      {pressAmountMissing(action) && (
        <p className="sb-warn" role="alert">
          {perNumber ? EMPTY_PRESS_NUMBER_WARNING : EMPTY_PRESS_AMOUNT_WARNING}
        </p>
      )}
    </div>
  );
}

function TargetedDoEditor({
  action,
  onChange,
}: {
  action: StrategyAction;
  onChange: (action: StrategyAction) => void;
}) {
  const selected = actionBoxes(action);
  const numbers = numbersForTarget(action.target);
  return (
    <div className="sb-do">
      <p className="sb-step">Which bet</p>
      <div className="sb-types sb-types-do" role="group" aria-label="Bet target">
        {DO_TARGETS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="sb-type"
            aria-pressed={action.target === item.id}
            onClick={() => onChange(setActionTarget(action, item.id))}
          >
            {item.label}
          </button>
        ))}
      </div>
      {isNumberedTarget(action.target) && (
        <div
          className={action.target === "hard" ? "sb-chips sb-chips-hard" : "sb-chips"}
          role="group"
          aria-label={`${action.target} numbers`}
          style={{ marginTop: "0.4rem" }}
        >
          {numbers.map((n) => {
            const on = selected.includes(n);
            return (
              <button
                key={`${action.target}-${n}`}
                type="button"
                className="sb-chip"
                aria-pressed={on}
                onClick={() => onChange(toggleActionNumber(action, n))}
              >
                {action.target === "hard" ? `Hard ${n}` : n}
              </button>
            );
          })}
        </div>
      )}
      {numberedTargetMissingNumbers(action) && (
        <p className="sb-warn" role="alert">
          {EMPTY_NUMBERS_WARNING}
        </p>
      )}
      {action.kind === "press" && (
        <PressAmountEditor action={action} onChange={onChange} />
      )}
    </div>
  );
}

function RuleRow({
  rule,
  tableMin,
  onChange,
  onRemove,
}: {
  rule: StrategyRule;
  tableMin: number;
  onChange: (r: StrategyRule) => void;
  onRemove: () => void;
}) {
  const when = rule.when;
  const actions = ruleActions(rule);
  const multi = actions.length > 1;

  function setActions(next: StrategyAction[]) {
    onChange(withRuleActions(rule, next));
  }

  function patchAction(index: number, next: StrategyAction) {
    setActions(actions.map((action, i) => (i === index ? next : action)));
  }

  return (
    <div className="rounded-lg border border-gold/15 bg-black/25 px-2 py-2 space-y-2 text-sm">
      <div className="flex justify-between">
        <span className="text-xs text-muted">{ruleLine(rule)}</span>
        <button type="button" className="sb-remove-do" onClick={onRemove}>
          Remove
        </button>
      </div>
      <label className="block text-xs">
        When
        <select
          value={when.kind}
          onChange={(e) => {
            const kind = e.target.value as WhenKind;
            onChange({
              ...rule,
              when: {
                ...when,
                kind,
                hits: kind === "hitsCount" ? (when.hits ?? 2) : when.hits,
                hitsMode: kind === "hitsCount" ? (when.hitsMode ?? "total") : undefined,
                hitsCountOnly: kind === "hitsCount" ? (when.hitsCountOnly ?? "bet") : undefined,
                onlyOnPoints: kind === "pointSet" ? undefined : when.onlyOnPoints,
              },
            });
          }}
          className="sb-rule-select mt-1 w-full h-11 rounded bg-black/40 border border-gold/20 px-2"
        >
          {WHEN_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
          {LEGACY_WHEN_OPTIONS.filter((o) => o.id === when.kind).map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {(when.kind === "hit" || when.kind === "hitsCount" || when.kind === "lose" || when.kind === "roll") && (
        <div>
          <p className="text-xs mb-1">Numbers (tap all that apply, 2–12)</p>
          <div className="grid grid-cols-6 gap-1">
            {ROLLS.map((n) => {
              const on = (when.numbers?.length ? when.numbers : when.number != null ? [when.number] : []).includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    const cur = when.numbers?.length
                      ? [...when.numbers]
                      : when.number != null
                        ? [when.number]
                        : [];
                    const next = cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n].sort((a, b) => a - b);
                    onChange({
                      ...rule,
                      when: { ...when, numbers: next, number: next[0] },
                    });
                  }}
                  className={`h-11 min-h-11 rounded-md text-xs ${on ? "bg-gold text-felt-deep" : "bg-black/40"}`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {when.kind === "hitsCount" && (
        <div className="sb-hits-mode">
          <p className="text-xs mb-1">Count hits as</p>
          <div className="sb-hits-modes" role="group" aria-label="Count hits as">
            <button
              type="button"
              className="sb-type"
              aria-pressed={when.hitsMode !== "each"}
              onClick={() => onChange({ ...rule, when: { ...when, hitsMode: "total" } })}
            >
              Total of any selected
            </button>
            <button
              type="button"
              className="sb-type"
              aria-pressed={when.hitsMode === "each"}
              onClick={() => onChange({ ...rule, when: { ...when, hitsMode: "each" } })}
            >
              Each number separately
            </button>
          </div>
          <p className="sb-hint">{hitsModeHelper(when)}</p>
          <p className="text-xs mb-1">Which rolls count</p>
          <div className="sb-hits-modes" role="group" aria-label="Which rolls count">
            <button
              type="button"
              className="sb-type"
              aria-pressed={hitsCountOnlyOf(when) === "bet"}
              onClick={() => onChange({ ...rule, when: { ...when, hitsCountOnly: "bet" } })}
            >
              Only numbers I have a bet on
            </button>
            <button
              type="button"
              className="sb-type"
              aria-pressed={hitsCountOnlyOf(when) === "any"}
              onClick={() => onChange({ ...rule, when: { ...when, hitsCountOnly: "any" } })}
            >
              Every number I picked
            </button>
          </div>
          <p className="sb-hint">{hitsCountOnlyHelper(when)}</p>
        </div>
      )}
      {when.kind === "hitsCount" && (
        <label className="block text-xs">
          How many hits (2 = twice)
          <DollarsInput
            value={when.hits ?? 2}
            min={1}
            onCommit={(n) => onChange({ ...rule, when: { ...when, hits: n } })}
            className="mt-1 w-full h-11 rounded bg-black/40 border border-gold/20 px-2 text-base"
          />
        </label>
      )}
      {when.kind !== "pointSet" && (
        <PointFilterChips
          label="Only when point is:"
          value={when.onlyOnPoints}
          onChange={(onlyOnPoints) => onChange({ ...rule, when: { ...when, onlyOnPoints } })}
        />
      )}
      {actions.map((action, index) => (
        <div key={`${rule.id}-do-${index}`} className="sb-do-block">
          <div className="sb-do-head">
            <label className="block text-xs flex-1 min-w-0">
              {multi ? `Do ${index + 1}` : "Do"}
              <select
                value={action.kind}
                onChange={(e) => {
                  const kind = e.target.value as ActionKind;
                  patchAction(index, switchActionKind(action, kind));
                }}
                className="sb-rule-select mt-1 w-full h-11 rounded bg-black/40 border border-gold/20 px-2"
              >
                {ACTION_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
                {LEGACY_ACTION_OPTIONS.filter((o) => o.id === action.kind).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {multi && (
              <button
                type="button"
                className="sb-remove-do"
                onClick={() => setActions(actions.filter((_, i) => i !== index))}
              >
                Remove
              </button>
            )}
          </div>
          {action.kind === "putUp" && (
            <PutUpDoEditor
              action={action}
              tableMin={tableMin}
              onChange={(next) => patchAction(index, next)}
            />
          )}
          {action.kind === "pointOdds" && (
            <PointOddsDoEditor action={action} onChange={(next) => patchAction(index, next)} />
          )}
          {action.kind === "betPoint" && (
            <BetPointDoEditor action={action} onChange={(next) => patchAction(index, next)} />
          )}
          {action.kind !== "reset" &&
            action.kind !== "putUp" &&
            action.kind !== "pointOdds" &&
            action.kind !== "betPoint" && (
            <TargetedDoEditor
              action={action}
              onChange={(next) => patchAction(index, next)}
            />
          )}
        </div>
      ))}
      <button
        type="button"
        className="sb-add-do"
        onClick={() =>
          setActions([...actions, { kind: "press", target: "place", number: 6, pressAmountsByNumber: {} }])
        }
      >
        + Add another Do
      </button>
    </div>
  );
}
