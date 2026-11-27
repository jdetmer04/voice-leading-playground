// Audio engine: a plain module, not React state. Key handlers call it
// directly; it tracks what each voice is sounding for legato playback.

import * as Tone from "tone";
import type { Midi, Voicing } from "../theory/types";

type Timbre = "piano" | "pad";

let piano: Tone.Sampler | null = null;
let pad: Tone.PolySynth | null = null;
let drone: Tone.PolySynth | null = null;
let click: Tone.Synth | null = null;
let clickOn = false;
let droneVol: Tone.Volume | null = null;
let droneNotes: Midi[] = [];
let timbre: Timbre = "piano";
let ready = false;
const sounding = new Map<Midi, number>(); // midi -> how many voices hold it
let lastVoicing: Voicing = [];
let timers: number[] = [];

const freq = (m: Midi) => Tone.Frequency(m, "midi").toFrequency();

function sampleUrls() {
  const urls: Record<string, string> = {};
  for (let o = 1; o <= 6; o++)
    for (const [n, f] of [["C", "C"], ["D#", "Ds"], ["F#", "Fs"], ["A", "A"]]) urls[`${n}${o}`] = `${f}${o}.mp3`;
  urls.C7 = "C7.mp3";
  return urls;
}

export async function init(): Promise<void> {
  if (ready) return;
  Tone.setContext(new Tone.Context({ latencyHint: "interactive", lookAhead: 0.01 }));
  await Tone.start();
  const reverb = new Tone.Reverb({ decay: 2.2, wet: 0.18 }).toDestination();
  piano = new Tone.Sampler({ urls: sampleUrls(), baseUrl: `${import.meta.env.BASE_URL}samples/`, release: 1.1 }).connect(reverb);
  piano.volume.value = -4;
  const filter = new Tone.Filter(1600, "lowpass").connect(reverb);
  pad = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "fattriangle", count: 3, spread: 18 },
    envelope: { attack: 0.18, decay: 0.3, sustain: 0.85, release: 0.9 },
  }).connect(filter);
  pad.maxPolyphony = 16;
  pad.volume.value = -13;
  droneVol = new Tone.Volume(-24).toDestination();
  drone = new Tone.PolySynth(Tone.Synth, {
    oscillator: { type: "fatsine", count: 2, spread: 8 },
    envelope: { attack: 1.2, decay: 0, sustain: 1, release: 1.6 },
  }).connect(new Tone.Filter(700, "lowpass").connect(droneVol));
  click = new Tone.Synth({
    oscillator: { type: "square" },
    envelope: { attack: 0.001, decay: 0.035, sustain: 0, release: 0.01 },
  }).connect(new Tone.Filter(900, "highpass").toDestination());
  click.volume.value = -20;
  await Tone.loaded();
  ready = true;
}

// Whether clicks sound; it takes effect on the next click, so it can
// change mid-playback.
export function setMetronome(on: boolean) {
  clickOn = on;
}

const AHEAD = 0.15; // how far ahead sequences and clicks are scheduled

function sendClick(c: Click, at: number) {
  if (clickOn && at >= Tone.now()) click?.triggerAttackRelease(c.accent ? 1760 : 1320, 0.03, at, c.accent ? 1 : 0.6);
}

// The free-running metronome: one bar of clicks, repeated until stopped.
// It keeps its own timer, so auditions and allNotesOff leave it running.
let freeTimer = 0;
export function runClicks(bar: Click[], length: number) {
  stopClicks();
  if (!ready || !bar.length) return;
  const start = Tone.now() + 0.05;
  let ci = 0;
  let pass = 0;
  const tick = () => {
    for (;;) {
      if (ci === bar.length) {
        ci = 0;
        pass++;
      }
      const at = start + pass * length + bar[ci].at;
      if (at >= Tone.now() + AHEAD) break;
      sendClick(bar[ci], at);
      ci++;
    }
    freeTimer = window.setTimeout(tick, 40);
  };
  tick();
}

export function stopClicks() {
  clearTimeout(freeTimer);
  freeTimer = 0;
}

function attack(m: Midi, t = Tone.now()) {
  if (timbre === "piano") piano?.triggerAttack(freq(m), t, 0.62);
  else pad?.triggerAttack(freq(m), t, 0.7);
}

function release(m: Midi, t = Tone.now()) {
  if (timbre === "piano") piano?.triggerRelease(freq(m), t);
  else pad?.triggerRelease(freq(m), t);
}

function cancelTimers() {
  timers.forEach(clearTimeout);
  timers = [];
}

export function allNotesOff() {
  cancelTimers();
  // Notes scheduled slightly ahead by a sequence are released once they start.
  const t = Math.max(Tone.now(), scheduledUntil + 0.01);
  piano?.releaseAll(t);
  pad?.releaseAll(t);
  sounding.clear();
  lastVoicing = [];
}

function counts(v: Voicing) {
  const c = new Map<Midi, number>();
  for (const m of v) c.set(m, (c.get(m) ?? 0) + 1);
  return c;
}

