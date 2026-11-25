// Chord-symbol parsing: normalize common aliases, look up the curated table,
// fall back to tonal for anything else.

import { Chord } from "tonal";
import { type PC, pc } from "./types";
import { QUALITIES, type Quality, type Tone, makeQuality, quality, registerCustom, toneFromLabel } from "./qualities";
import { normalizeNoteName, parseNoteName } from "./spell";

export type ParsedChord = {
  root: PC;
  rootName: string; // as typed, with glyphs: "F♯"
  quality: Quality;
  bass: PC;
  bassName?: string;
};

export type ParseResult = { ok: true; chord: ParsedChord } | { ok: false; error: string };

export function normalizeSuffix(raw: string): string {
  let s = raw.replace(/♭/g, "b").replace(/♯/g, "#").replace(/[\s(),]/g, "");
  if (s === "Δ" || s === "^") return "maj7";
  s = s.replace(/[Δ^]/g, "maj");
  s = s.replace(/^-(?=$|\d|maj|M)/, "m").replace(/^min|^mi(?!n)/, "m");
  s = s.replace(/^(?:ø|0)7?/, "m7b5").replace(/^(?:°|o)7/, "dim7").replace(/^(?:°|o)$/, "dim");
  s = s.replace(/^m(?:M|maj|Maj|ma)7?$/, "mMaj7").replace(/^m(?:M|maj|Maj|ma)7/, "mMaj7");
  s = s.replace(/^(?:M|Ma|ma|Maj)(?=\d|$)/, "maj").replace(/^maj$/, "").replace(/^maj(?=#|b)/, "maj7");
  s = s.replace(/^m7-5$/, "m7b5");
  s = s.replace(/(\d)-(\d+)/g, "$1b$2").replace(/(\d)\+(\d+)/g, "$1#$2");
  s = s.replace(/^\+$|^aug$/, "aug").replace(/^(?:\+|aug)maj7$|^maj7\+5?$/, "maj7#5");
  if (/sus$/.test(s)) s += "4";
  if (s === "alt") s = "7alt";
  if (s === "69" || s === "6add9") s = "6/9";
  return s;
}

const TONAL_LABELS: Record<string, string> = {
  "1P": "R", "2m": "♭9", "2M": "9", "9m": "♭9", "9M": "9", "9A": "♯9", "2A": "♯9",
  "3m": "♭3", "3M": "3", "4P": "4", "11P": "11", "4A": "♯11", "11A": "♯11",
  "5d": "♭5", "5P": "5", "5A": "♯5", "6m": "♭13", "13m": "♭13", "6M": "6", "13M": "13",
  "7d": "°7", "7m": "♭7", "7M": "7",
};

function qualityFromTonal(rootName: string, suffix: string): Quality | null {
  const key = `custom:${suffix}`;
  const known = quality(key);
  if (known) return known;
  const c = Chord.get(rootName.replace("♯", "#").replace("♭", "b") + suffix);
  if (c.empty) return null;
  const tones: Tone[] = [];
  const hasThird = c.intervals.some((i) => i === "3m" || i === "3M");
  for (const iv of c.intervals) {
    let label = TONAL_LABELS[iv];
    if (!label) return null;
    if (label === "4" && hasThird) label = "11";
    if (label === "6" && c.intervals.includes("7m")) label = "13";
    if (!tones.some((t) => t.semi === toneFromLabel(label).semi)) tones.push(toneFromLabel(label));
  }
  const minor = c.intervals.includes("3m");
  const dom = c.intervals.includes("3M") && c.intervals.includes("7m");
  const q = makeQuality(key, suffix.replace(/b/g, "♭").replace(/#/g, "♯"), minor ? "min" : dom ? "dom" : "maj", tones, 100);
  registerCustom(q);
  return q;
}

const lev = (a: string, b: string): number => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};

function suggestions(rootName: string, suffix: string): string[] {
  return QUALITIES.filter((q) => q.key !== "")
    .map((q) => ({ k: q.key, d: lev(suffix, q.key) - (suffix.startsWith(q.key) ? 0.5 : 0) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 2)
    .map((x) => rootName.replace("♯", "#").replace("♭", "b") + x.k);
}

export function parseChord(input: string): ParseResult {
  const text = input.trim();
  const m = /^([A-Ga-g])([#♯b♭]?)(.*)$/.exec(text);
  if (!m) return { ok: false, error: `Couldn't read '${text}' — start with a root note, e.g. G7 or F#m7b5` };
  const rootName = normalizeNoteName(m[1] + m[2]);
  const root = parseNoteName(m[1] + m[2])!;
  let rest = m[3];
  let bass = root;
  let bassName: string | undefined;
  const slash = rest.lastIndexOf("/");
  if (slash >= 0) {
    const b = parseNoteName(rest.slice(slash + 1));
    if (b !== null) {
      bass = b;
      bassName = normalizeNoteName(rest.slice(slash + 1));
      rest = rest.slice(0, slash);
    }
  }
  const suffix = normalizeSuffix(rest);
  const q = quality(suffix) ?? qualityFromTonal(rootName, suffix) ?? qualityFromTonal(rootName, rest);
  if (!q) {
    const [a, b] = suggestions(rootName, suffix);
    return { ok: false, error: `Couldn't read '${text}' — try ${a} or ${b}` };
  }
  return { ok: true, chord: { root, rootName, quality: q, bass: pc(bass), bassName } };
}
