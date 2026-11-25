import { quality } from "../theory/qualities";
import { chordRootName, chordSpelling, noteName } from "../theory/spell";
import type { ChordReading, Key, PC, Smoothness, Voicing } from "../theory/types";

// Okabe–Ito, fixed per voice number (the dark blue is dropped for contrast).
export const VOICE_COLORS = ["#D55E00", "#E69F00", "#F0E442", "#009E73", "#56B4E9", "#CC79A7"];

export function spellingFor(r: ChordReading | undefined, home: Key): Map<PC, string> | undefined {
  const q = r && quality(r.quality);
  if (!r || !q) return undefined;
  return chordSpelling(r.rootName ?? chordRootName(r.root, q, home), q, home);
}

export const voicingText = (v: Voicing, home: Key, r?: ChordReading) => {
  const sp = spellingFor(r, home);
  const names = v.map((m) => noteName(m, home, sp));
  return `${names[0]} | ${names.slice(1).join(" ")}`;
};

export const motionText = (d: number) => (d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "0");

export const SMOOTH_LABEL: Record<Smoothness, { shape: string; word: string }> = {
  smooth: { shape: "●", word: "Smooth" },
  leap: { shape: "▲", word: "Leap" },
  jump: { shape: "■", word: "Jump" },
};

export function omittedText(r: ChordReading): string {
  const parts: string[] = [];
  if (r.rootless) parts.push("rootless");
  const om = r.omitted.filter((o) => o !== "R");
  if (om.length) parts.push(`${om.join(", ")} omitted`);
  return parts.length ? ` (${parts.join("; ")})` : "";
}
