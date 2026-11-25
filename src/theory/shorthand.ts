// Slash-chord shorthand: the common chord that covers the most of a chord's
// upper tones (the chord minus its bass), e.g. C9sus4 = Gm7/C.

import { type PC, pc } from "./types";
import { type Quality, quality as getQuality } from "./qualities";

const SHAPES = ["", "m", "dim", "aug", "maj7", "m7", "7", "m7b5", "maj9", "m9"].map((k) => getQuality(k)!);

export type Shorthand = { root: PC; quality: Quality; covers: number; full: boolean };

// Best first: full coverage, then most covered, then fewer notes. The second
// result, when there is one, has a different root ("or B♭/C").
export function shorthands(root: PC, q: Quality): Shorthand[] {
  const upper = new Set(q.tones.filter((t) => t.semi !== 0).map((t) => pc(root + t.semi)));
  if (upper.size < 3) return [];
  const found: (Shorthand & { size: number })[] = [];
  for (let r = 0; r < 12; r++) {
    if (r === root) continue;
    for (const s of SHAPES) {
      const pcs = s.tones.map((t) => pc(r + t.semi));
      if (pcs.some((p) => !upper.has(p))) continue; // adds nothing the chord doesn't have
      found.push({ root: r, quality: s, covers: pcs.length, full: pcs.length === upper.size, size: pcs.length });
    }
  }
  found.sort((a, b) => Number(b.full) - Number(a.full) || b.covers - a.covers || a.size - b.size || a.quality.rank - b.quality.rank);
  const best = found[0];
  if (!best) return [];
  const alt = found.find((f) => f.root !== best.root);
  return alt ? [best, alt] : [best];
}
