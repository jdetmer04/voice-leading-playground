import { describe, expect, it } from "vitest";
import { Note } from "tonal";
import { detect, readingsFor } from "./detect";
import { parseChord } from "./parse";
import { chooseTones, searchVoicings, type Target } from "./search";
import { newSession, startVoicing } from "./session";
import { routeKey } from "../keys";
import { spellingFor, voicingText } from "../ui/format";
import type { Key, Voicing } from "./types";

const C: Key = { tonic: 0, mode: "major" };
const F: Key = { tonic: 5, mode: "major" };
const m = (...names: string[]): Voicing => names.map((n) => Note.midi(n)!);
const target = (sym: string): Target => {
  const r = parseChord(sym);
  if (!r.ok) throw new Error(r.error);
  return { root: r.chord.root, quality: r.chord.quality, bass: r.chord.bass };
};
const symbols = (v: Voicing, k = C) => detect(v, k).map((r) => r.symbol);

describe("naming", () => {
  it("C2 | B3 E4 G4 is Cmaj7", () => {
    expect(symbols(m("C2", "B3", "E4", "G4"))[0]).toBe("CΔ7");
  });
  it("E3 G3 B3 D4 is Em7 first, Cmaj9 (rootless) also listed", () => {
    const rs = detect(m("E3", "G3", "B3", "D4"), C);
    expect(rs[0].symbol).toBe("Em7");
    const maj9 = rs.find((r) => r.quality === "maj9" && r.root === 0);
    expect(maj9?.rootless).toBe(true);
  });
  it("C F G B♭ D is C9sus4", () => {
    expect(symbols(m("C2", "F3", "G3", "Bb3", "D4"))[0]).toBe("C9sus4");
  });
  it("returns ties together: C6 and Am7/C", () => {
    const s = symbols(m("C3", "E3", "G3", "A3"));
    expect(s[0]).toBe("C6");
    expect(s).toContain("Am7/C");
  });
  it("caps readings at 4", () => {
    expect(detect(m("C3", "Eb3", "Gb3", "A3"), C).length).toBeLessThanOrEqual(4);
  });
  it("spells the tritone sub of G7 in C as D♭7", () => {
    expect(symbols(m("Db2", "B3", "F4", "Ab4"))[0]).toBe("D♭7");
  });
  it("gives Roman numerals in the home key", () => {
    expect(detect(m("C2", "F4", "Bb4", "D5"), C)[0].romanInHome).toBe("I9sus4");
    expect(detect(m("D2", "C4", "F4", "A4"), C)[0].romanInHome).toBe("ii7");
    expect(detect(m("D2", "C4", "F#4", "A4"), C)[0].romanInHome).toBe("V7/V");
    expect(detect(m("Db2", "B3", "F4", "Ab4"), C)[0].romanInHome).toBe("♭II7");
    expect(detect(m("F#2", "C4", "E4", "A4"), C)[0].romanInHome).toBe("—");
  });
});

describe("spelling", () => {
  it("spells chord tones past the letter B", () => {
    const sp = spellingFor(detect(m("B1", "A3", "D#4", "F#4"), C)[0], C)!;
    expect([...sp.values()].sort()).toEqual(["A", "B", "D♯", "F♯"]);
    expect(voicingText(m("D2", "C4", "F#4", "A4"), C, detect(m("D2", "C4", "F#4", "A4"), C)[0])).toBe("D2 | C4 F♯4 A4");
    expect(voicingText(m("Db2", "B3", "F4", "Ab4"), C, detect(m("Db2", "B3", "F4", "Ab4"), C)[0])).toBe("D♭2 | B3 F4 A♭4");
  });
});

describe("degrees", () => {
  it("C2 F4 B♭4 D5 as C9sus4 is R, 4, ♭7, 9", () => {
    const r = detect(m("C2", "F4", "Bb4", "D5"), C)[0];
    expect(r.symbol).toBe("C9sus4");
    expect(r.degrees).toEqual(["R", "4", "♭7", "9"]);
    expect(r.omitted).toEqual(["5"]);
  });
});

describe("parsing", () => {
  it.each([
    ["C-7", "m7"], ["CM7", "maj7"], ["Cø7", "m7b5"], ["Cmin7b5", "m7b5"], ["C7(b9)", "7b9"], ["Db13sus", "13sus4"],
    ["G7alt", "7alt"], ["F#m7b5", "m7b5"], ["CΔ", "maj7"], ["Cmaj", ""], ["C6/9", "6/9"], ["Cm(maj7)", "mMaj7"], ["C°7", "dim7"],
  ])("%s -> %s", (sym, key) => {
    const r = parseChord(sym);
    expect(r.ok && r.chord.quality.key).toBe(key);
  });
  it("reads slash bass", () => {
    const r = parseChord("Bb/C");
    expect(r.ok && [r.chord.root, r.chord.bass, r.chord.quality.key]).toEqual([10, 0, ""]);
  });
  it("falls back to tonal for other qualities", () => {
    const r = parseChord("C7#5");
    expect(r.ok).toBe(true);
  });
  it("fails inline with two suggestions", () => {
    const r = parseChord("Cxyz7");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/^Couldn't read 'Cxyz7' — try C\S+ or C\S+$/);
  });
});

