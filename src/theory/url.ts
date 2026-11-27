// Compact session encoding for the URL hash: key + voicing bytes, base64url.
// Version 2 adds the meter and a rhythm byte per step; version 1 still reads.

import { readingsFor } from "./detect";
import { QUALITIES } from "./qualities";
import { ANTICIPATIONS, BEAT_CHOICES, DEFAULT_METER, METERS, beatsOf } from "./rhythm";
import { enharmonicName } from "./spell";
import type { ChordHint, Session, Step } from "./types";

const VERSION = 2;
const SOURCES: Step["source"][] = ["start", "nudge", "target", "cadence"];

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Root spelling flag: 0 = default, 1 = sharp, 2 = flat.
const spellFlag = (h: ChordHint) => (h.rootName?.includes("♯") ? 1 : h.rootName?.includes("♭") ? 2 : 0);
const rootNameFor = (root: number, flag: number) => (flag ? enharmonicName(root, flag === 1) : undefined);

export function encodeSession(s: Session): string {
  const meter = Math.max(0, METERS.findIndex((m) => m.num === s.meter.num && m.den === s.meter.den));
  const bytes = [VERSION, s.home.tonic | (s.home.mode === "minor" ? 16 : 0) | (s.locks.top ? 32 : 0) | (s.locks.bass ? 64 : 0), s.cursor, s.steps.length, meter];
  for (const st of s.steps) {
    const qi = st.hint ? QUALITIES.findIndex((q) => q.key === st.hint!.quality) : -1;
    bytes.push(st.voicing.length | (qi >= 0 ? 8 : 0) | (SOURCES.indexOf(st.source) << 4));
    bytes.push(...st.voicing);
    if (qi >= 0) bytes.push(st.hint!.root | (spellFlag(st.hint!) << 4), qi, st.hint!.bass);
    // Rhythm: half-beats (1–16) in the low 5 bits, anticipation index above.
    bytes.push((beatsOf(st) * 2) | (Math.max(0, ANTICIPATIONS.indexOf(st.anticipate ?? 0)) << 5));
  }
  return b64(bytes);
}

export function decodeSession(code: string): Session | null {
  try {
    const b = unb64(code);
    let i = 0;
    const version = b[i++];
    if (version !== 1 && version !== 2) return null;
    const h = b[i++];
    const home = { tonic: h & 15, mode: h & 16 ? "minor" : "major" } as const;
    const cursor = b[i++];
    const n = b[i++];
    const meter = version >= 2 ? METERS[b[i++]] : DEFAULT_METER;
    if (!meter) return null;
    const steps: Step[] = [];
    let prev: number[] | undefined;
    for (let k = 0; k < n; k++) {
      const head = b[i++];
      const voices = head & 7;
      if (voices < 3 || voices > 6) return null;
      // Older codes may hold crossed voices; voices are now kept in ascending order.
      const voicing = b.slice(i, i + voices).sort((x, y) => x - y);
      i += voices;
      let hint: ChordHint | undefined;
      if (head & 8) {
        const r = b[i++];
        const q = QUALITIES[b[i++]];
        const bass = b[i++];
        if (q) hint = { root: r & 15, quality: q.key, bass, rootName: rootNameFor(r & 15, r >> 4) };
      }
      let beats: number | undefined;
      let anticipate: number | undefined;
      if (version >= 2) {
        const r = b[i++];
        beats = (r & 31) / 2;
        anticipate = ANTICIPATIONS[r >> 5];
        if (!BEAT_CHOICES.includes(beats) || anticipate === undefined) return null;
        if (!anticipate) anticipate = undefined;
      }
      if (voicing.length !== voices || voicing.some((m) => !(m >= 21 && m <= 108))) return null;
      steps.push({
        voicing,
        readings: readingsFor(voicing, home, hint),
        source: SOURCES[(head >> 4) & 3],
        motion: voicing.map((m, j) => (prev && prev[j] !== undefined ? m - prev[j] : 0)),
        hint,
        beats,
        anticipate,
      });
      prev = voicing;
    }
    if (!steps.length) return null;
    return { home, steps, cursor: Math.min(cursor, steps.length - 1), locks: { top: !!(h & 32), bass: !!(h & 64) }, meter };
  } catch {
    return null;
  }
}
