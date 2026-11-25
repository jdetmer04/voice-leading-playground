// Voicing search: brute force over chord tones near each voice, scored by
// the cost function in the spec. All weights live in WEIGHTS.

import { type Locks, type Midi, type PC, type Smoothness, type VoiceLeadCost, type Voicing, pc } from "./types";
import type { Quality, Role, Tone } from "./qualities";

export const WEIGHTS = {
  motion: 1,
  leap: 2, // per semitone of the biggest leap beyond leapFree
  leapFree: 2,
  mud: 3,
  register: 1, // per semitone the upper center sits beyond registerFree of registerCenter
  registerCenter: 64, // E4
  registerFree: 6,
  doubling: 2,
  upperWindow: 7, // candidates within ± this many semitones of each upper voice
};
export type Weights = typeof WEIGHTS;

export const RANGE = { bassLo: 28, bassHi: 55, upperLo: 48, upperHi: 84 }; // E1–G3, C3–C6

export const CANDIDATES = 6;

export const SMOOTH = { smoothMax: 2, leapMax: 5, jumpTotal: 14 };

export type Target = { root: PC; quality: Quality; bass: PC };

export type Kept = {
  bass: PC;
  upper: PC[]; // tones the upper voices must cover, in priority order
  allowed: PC[]; // tones the upper voices may use (adds doublings when there's room)
  omitted: string[];
};

const ROLE_ORDER: Record<Role, number> = { third: 0, seventh: 1, alt: 2, ext: 3, fifth: 4, root: 5 };

export function chordPcs(t: Target): Set<PC> {
  return new Set([t.bass, ...t.quality.tones.map((x) => pc(t.root + x.semi))]);
}

// Omission rules: keep by priority, drop from the bottom. `forced` tones
// (held by locked upper voices) are always kept.
export function chooseTones(t: Target, voices: number, forced: PC[] = []): Kept {
  const q = t.quality;
  const hasMajor3 = q.tones.some((x) => x.label === "3");
  const tones: Tone[] = q.tones
    .filter((x) => !(x.label === "11" && hasMajor3))
    .filter((x) => pc(t.root + x.semi) !== t.bass)
    .filter((x) => x.role !== "root" || t.bass !== t.root)
    .map((x, i) => ({ x, i }))
    // The defining extension (13 in a 13 chord) comes before the 9.
    .sort((a, b) => ROLE_ORDER[a.x.role] - ROLE_ORDER[b.x.role] || Number(!!a.x.optional) - Number(!!b.x.optional) || (a.x.role === "ext" ? b.x.degree - a.x.degree : 0) || a.i - b.i)
    .map((o) => o.x);
  const slots = voices - 1;
  const forcedHere = [...new Set(forced)].filter((p) => p !== t.bass);
  const upper = [...forcedHere];
  const omitted: string[] = [];
  for (const x of tones) {
    const p = pc(t.root + x.semi);
    if (upper.includes(p)) continue;
    if (upper.length < slots) upper.push(p);
    else if (!x.optional) omitted.push(x.label);
  }
  const allowed = new Set(upper);
  if (slots > upper.length) {
    allowed.add(t.root);
    allowed.add(t.bass);
  }
  return { bass: t.bass, upper, allowed: [...allowed], omitted };
}

export function smoothness(motion: number[]): Smoothness {
  const abs = motion.map(Math.abs);
  const max = Math.max(0, ...abs);
  const total = abs.reduce((a, b) => a + b, 0);
  if (max > SMOOTH.leapMax || total > SMOOTH.jumpTotal) return "jump";
  if (max > SMOOTH.smoothMax) return "leap";
  return "smooth";
}

export function mudCount(v: Voicing): number {
  let n = 0;
  for (let i = 0; i + 1 < v.length; i++) {
    const lo = v[i];
    const iv = v[i + 1] - lo;
    if ((lo < 48 && iv < 7) || (lo < 52 && iv < 3)) n++;
  }
  return n;
}

