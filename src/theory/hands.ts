// Playability check: split a voicing between two hands and warn (never block)
// when no split keeps both hands within a comfortable reach.

import type { Voicing } from "./types";

export const HANDS = { maxSpan: 15, maxNotes: 5 }; // a minor 10th per hand

export type HandSplit = { left: number; span: [number, number] }; // left = voices in the left hand

export function bestSplit(v: Voicing): HandSplit {
  let best: HandSplit | null = null;
  const worst = (s: HandSplit) => Math.max(...s.span);
  for (let left = 1; left < v.length; left++) {
    if (left > HANDS.maxNotes || v.length - left > HANDS.maxNotes) continue;
    const s: HandSplit = { left, span: [v[left - 1] - v[0], v[v.length - 1] - v[left]] };
    if (!best || worst(s) < worst(best)) best = s;
  }
  return best ?? { left: 1, span: [0, v[v.length - 1] - v[1]] };
}

const NAMES: Record<number, string> = {
  12: "an octave", 13: "a 9th", 14: "a 9th", 15: "a 10th", 16: "a 10th", 17: "an 11th", 18: "an 11th",
  19: "a 12th", 20: "a 13th", 21: "a 13th", 22: "a 14th", 23: "a 14th", 24: "two octaves",
};
export const spanName = (semis: number) => NAMES[semis] ?? (semis > 24 ? "over two octaves" : `${semis} semitones`);

// null when the voicing fits two hands.
export function spanWarning(v: Voicing): string | null {
  const s = bestSplit(v);
  const [l, r] = s.span;
  if (l <= HANDS.maxSpan && r <= HANDS.maxSpan) return null;
  return r >= l ? `right hand needs ${spanName(r)}` : `left hand needs ${spanName(l)}`;
}