describe("omissions", () => {
  it("C13 in 4 voices keeps 3, ♭7, 13 and never voices F", () => {
    const k = chooseTones(target("C13"), 4);
    expect([...k.upper].sort((a, b) => a - b)).toEqual([4, 9, 10]);
    const { candidates } = searchVoicings(m("C3", "Bb3", "E4", "G4"), target("C13"));
    for (const c of candidates) expect(c.voicing.some((x) => x % 12 === 5)).toBe(false);
  });
  it("Cm7b5 keeps the ♭5", () => {
    expect(chooseTones(target("Cm7b5"), 4).upper).toContain(6);
  });
  it("reports what it dropped", () => {
    expect(chooseTones(target("C9"), 4).omitted).toEqual(["5"]);
  });
});

describe("search", () => {
  it("Dm7 → D♭7 → Cmaj7 slides smoothly, every voice ≤ 1", () => {
    const dm7 = m("D3", "C4", "F4", "A4");
    const db7 = searchVoicings(dm7, target("Db7")).candidates[0];
    expect(db7.label).toBe("smooth");
    expect(db7.motion.every((x) => Math.abs(x) <= 1)).toBe(true);
    const cmaj7 = searchVoicings(db7.voicing, target("Cmaj7")).candidates[0];
    expect(cmaj7.label).toBe("smooth");
    expect(cmaj7.motion.every((x) => Math.abs(x) <= 1)).toBe(true);
  });
  it("a chord a tritone away still returns at least 3 candidates", () => {
    expect(searchVoicings(m("C2", "B3", "E4", "G4"), target("F#maj7")).candidates.length).toBeGreaterThanOrEqual(3);
  });
  it("candidates differ in at least one voice", () => {
    const cs = searchVoicings(m("C2", "B3", "E4", "G4"), target("G7")).candidates.map((c) => c.voicing.join());
    expect(new Set(cs).size).toBe(cs.length);
  });
  it("a locked top voice never moves", () => {
    const v = m("C2", "B3", "E4", "G4");
    for (const sym of ["G7", "Em7", "C6", "A7sus4", "Ebmaj7#11"]) {
      const { candidates } = searchVoicings(v, target(sym), { top: true, bass: false });
      for (const c of candidates) expect(c.voicing[3]).toBe(v[3]);
    }
  });
  it("reports a locked melody note that doesn't fit, and offers unlocked results", () => {
    const r = searchVoicings(m("C2", "B3", "E4", "G4"), target("F7"), { top: true, bass: false });
    expect(r.lockConflict).toEqual({ voice: "melody", pc: 7 });
    expect(r.candidates.length).toBeGreaterThan(0);
  });
  it("stays fast (< 5 ms) with 6 voices", () => {
    const v = startVoicing(C, "shell7", 6);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) searchVoicings(v, target("Db13sus"));
    expect((performance.now() - t0) / 20).toBeLessThan(5);
  });
});

describe("session", () => {
  it("starts on C major shell 7th: C2 | B3 E4 G4", () => {
    expect(newSession(C, "shell7", 4).steps[0].voicing).toEqual(m("C2", "B3", "E4", "G4"));
  });
  it("C minor shell: C2 | B♭3 E♭4 G4", () => {
    expect(startVoicing({ tonic: 0, mode: "minor" }, "shell7", 4)).toEqual(m("C2", "Bb3", "Eb4", "G4"));
  });
  it("names the typed chord first", () => {
    const rs = readingsFor(m("C2", "Bb3", "D4", "F4"), F, { root: 10, quality: "", bass: 0 });
    expect(rs[0].symbol).toBe("B♭/C");
    expect(rs.map((r) => r.symbol)).toContain("C9sus4");
  });
});

describe("keys", () => {
  it("typing '23' in the chord input changes no voice and selects nothing", () => {
    for (const key of ["2", "3"]) {
      expect(routeKey({ key, shiftKey: false, ctrlKey: false, metaKey: false, inInput: true, repeat: false }, { mode: "next", hasCandidates: false, helpOpen: false })).toBeNull();
    }
  });
  it("number keys select voices in nudge mode", () => {
    expect(routeKey({ key: "2", shiftKey: false, ctrlKey: false, metaKey: false, inInput: false, repeat: false }, { mode: "nudge", hasCandidates: false, helpOpen: false })).toEqual({ type: "select", voice: 1 });
  });
});
