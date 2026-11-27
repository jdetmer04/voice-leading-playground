// Rhythm: each step lasts a number of beats (quarter notes) and may be
// anticipated, sounding an 8th or 16th early, tied over the beat. The meter
// is for display and MIDI only; durations never depend on it.

import type { Meter, Step } from "./types";

export const DEFAULT_BEATS = 2;
export const BEAT_CHOICES = [0.5, 1, 1.5, 2, 3, 4, 6, 8];
export const ANTICIPATIONS = [0, 0.5, 0.25]; // off, 8th, 16th (in beats)
const MIN_LEFT = 0.25; // an anticipation always leaves the step before it a 16th

export const METERS: Meter[] = [
  { num: 4, den: 4 },
  { num: 3, den: 4 },
  { num: 2, den: 4 },
  { num: 5, den: 4 },
  { num: 6, den: 8 },
  { num: 12, den: 8 },
];
export const DEFAULT_METER = METERS[0];
export const meterName = (m: Meter) => `${m.num}/${m.den}`;
export const beatsPerBar = (m: Meter) => (m.num * 4) / m.den;

type Timed = Pick<Step, "beats" | "anticipate">;
export const beatsOf = (st: Timed) => st.beats ?? DEFAULT_BEATS;
export const anticipationOf = (st: Timed) => st.anticipate ?? 0;

// Longer or shorter through the beat choices.
export function stepBeats(beats: number, delta: 1 | -1): number {
  const i = BEAT_CHOICES.findIndex((b) => b >= beats);
  const at = i < 0 ? BEAT_CHOICES.length - 1 : BEAT_CHOICES[i] === beats ? i + delta : delta > 0 ? i : i - 1;
  return BEAT_CHOICES[Math.max(0, Math.min(BEAT_CHOICES.length - 1, at))];
}

export const nextAnticipation = (a: number) => ANTICIPATIONS[(ANTICIPATIONS.indexOf(a) + 1) % ANTICIPATIONS.length] ?? 0;
export const anticipationName = (a: number) => (a === 0.5 ? "8th" : a === 0.25 ? "16th" : "off");

const clampAnticipation = (a: number, prevBeats: number) => Math.max(0, Math.min(a, prevBeats - MIN_LEFT));

// One pass through the steps, in beats. `onsets` are when each step sounds
// (anticipations applied); the first step only comes early on repeats, by `pickup`.
export type Timeline = { onsets: number[]; downbeats: number[]; length: number; pickup: number };

export function timeline(steps: Timed[]): Timeline {
  const onsets: number[] = [];
  const downbeats: number[] = [];
  let t = 0;
  steps.forEach((st, i) => {
    downbeats.push(t);
    onsets.push(i > 0 ? t - clampAnticipation(anticipationOf(st), beatsOf(steps[i - 1])) : t);
    t += beatsOf(st);
  });
  const pickup = steps.length ? clampAnticipation(anticipationOf(steps[0]), beatsOf(steps[steps.length - 1])) : 0;
  return { onsets, downbeats, length: t, pickup };
}

// Where a step falls in the bar, counted in the meter's own unit: "2.3",
// or "2.3&" half way through a quarter-note beat.
export function position(beat: number, m: Meter): string {
  const bar = Math.floor(beat / beatsPerBar(m) + 1e-9);
  const units = ((beat - bar * beatsPerBar(m)) * m.den) / 4;
  const whole = Math.floor(units + 1e-9);
  return `${bar + 1}.${whole + 1}${units - whole > 1e-9 ? "&" : ""}`;
}

// Metronome clicks for one pass, in beats: each beat of the meter (dotted
// quarters in compound x/8), the first of every bar accented.
export function clicks(length: number, m: Meter): { at: number; accent: boolean }[] {
  const pulse = m.den === 8 && m.num % 3 === 0 ? 1.5 : 4 / m.den;
  const perBar = Math.round(beatsPerBar(m) / pulse);
  const out: { at: number; accent: boolean }[] = [];
  for (let i = 0; i * pulse < length - 1e-9; i++) out.push({ at: i * pulse, accent: i % perBar === 0 });
  return out;
}

export function beatsText(b: number): string {
  const whole = Math.floor(b);
  return (whole ? String(whole) : "") + (b - whole ? "½" : "");
}
