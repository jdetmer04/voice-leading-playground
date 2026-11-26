// Curated chord-quality table, built once at startup.

export type Role = "root" | "third" | "seventh" | "alt" | "ext" | "fifth";
export type Family = "maj" | "min" | "dom" | "hdim" | "dim" | "aug" | "minmaj";

export type Tone = {
  semi: number; // 0..11 above the root
  label: string; // "R", "♭3", "9", "♯11"…
  degree: number; // letter distance for spelling: 1..7
  role: Role;
  optional?: boolean; // may be missing without penalty when naming
};

export type Quality = {
  key: string; // canonical ASCII suffix: "m7b5"
  display: string; // glyph suffix: "ø7"
  tones: Tone[];
  family: Family;
  sus?: boolean;
  minAlts?: number; // 7alt needs at least this many alterations present
  rank: number; // lower = simpler, used to break naming ties
  mask: number; // bitmask of semis
};

const LABELS: Record<string, [semi: number, degree: number, role: Role]> = {
  R: [0, 1, "root"],
  "♭9": [1, 2, "alt"],
  "9": [2, 2, "ext"],
  "♯9": [3, 2, "alt"],
  "♭3": [3, 3, "third"],
  "3": [4, 3, "third"],
  "4": [5, 4, "third"], // the suspended tone takes the 3rd's place
  "11": [5, 4, "ext"],
  "♯11": [6, 4, "alt"],
  "♭5": [6, 5, "alt"],
  "5": [7, 5, "fifth"],
  "♯5": [8, 5, "alt"],
  "♭13": [8, 6, "alt"],
  "6": [9, 6, "seventh"], // the 6th stands in for the 7th
  "13": [9, 6, "ext"],
  "°7": [9, 7, "seventh"],
  "♭7": [10, 7, "seventh"],
  "7": [11, 7, "seventh"],
};

export function toneFromLabel(label: string, optional = false): Tone {
  const l = LABELS[label];
  if (!l) throw new Error(`unknown degree label ${label}`);
  return { semi: l[0], degree: l[1], role: l[2], label, optional: optional || undefined };
}

// Tone spec strings: a trailing "?" marks an optional tone.
const DEFS: [key: string, display: string, family: Family, tones: string, extra?: Partial<Quality>][] = [
  ["", "", "maj", "R 3 5"],
  ["m", "m", "min", "R ♭3 5"],
  ["7", "7", "dom", "R 3 5 ♭7"],
  ["m7", "m7", "min", "R ♭3 5 ♭7"],
  ["maj7", "Δ7", "maj", "R 3 5 7"],
  ["6", "6", "maj", "R 3 5 6"],
  ["m6", "m6", "min", "R ♭3 5 6"],
  ["sus4", "sus4", "dom", "R 4 5", { sus: true }],
  ["dim", "°", "dim", "R ♭3 ♭5"],
  ["aug", "+", "aug", "R 3 ♯5"],
  ["m7b5", "ø7", "hdim", "R ♭3 ♭5 ♭7"],
  ["dim7", "°7", "dim", "R ♭3 ♭5 °7"],
  ["9", "9", "dom", "R 3 5 ♭7 9"],
  ["m9", "m9", "min", "R ♭3 5 ♭7 9"],
  ["maj9", "Δ9", "maj", "R 3 5 7 9"],
  ["6/9", "6/9", "maj", "R 3 5 6 9"],
  ["7sus4", "7sus4", "dom", "R 4 5 ♭7", { sus: true }],
  ["9sus4", "9sus4", "dom", "R 4 5 ♭7 9", { sus: true }],
  ["mMaj7", "mΔ7", "minmaj", "R ♭3 5 7"],
  ["13", "13", "dom", "R 3 5 ♭7 9? 13"],
  ["m11", "m11", "min", "R ♭3 5 ♭7 9? 11"],
  ["7b9", "7♭9", "dom", "R 3 5 ♭7 ♭9"],
  ["7#9", "7♯9", "dom", "R 3 5 ♭7 ♯9"],
  ["7#11", "7♯11", "dom", "R 3 5 ♭7 9? ♯11"],
  ["7b13", "7♭13", "dom", "R 3 5? ♭7 ♭13"],
  ["13sus4", "13sus4", "dom", "R 4 5 ♭7 9? 13", { sus: true }],
  ["maj7#5", "Δ7♯5", "maj", "R 3 ♯5 7"],
  ["maj7#11", "Δ7♯11", "maj", "R 3 5 7 9? ♯11"],
  // Alterations listed in voicing priority order; any two make it "alt".
  ["7alt", "7alt", "dom", "R 3 ♭7 ♯9? ♭13? ♭9? ♯11?", { minAlts: 2 }],
];

export function makeQuality(key: string, display: string, family: Family, tones: Tone[], rank: number, extra: Partial<Quality> = {}): Quality {
  let mask = 0;
  for (const t of tones) mask |= 1 << t.semi;
  return { key, display, family, tones, rank, mask, ...extra };
}

export const QUALITIES: Quality[] = DEFS.map(([key, display, family, spec, extra], rank) =>
  makeQuality(
    key,
    display,
    family,
    spec.split(" ").map((s) => (s.endsWith("?") ? toneFromLabel(s.slice(0, -1), true) : toneFromLabel(s))),
    rank,
    extra,
  ),
);

const BY_KEY = new Map(QUALITIES.map((q) => [q.key, q]));
// Qualities read through tonal (anything outside the curated table) are
// cached here so readings can look them up by key like the curated ones.
const CUSTOM = new Map<string, Quality>();

export function registerCustom(q: Quality) {
  CUSTOM.set(q.key, q);
}

export function quality(key: string): Quality | undefined {
  return BY_KEY.get(key) ?? CUSTOM.get(key);
}

export const isMinorFamily = (f: Family) => f === "min" || f === "minmaj" || f === "hdim" || f === "dim";
