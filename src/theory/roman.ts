// Roman numerals relative to the home key, or "—" when a chord has no
// standard function there. The full function table (home panel) is stage 5.

import { type Key, type PC, pc } from "./types";
import { type Family, type Quality, isMinorFamily } from "./qualities";

export const NUMERALS = ["I", "♭II", "II", "♭III", "III", "IV", "♯IV", "V", "♭VI", "VI", "♭VII", "VII"];

type Fam = Family | "sus";
type Entry = [rel: number, fam: Fam];

const famOf = (q: Quality): Fam => (q.sus ? "sus" : q.family);

const MAJOR_FUNCS: Entry[] = [
  [0, "maj"], [2, "min"], [4, "min"], [5, "maj"], [7, "dom"], [7, "maj"], [7, "sus"], [9, "min"], [11, "hdim"], [11, "dim"],
  [0, "sus"], [5, "min"], [8, "maj"], [10, "maj"], [10, "dom"], [3, "maj"], [1, "dom"], [1, "maj"], [2, "hdim"],
  [1, "dim"], [3, "dim"], [6, "dim"], [2, "sus"],
];
const MINOR_FUNCS: Entry[] = [
  [0, "min"], [0, "minmaj"], [2, "hdim"], [3, "maj"], [5, "min"], [7, "min"], [7, "dom"], [7, "sus"], [8, "maj"],
  [10, "maj"], [10, "dom"], [11, "dim"], [1, "dom"], [1, "maj"], [0, "sus"], [6, "dim"],
];
// Secondary dominants: rel of the chord -> numeral of its target.
const SECONDARY: Record<Key["mode"], Record<number, string>> = {
  major: { 9: "ii", 11: "iii", 0: "IV", 2: "V", 4: "vi" },
  minor: { 0: "iv", 2: "V", 3: "♭VI" },
};

const suffixOf = (q: Quality) => (isMinorFamily(q.family) && q.display.startsWith("m") && !q.display.startsWith("mΔ") ? q.display.slice(1) : q.display.replace(/^m(?=Δ)/, ""));

export function numeral(rel: number, q: Quality) {
  const n = NUMERALS[rel];
  return (isMinorFamily(q.family) ? n.toLowerCase() : n) + suffixOf(q);
}

export function romanInHome(root: PC, q: Quality, home: Key): string {
  const rel = pc(root - home.tonic);
  const fam = famOf(q);
  if (fam === "dom" && rel !== 7 && !(home.mode === "minor" && rel === 10) && rel !== 1) {
    const target = SECONDARY[home.mode][rel];
    if (target) return `V${suffixOf(q)}/${target}`;
  }
  const table = home.mode === "major" ? MAJOR_FUNCS : MINOR_FUNCS;
  if (table.some(([r, f]) => r === rel && f === fam)) return numeral(rel, q);
  return "—";
}
