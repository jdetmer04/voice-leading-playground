// Function picker: degree × quality × "of", turned into a chord symbol
// spelled in the home key (so the picker also teaches the symbol).

import { type Key, pc } from "./types";
import { QUALITIES } from "./qualities";
import { chordRootName } from "./spell";
import { NUMERALS, numeral } from "./roman";

export const DEGREES = NUMERALS.map((label, semis) => ({ label, semis }));
export const OF_DEGREES = [
  { label: "I (home)", semis: 0 }, { label: "ii", semis: 2 }, { label: "iii", semis: 4 }, { label: "IV", semis: 5 },
  { label: "V", semis: 7 }, { label: "vi", semis: 9 }, { label: "vii", semis: 11 },
  { label: "♭III", semis: 3 }, { label: "♭VI", semis: 8 }, { label: "♭VII", semis: 10 },
];
export const PICKER_QUALITIES = QUALITIES;

export type Pick = { degree: number; quality: string; of: number }; // semis, quality key, semis

export function pickSymbol(p: Pick, home: Key): string {
  const q = QUALITIES.find((x) => x.key === p.quality)!;
  const root = pc(home.tonic + p.of + p.degree);
  return chordRootName(root, q, home) + q.display;
}

// "iiø7 of vi"
export function pickLabel(p: Pick): string {
  const q = QUALITIES.find((x) => x.key === p.quality)!;
  const of = OF_DEGREES.find((o) => o.semis === p.of)!;
  return `${numeral(p.degree, q)}${p.of === 0 ? "" : ` of ${of.label}`}`;
}
