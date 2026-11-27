// The session is a pure value; every edit returns a new session.

import { type Key, type Locks, type Meter, type PC, type Session, type Settings, type StartType, type Step, type Voicing, pc } from "./types";
import { readingsFor } from "./detect";
import { DEFAULT_METER, beatsOf } from "./rhythm";

export const MIN_VOICES = 3;
export const MAX_VOICES = 6;

// Starting voicings in C, as semitones from C2.
const START: Record<StartType, Record<Key["mode"], Record<number, number[]>>> = {
  shell7: {
    major: { 3: [0, 23, 28], 4: [0, 23, 28, 31], 5: [0, 23, 28, 31, 38], 6: [0, 19, 23, 26, 28, 33] },
    minor: { 3: [0, 22, 27], 4: [0, 22, 27, 31], 5: [0, 22, 27, 31, 38], 6: [0, 19, 22, 26, 27, 29] },
  },
  triad: {
    major: { 3: [0, 28, 31], 4: [0, 24, 28, 31], 5: [0, 24, 28, 31, 36], 6: [0, 19, 24, 28, 31, 36] },
    minor: { 3: [0, 27, 31], 4: [0, 24, 27, 31], 5: [0, 24, 27, 31, 36], 6: [0, 19, 24, 27, 31, 36] },
  },
};

export function startVoicing(home: Key, type: StartType, voices: number): Voicing {
  const offset = home.tonic <= 5 ? home.tonic : home.tonic - 12;
  return START[type][home.mode][voices].map((s) => 36 + s + offset);
}

export function motionBetween(prev: Voicing | undefined, next: Voicing): number[] {
  return next.map((m, i) => (prev && prev[i] !== undefined ? m - prev[i] : 0));
}

export function makeStep(voicing: Voicing, prev: Voicing | undefined, source: Step["source"], home: Key, extra: Partial<Step> = {}): Step {
  return { voicing, readings: readingsFor(voicing, home, extra.hint), source, motion: motionBetween(prev, voicing), ...extra };
}

export function newSession(home: Key, type: StartType, voices: number, locks: Locks = { top: false, bass: false }, meter: Meter = DEFAULT_METER): Session {
  return { home, steps: [makeStep(startVoicing(home, type, voices), undefined, "start", home)], cursor: 0, locks, meter };
}

export const current = (s: Session) => s.steps[s.cursor];
export const previous = (s: Session) => (s.cursor > 0 ? s.steps[s.cursor - 1] : undefined);

// Motion is always relative to the step before it in the list.
function withMotion(steps: Step[]): Step[] {
  return steps.map((st, i) => ({ ...st, motion: motionBetween(steps[i - 1]?.voicing, st.voicing) }));
}

// Steps are added deliberately (Enter, or committing a next chord), right
// after the selected step; nothing after it is discarded.
// A new step without its own length takes the selected step's.
export function insertAfterCursor(s: Session, step: Step): Session {
  const placed = step.beats === undefined ? { ...step, beats: beatsOf(current(s)) } : step;
  const steps = [...s.steps.slice(0, s.cursor + 1), placed, ...s.steps.slice(s.cursor + 1)];
  return { ...s, steps: withMotion(steps), cursor: s.cursor + 1 };
}

// Replacing a step's notes keeps its rhythm unless the new step brings its own.
export function replaceAtCursor(s: Session, step: Step): Session {
  const old = current(s);
  const placed = { ...step, beats: step.beats ?? old.beats, anticipate: step.beats === undefined ? old.anticipate : step.anticipate };
  const steps = s.steps.map((st, i) => (i === s.cursor ? placed : st));
  return { ...s, steps: withMotion(steps) };
}

// Move step `from` so it ends up at index `to`; the selection follows it.
export function moveStep(s: Session, from: number, to: number): Session | null {
  const n = s.steps.length;
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return null;
  const steps = s.steps.filter((_, i) => i !== from);
  steps.splice(to, 0, s.steps[from]);
  return { ...s, steps: withMotion(steps), cursor: to };
}