// Sound a voicing. Legato: voices that didn't move keep sounding; only moved
// voices retrigger. Two voices on one pitch sound it once.
function sound(v: Voicing, legato: boolean, t = Tone.now()) {
  if (!ready) return;
  const next = counts(v);
  if (!legato) {
    for (const m of sounding.keys()) release(m, t);
    sounding.clear();
  }
  for (const m of [...sounding.keys()]) if (!next.has(m)) {
    release(m, t);
    sounding.delete(m);
  }
  for (const [m, n] of next) {
    if (!sounding.has(m)) attack(m, t);
    sounding.set(m, n);
  }
  lastVoicing = v.slice();
}

export function play(v: Voicing, legato: boolean) {
  cancelTimers();
  sound(v, legato);
}

// Play `from`, then move to `to` after `gap` seconds.
export function playTransition(from: Voicing, to: Voicing, legato: boolean, gap = 0.75) {
  cancelTimers();
  sound(from, false);
  timers.push(window.setTimeout(() => sound(to, legato), gap * 1000));
}

let scheduledUntil = 0;

// When each chord of a pass starts and how long the pass lasts, in seconds.
// On repeats the first chord comes `pickup` seconds early (an anticipation).
// `clicks` are the metronome's times within a pass.
export type Click = { at: number; accent: boolean };
export type Timing = { onsets: number[]; length: number; pickup?: number; clicks?: Click[] };

export const evenly = (n: number, secondsPer: number): Timing => ({ onsets: Array.from({ length: n }, (_, i) => i * secondsPer), length: n * secondsPer });

// Play voicings at their onsets, scheduled on the audio clock a little
// ahead so timing doesn't depend on timer jitter.
export function playSequence(
  voicings: Voicing[],
  opts: Timing & { legato: boolean; loop: boolean; fresh?: Set<number>; holdLast?: boolean; onStep?: (i: number) => void; onEnd?: () => void },
) {
  allNotesOff();
  if (!ready || !voicings.length) return;
  const start = Tone.now() + 0.05;
  let i = 0;
  let pass = 0;
  const when = () => start + pass * opts.length + opts.onsets[i] - (i === 0 && pass > 0 ? (opts.pickup ?? 0) : 0);
  const clicks = opts.clicks ?? [];
  let ci = 0;
  let clickPass = 0;
  let ended = false;
  const tick = () => {
    // Clicks run on their own grid; a one-shot pass stops them at its end.
    while (clicks.length && (opts.loop || clickPass === 0)) {
      if (ci === clicks.length) {
        ci = 0;
        clickPass++;
        continue;
      }
      const at = start + clickPass * opts.length + clicks[ci].at;
      if (at >= Tone.now() + AHEAD) break;
      sendClick(clicks[ci], at);
      ci++;
    }
    while (!ended) {
      if (i === voicings.length) {
        if (!opts.loop) {
          const endIn = (start + opts.length - Tone.now()) * 1000;
          // Auditions let the last chord ring; progression playback stops it on the beat.
          timers.push(window.setTimeout(() => { if (!opts.holdLast) allNotesOff(); opts.onEnd?.(); }, endIn));
          ended = true;
          break;
        }
        i = 0;
        pass++;
      }
      const at = when();
      if (at >= Tone.now() + AHEAD) break;
      const idx = i;
      sound(voicings[idx], opts.legato && idx > 0 && !opts.fresh?.has(idx), at);
      scheduledUntil = at;
      timers.push(window.setTimeout(() => opts.onStep?.(idx), Math.max(0, (at - Tone.now()) * 1000)));
      i++;
    }
    // After a one-shot pass's last chord, keep going until its clicks are scheduled.
    if (ended && (!clicks.length || clickPass > 0)) return;
    timers.push(window.setTimeout(tick, 40));
  };
  tick();
}

export function setTimbre(t: Timbre) {
  if (t === timbre) return;
  const v = lastVoicing;
  allNotesOff();
  timbre = t;
  if (v.length) sound(v, false);
}

// Debug readout: what the browser reports for output latency, in ms.
export function latencyMs(): number | null {
  if (!ready) return null;
  const raw = Tone.getContext().rawContext as unknown as { baseLatency?: number; outputLatency?: number; _nativeContext?: AudioContext };
  const native = raw._nativeContext ?? (raw as unknown as AudioContext);
  const total = (native.baseLatency ?? raw.baseLatency ?? 0) + (native.outputLatency ?? raw.outputLatency ?? 0);
  return Math.round(total * 1000);
}

// Home drone: tonic and fifth, low, on its own synth so allNotesOff leaves it alone.
export function updateDrone(on: boolean, tonic: number, volume: number) {
  if (!ready || !drone || !droneVol) return;
  droneVol.volume.rampTo(volume <= 0 ? -60 : -40 + volume * 30, 0.1);
  const base = 31 + ((((tonic - 31) % 12) + 12) % 12); // G1..F#2
  const want = on ? [base, base + 7] : [];
  const t = Tone.now();
  for (const m of droneNotes) if (!want.includes(m)) drone.triggerRelease(freq(m), t);
  for (const m of want) if (!droneNotes.includes(m)) drone.triggerAttack(freq(m), t, 0.6);
  droneNotes = want;
}
