// Function table for the home panel: where could the current chord be home?
// Checks every reading against all 24 keys, built once at startup.

import { type ChordHint, type ChordReading, type Key, pc } from "./types";
import { type Quality, quality as getQuality } from "./qualities";
import { numeral } from "./roman";
import type { Target } from "./search";

export type FunctionKind = "dominant" | "ii" | "tonic" | "other";

export type HomeFunction = {
  key: Key;
  label: string; // "V9sus4"
  kind: FunctionKind;
  reading: number; // index into the readings it came from
};

type Fam = "maj" | "min" | "dom" | "sus" | "hdim" | "triad"; // triad = plain major triad
type Rule = [rel: number, fams: Fam[], kind: FunctionKind];

const MAJOR_RULES: Rule[] = [
  [7, ["dom", "sus"], "dominant"], [1, ["dom"], "dominant"],
  [2, ["min", "hdim"], "ii"],
  [0, ["maj"], "tonic"], [4, ["min"], "other"], [5, ["maj"], "other"], [7, ["triad"], "other"], [9, ["min"], "other"], [11, ["hdim"], "other"],
  // common major-key mixture
  [5, ["min"], "other"], [8, ["maj"], "other"], [10, ["maj", "dom"], "other"], [3, ["maj"], "other"],
];
const MINOR_RULES: Rule[] = [
  [7, ["dom", "sus"], "dominant"], [1, ["dom"], "dominant"],
  [2, ["hdim"], "ii"],
  [0, ["min"], "tonic"], [3, ["maj"], "other"], [5, ["min"], "other"], [7, ["min"], "other"], [8, ["maj"], "other"], [10, ["maj", "dom"], "other"],
];

function famsOf(q: Quality): Fam[] {
  switch (q.family) {
    case "dom":
      return q.sus ? ["sus"] : ["dom"]; // sus dominants only function as V
    case "maj":
      return q.key === "" ? ["maj", "triad"] : q.key === "maj7#5" ? [] : ["maj"];
    case "min":
    case "minmaj":
      return ["min"];
    case "hdim":
      return ["hdim"];
    default:
      return [];
  }
}

export const ALL_KEYS: Key[] = Array.from({ length: 12 }, (_, t) => [
  { tonic: t, mode: "major" as const },
  { tonic: t, mode: "minor" as const },
]).flat();

const TIER: Record<FunctionKind, number> = { dominant: 0, ii: 1, tonic: 2, other: 2 };

// Closeness on the circle of fifths, minor keys measured by their relative major.
function keyDistance(a: Key, b: Key): number {
  const rel = (k: Key) => (k.mode === "minor" ? pc(k.tonic + 3) : k.tonic);
  const d = pc((rel(b) - rel(a)) * 7);
  return Math.min(d, 12 - d) + (a.mode === b.mode ? 0 : 0.5);
}

export function homeFunctions(readings: ChordReading[], home: Key, max = 6): HomeFunction[] {
  const found: (HomeFunction & { tier: number; dist: number })[] = [];
  readings.forEach((r, ri) => {
    const q = getQuality(r.quality);
    if (!q || r.rootless) return;
    const fams = famsOf(q);
    for (const key of ALL_KEYS) {
      const rel = pc(r.root - key.tonic);
      const rules = key.mode === "major" ? MAJOR_RULES : MINOR_RULES;
      const rule = rules.find(([rr, fs]) => rr === rel && fs.some((f) => fams.includes(f)));
      if (!rule) continue;
      found.push({ key, label: numeral(rel, q), kind: rule[2], reading: ri, tier: TIER[rule[2]], dist: keyDistance(home, key) });
    }
  });
  found.sort((a, b) => a.tier - b.tier || a.reading - b.reading || a.dist - b.dist);
  const out: HomeFunction[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    const id = `${f.key.tonic}:${f.key.mode}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ key: f.key, label: f.label, kind: f.kind, reading: f.reading });
    if (out.length === max) break;
  }
  return out;
}

// The chords a commit appends: V-family resolves straight to I; everything
// else goes through V7 first.
export function cadenceTargets(f: HomeFunction): (Target & { hint: ChordHint })[] {
  const major = f.key.mode === "major";
  const make = (root: number, key: string) => {
    const quality = getQuality(key)!;
    return { root: pc(root), quality, bass: pc(root), hint: { root: pc(root), quality: key, bass: pc(root) } };
  };
  const tonic = make(f.key.tonic, major ? "maj7" : "m7");
  const dominant = make(f.key.tonic + 7, major ? "7" : "7b9");
  return f.kind === "dominant" ? [tonic] : [dominant, tonic];
}
