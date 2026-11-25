// Custom chord detector: every PC as a candidate root against the curated
// table, allowing a missing 5th and a missing root (rootless).

import { Chord } from "tonal";
import { type ChordHint, type ChordReading, type Key, type PC, type Voicing, pc } from "./types";
import { QUALITIES, type Quality, quality as getQuality } from "./qualities";
import { chordRootName, chordSpelling, pcName, spellInKey } from "./spell";
import { romanInHome } from "./roman";
import { shorthands } from "./shorthand";

export const MAX_READINGS = 4;

type Match = { root: PC; q: Quality; penalty: number; rootless: boolean; missing: string[] };

const rotate = (mask: number, by: number) => ((mask >> by) | (mask << (12 - by))) & 0xfff;

function maskOf(pcs: Iterable<PC>) {
  let m = 0;
  for (const p of pcs) m |= 1 << p;
  return m;
}

function matchQuality(present: number, q: Quality): Omit<Match, "root" | "q"> | null {
  if (present & ~q.mask) return null; // every sounding tone must be explained
  let penalty = 0;
  let rootless = false;
  const missing: string[] = [];
  const hasSeventh = q.tones.some((t) => t.role === "seventh");
  for (const t of q.tones) {
    if (present & (1 << t.semi)) continue;
    if (t.optional) continue;
    if (t.role === "root" && hasSeventh && q.tones.length >= 4) {
      rootless = true;
      penalty += 1;
    } else if (t.label === "5") penalty += 1;
    else return null;
    missing.push(t.label);
  }
  if (penalty > 2 || (rootless && penalty > 1)) return null; // rootless only when nothing else is missing
  if (q.minAlts) {
    const alts = q.tones.filter((t) => t.role === "alt" && present & (1 << t.semi)).length;
    if (alts < q.minAlts) return null;
  }
  return { penalty, rootless, missing };
}

function degreesFor(v: Voicing, root: PC, q: Quality): string[] {
  return v.map((m) => q.tones.find((t) => t.semi === pc(m - root))?.label ?? "?");
}

export function makeReading(v: Voicing, root: PC, q: Quality, home: Key, opts: { rootless?: boolean; omitted?: string[]; rootName?: string; bass?: PC } = {}): ChordReading {
  const bass = opts.bass ?? pc(v[0]);
  const rootName = opts.rootName ?? chordRootName(root, q, home);
  const spelling = chordSpelling(rootName, q, home);
  const symbol = rootName + q.display + (bass !== root ? "/" + pcName(bass, home, spelling) : "");
  // Shorthand only for root-position, rooted readings; slash chords already are one.
  const sh = bass === root && !opts.rootless ? shorthands(root, q) : [];
  const slash = (i: number) => {
    const s = sh[i];
    return s && chordRootName(s.root, s.quality, home) + s.quality.display + "/" + rootName;
  };
  return {
    shorthand: slash(0),
    shorthandAlt: slash(1),
    symbol,
    root,
    quality: q.key,
    bass,
    degrees: degreesFor(v, root, q),
    omitted: opts.omitted ?? [],
    rootless: opts.rootless || undefined,
    rootName: opts.rootName,
    romanInHome: romanInHome(root, q, home),
  };
}

export function detect(v: Voicing, home: Key, max = MAX_READINGS): ChordReading[] {
  const pcs = new Set(v.map(pc));
  const bass = pc(v[0]);
  const presentAbs = maskOf(pcs);
  const matches: Match[] = [];
  for (let root = 0; root < 12; root++) {
    const present = rotate(presentAbs, root);
    for (const q of QUALITIES) {
      const r = matchQuality(present, q);
      if (r) matches.push({ root, q, ...r });
    }
  }
  matches.sort(
    (a, b) =>
      a.penalty - b.penalty ||
      Number(a.root !== bass) - Number(b.root !== bass) ||
      a.q.rank - b.q.rank,
  );
  const out = matches
    .slice(0, max)
    .map((m) => makeReading(v, m.root, m.q, home, { rootless: m.rootless, omitted: m.missing }));
  if (out.length) return out;
  return fallback(v, home, max);
}

// Nothing in the table fits: try the upper structure over the bass, then tonal.
function fallback(v: Voicing, home: Key, max: number): ChordReading[] {
  if (v.length >= 3) {
    const upper = detect(v.slice(1), home, 1)[0];
    if (upper && !upper.symbol.includes("/") && !upper.rootless) {
      const q = getQuality(upper.quality)!;
      const bassName = spellInKey(pc(v[0]), home);
      return [{ ...upper, symbol: `${upper.symbol}/${bassName}`, bass: pc(v[0]), degrees: ["bass", ...degreesFor(v.slice(1), upper.root, q)] }];
    }
  }
  const names = [...new Set(v.map((m) => spellInKey(pc(m), home).replace("♯", "#").replace("♭", "b")))];
  return Chord.detect(names)
    .slice(0, max)
    .map((symbol) => ({ symbol: symbol.replace(/(?<=[A-G])b/g, "♭").replace(/#/g, "♯"), root: pc(v[0]), quality: "tonal", bass: pc(v[0]), degrees: v.map(() => "·"), omitted: [], romanInHome: "—" }));
}

// Readings for a step, making sure a chord the user asked for is named first.
export function readingsFor(v: Voicing, home: Key, hint?: ChordHint): ChordReading[] {
  const found = detect(v, home);
  if (!hint) return found;
  const q = getQuality(hint.quality);
  if (!q) return found;
  const same = (r: ChordReading) => r.root === hint.root && r.quality === hint.quality && r.bass === pc(v[0]);
  const prior = found.find(same);
  const present = new Set(v.map(pc));
  const omitted = q.tones.filter((t) => !present.has(pc(hint.root + t.semi))).map((t) => t.label);
  const typed = makeReading(v, hint.root, q, home, {
    rootName: hint.rootName,
    omitted: prior?.omitted ?? omitted,
    rootless: prior?.rootless,
  });
  return [typed, ...found.filter((r) => !same(r))].slice(0, MAX_READINGS);
}