export function costOf(from: Voicing, to: Voicing, w: Weights = WEIGHTS): VoiceLeadCost {
  const motionAbs = to.map((m, i) => Math.abs(m - (from[i] ?? m)));
  const motion = motionAbs.reduce((a, b) => a + b, 0);
  const leap = w.leap * Math.max(0, Math.max(...motionAbs) - w.leapFree);
  const mud = w.mud * mudCount(to);
  const upper = to.slice(1);
  const center = upper.reduce((a, b) => a + b, 0) / Math.max(1, upper.length);
  const register = w.register * Math.max(0, Math.abs(center - w.registerCenter) - w.registerFree);
  const doublings = w.doubling * (to.length - new Set(to.map(pc)).size);
  return { total: w.motion * motion + leap + mud + register + doublings, motion, leap, mud, register, doublings };
}

export type Candidate = {
  voicing: Voicing;
  motion: number[];
  cost: VoiceLeadCost;
  label: Smoothness;
  omitted: string[];
};

export type LockConflict = { voice: "bass" | "melody"; pc: PC };
export type SearchResult = { candidates: Candidate[]; lockConflict?: LockConflict };

function pitchesNear(center: Midi, window: number, lo: Midi, hi: Midi, pcs: Set<PC>): Midi[] {
  const out: Midi[] = [];
  for (let m = Math.max(lo, center - window); m <= Math.min(hi, center + window); m++) if (pcs.has(pc(m))) out.push(m);
  return out;
}

function bassCandidates(current: Midi, bass: PC): Midi[] {
  const all: Midi[] = [];
  for (let m = RANGE.bassLo; m <= RANGE.bassHi; m++) if (pc(m) === bass) all.push(m);
  return all.sort((a, b) => Math.abs(a - current) - Math.abs(b - current) || a - b).slice(0, 2);
}

function enumerate(current: Voicing, kept: Kept, fixed: (Midi | null)[], window: number, w: Weights, k: number): Candidate[] {
  const n = current.length;
  const allowed = new Set(kept.allowed);
  const options: Midi[][] = current.map((m, i) => {
    if (fixed[i] !== null) return [fixed[i]!];
    if (i === 0) return bassCandidates(m, kept.bass);
    return pitchesNear(m, window, RANGE.upperLo, RANGE.upperHi, allowed);
  });
  const best: Candidate[] = [];
  const v: Midi[] = new Array(n);
  const counts = new Array(12).fill(0);
  const need = kept.upper;

  const consider = () => {
    for (const p of need) if (!counts[p]) return;
    const cost = costOf(current, v, w);
    if (best.length === k && cost.total >= best[k - 1].cost.total) return;
    const voicing = v.slice();
    const motion = voicing.map((m, i) => m - current[i]);
    best.push({ voicing, motion, cost, label: smoothness(motion), omitted: kept.omitted });
    best.sort((a, b) => a.cost.total - b.cost.total || a.cost.motion - b.cost.motion);
    if (best.length > k) best.pop();
  };

  const go = (i: number) => {
    if (i === n) return consider();
    for (const m of options[i]) {
      if (i > 0 && m <= v[i - 1]) continue; // stay in ascending order
      v[i] = m;
      counts[pc(m)]++;
      go(i + 1);
      counts[pc(m)]--;
    }
  };
  go(0);
  return best;
}

export function searchVoicings(current: Voicing, target: Target, locks: Locks = { top: false, bass: false }, w: Weights = WEIGHTS, k = CANDIDATES): SearchResult {
  const n = current.length;
  const tones = chordPcs(target);
  const fixed: (Midi | null)[] = current.map(() => null);
  let lockConflict: LockConflict | undefined;
  let t = target;
  const forced: PC[] = [];

  if (locks.bass) {
    const b = current[0];
    if (tones.has(pc(b))) {
      fixed[0] = b;
      t = { ...t, bass: pc(b) };
    } else lockConflict = { voice: "bass", pc: pc(b) };
  }
  if (locks.top && n > 1) {
    const top = current[n - 1];
    if (tones.has(pc(top))) {
      fixed[n - 1] = top;
      forced.push(pc(top));
    } else lockConflict = { voice: "melody", pc: pc(top) };
  }
  if (lockConflict) return { ...searchVoicings(current, target, { top: false, bass: false }, w, k), lockConflict };

  const kept = chooseTones(t, n, forced);
  for (const window of [w.upperWindow, 12, 19]) {
    const found = enumerate(current, kept, fixed, window, w, k);
    // Only reach further when the near window gives fewer than 3 choices.
    if (found.length >= Math.min(k, 3) || window === 19) return { candidates: found };
  }
  return { candidates: [] };
}
