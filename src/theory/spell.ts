// Spelling: integers in, names out, only at display time.

import { type Key, type PC, type Midi, pc } from "./types";
import type { Quality } from "./qualities";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

// Tonic spellings per key (index = PC).
const MAJOR_TONIC = ["C", "D♭", "D", "E♭", "E", "F", "G♭", "G", "A♭", "A", "B♭", "B"];
const MINOR_TONIC = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];

type Spelled = { letter: number; acc: number }; // acc: -1 flat, +1 sharp

const accStr = (acc: number) => (acc > 0 ? "♯".repeat(acc) : "♭".repeat(-acc));
const fmt = (s: Spelled) => LETTERS[s.letter] + accStr(s.acc);

function spellWithLetter(p: PC, letter: number): Spelled {
  const l = ((letter % 7) + 7) % 7;
  let acc = pc(p - LETTER_PC[l]);
  if (acc > 6) acc -= 12;
  return { letter: l, acc };
}

function parseName(name: string): Spelled {
  const letter = LETTERS.indexOf(name[0].toUpperCase());
  let acc = 0;
  for (const ch of name.slice(1)) acc += ch === "♯" || ch === "#" ? 1 : ch === "♭" || ch === "b" ? -1 : 0;
  return { letter, acc };
}

export const tonicName = (k: Key) => (k.mode === "major" ? MAJOR_TONIC : MINOR_TONIC)[k.tonic];

export const keyName = (k: Key) => `${tonicName(k)} ${k.mode}`;

// Sharp-side keys spell chromatic tones with sharps; flat-side and C/Am with flats.
function keyPrefersSharps(k: Key): boolean {
  const t = tonicName(k);
  if (t.includes("♯")) return true;
  if (t.includes("♭") || t === "F") return false;
  const sharpMajors = ["G", "D", "A", "E", "B"];
  const sharpMinors = ["E", "B"];
  return (k.mode === "major" ? sharpMajors : sharpMinors).includes(t);
}

function plainName(p: PC, sharps: boolean): Spelled {
  const natural = LETTER_PC.indexOf(p);
  if (natural >= 0) return { letter: natural, acc: 0 };
  return sharps ? { letter: LETTER_PC.indexOf(p - 1), acc: 1 } : { letter: LETTER_PC.indexOf(p + 1), acc: -1 };
}

function simplify(s: Spelled, sharps: boolean): Spelled {
  if (Math.abs(s.acc) <= 1) return s;
  return plainName(pc(LETTER_PC[s.letter] + s.acc), sharps);
}

// Is this PC in the key's scale, and how is it spelled there?
function diatonic(p: PC, k: Key): Spelled | null {
  const scale = k.mode === "major" ? MAJOR : MINOR;
  const i = scale.indexOf(pc(p - k.tonic));
  if (i < 0) return null;
  const t = parseName(tonicName(k));
  return spellWithLetter(p, t.letter + i);
}

// Chromatic tones relative to the key: ♭2 ♭3 ♯4 ♭6 ♭7 in major; ♭2 3 ♯4 6 7 in minor.
const CHROMA: Record<Key["mode"], Record<number, number>> = {
  major: { 1: 1, 3: 2, 6: 3, 8: 5, 10: 6 },
  minor: { 1: 1, 4: 2, 6: 3, 9: 5, 11: 6 },
};

function keySpelled(p: PC, k: Key): Spelled {
  const d = diatonic(p, k);
  if (d) return d;
  const t = parseName(tonicName(k));
  const deg = CHROMA[k.mode][pc(p - k.tonic)];
  return simplify(spellWithLetter(p, t.letter + deg), keyPrefersSharps(k));
}

export const spellInKey = (p: PC, k: Key) => fmt(keySpelled(p, k));

// Cb, Fb, E# and B# read badly on a keyboard; show the plain key instead.
const AWKWARD = new Set(["C♭", "F♭", "E♯", "B♯"]);

function chordTone(root: Spelled, semi: number, degree: number, sharps: boolean): Spelled {
  const p = pc(LETTER_PC[root.letter] + root.acc + semi);
  return simplify(spellWithLetter(p, root.letter + degree - 1), sharps);
}

const accCount = (xs: Spelled[]) => xs.reduce((n, s) => n + Math.abs(s.acc), 0);

// Root spelling for a chord: the key's spelling when diatonic, else the
// enharmonic with fewer accidentals across the chord (ties follow the key).
export function chordRootName(root: PC, q: Quality, k: Key): string {
  const d = diatonic(root, k);
  if (d) return fmt(d);
  const sharps = keyPrefersSharps(k);
  const opts = [plainName(root, true), plainName(root, false)];
  if (opts[0].acc === 0) return fmt(opts[0]);
  const score = (r: Spelled) => accCount(q.tones.map((t) => chordTone(r, t.semi, t.degree, sharps)));
  const [s, f] = opts.map(score);
  if (s !== f) return fmt(s < f ? opts[0] : opts[1]);
  return fmt(sharps ? opts[0] : opts[1]);
}

// Map PC -> name for every tone of a chord, from a given root spelling.
export function chordSpelling(rootName: string, q: Quality, k: Key): Map<PC, string> {
  const root = parseName(rootName);
  const sharps = keyPrefersSharps(k);
  const m = new Map<PC, string>();
  for (const t of q.tones) {
    const s = chordTone(root, t.semi, t.degree, sharps);
    m.set(pc(LETTER_PC[s.letter] + s.acc), fmt(s));
  }
  return m;
}

export function noteName(m: Midi, k: Key, chord?: Map<PC, string>): string {
  let n = chord?.get(pc(m)) ?? spellInKey(pc(m), k);
  if (AWKWARD.has(n)) n = fmt(plainName(pc(m), keyPrefersSharps(k)));
  return n + (Math.floor(m / 12) - 1);
}

// A PC's plain sharp or flat name ("C♯" / "D♭"), naturals as themselves.
export const enharmonicName = (p: PC, sharps: boolean) => fmt(plainName(p, sharps));

export function pcName(p: PC, k: Key, chord?: Map<PC, string>): string {
  return chord?.get(p) ?? spellInKey(p, k);
}

// ASCII -> glyphs for display of user-typed text.
export const glyphs = (s: string) => s.replace(/(?<=[A-G])b/g, "♭").replace(/#/g, "♯");

export function parseNoteName(s: string): PC | null {
  const m = /^([A-Ga-g])([#♯b♭]?)$/.exec(s);
  if (!m) return null;
  const letter = LETTERS.indexOf(m[1].toUpperCase());
  const acc = m[2] === "#" || m[2] === "♯" ? 1 : m[2] ? -1 : 0;
  return pc(LETTER_PC[letter] + acc);
}

export const normalizeNoteName = (s: string) => s[0].toUpperCase() + s.slice(1).replace("#", "♯").replace("b", "♭");