// A copied step, re-read against the session it lands in (the home may have changed).
export function pasted(step: Step, home: Key): Step {
  return makeStep(step.voicing, undefined, step.source, home, { hint: step.hint, cost: step.cost, beats: step.beats, anticipate: step.anticipate });
}

export function setRhythm(s: Session, i: number, r: Pick<Step, "beats" | "anticipate">): Session {
  return { ...s, steps: s.steps.map((st, j) => (j === i ? { ...st, ...r } : st)) };
}

export function deleteAt(s: Session, i: number): Session | null {
  if (s.steps.length <= 1 || i < 0 || i >= s.steps.length) return null;
  const steps = s.steps.filter((_, j) => j !== i);
  const cursor = i < s.cursor || (i === s.cursor && i > 0) ? s.cursor - 1 : s.cursor;
  return { ...s, steps: withMotion(steps), cursor: Math.min(cursor, steps.length - 1) };
}


// Voices are register slots: a note moved past a neighbour swaps places with
// it, so the voicing stays in ascending order. Unisons don't swap. A note
// can't cross a locked bass or top. Returns the moved note's new slot.
export function nudgeVoicing(v: Voicing, voice: number, delta: number, locks: Locks): { voicing: Voicing; voice: number } | null {
  const top = v.length - 1;
  if ((voice === 0 && locks.bass) || (voice === top && locks.top)) return null;
  let p = Math.max(21, Math.min(108, v[voice] + delta));
  if (locks.top) p = Math.min(p, v[top]);
  if (locks.bass) p = Math.max(p, v[0]);
  if (p === v[voice]) return null;
  const rest = v.filter((_, i) => i !== voice);
  const at = rest.filter((m) => (delta > 0 ? m < p : m <= p)).length;
  return { voicing: [...rest.slice(0, at), p, ...rest.slice(at)], voice: at };
}

// Add a voice doubling the nearest sounding tone above the top, or drop the top voice.
export function changeVoiceCount(v: Voicing, delta: 1 | -1): Voicing | null {
  const n = v.length + delta;
  if (n < MIN_VOICES || n > MAX_VOICES) return null;
  if (delta < 0) return v.slice(0, -1);
  const present = new Set(v.map(pc));
  let add = v[v.length - 1] + 1;
  while (!present.has(pc(add))) add++;
  return [...v, add];
}

export const jump = (s: Session, i: number) => ({ ...s, cursor: Math.max(0, Math.min(s.steps.length - 1, i)) });

// Keep the notes; recompute names and functions against the new home.
export function reinterpret(s: Session, home: Key): Session {
  return { ...s, home, steps: s.steps.map((st) => ({ ...st, readings: readingsFor(st.voicing, home, st.hint) })) };
}

// Nearest-direction shift between two tonics, −6..+5 semitones.
export function shiftBetween(from: PC, to: PC): number {
  const d = pc(to - from);
  return d > 5 ? d - 12 : d;
}

// Move every note into the new key.
export function transpose(s: Session, home: Key): Session {
  const d = shiftBetween(s.home.tonic, home.tonic);
  const steps = s.steps.map((st) => {
    const voicing = st.voicing.map((m) => m + d);
    const hint = st.hint && { root: pc(st.hint.root + d), quality: st.hint.quality, bass: pc(st.hint.bass + d) };
    return { ...st, voicing, hint, readings: readingsFor(voicing, home, hint) };
  });
  return { ...s, home, steps };
}

export type KeyOrder = Settings["keyOrder"];

// The 12 keys to play through, starting from home.
export function keyCycle(home: Key, order: KeyOrder, rand: () => number = Math.random): Key[] {
  let tonics = Array.from({ length: 12 }, (_, i) => pc(home.tonic + (order === "fourths" ? 5 * i : i)));
  if (order === "random") {
    const rest = tonics.slice(1);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    tonics = [tonics[0], ...rest];
  }
  return tonics.map((tonic) => ({ tonic, mode: home.mode }));
}
