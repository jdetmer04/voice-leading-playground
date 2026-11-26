import { describe, expect, it } from "vitest";
import { Note } from "tonal";
import { detect, readingsFor } from "./detect";
import { cadenceTargets, homeFunctions } from "./functions";
import { pickLabel, pickSymbol } from "./picker";
import * as S from "./session";
import type { Key, Voicing } from "./types";

const C: Key = { tonic: 0, mode: "major" };
const F: Key = { tonic: 5, mode: "major" };
const m = (...names: string[]): Voicing => names.map((n) => Note.midi(n)!);

describe("slash-chord shorthand", () => {
  it("C9sus4 → Gm7/C (or B♭/C)", () => {
    const r = detect(m("C2", "F4", "Bb4", "D5"), C)[0];
    expect(r.symbol).toBe("C9sus4");
    expect(r.shorthand).toBe("Gm7/C");
    expect(r.shorthandAlt).toBe("B♭/C");
  });
  it("C13sus → Gm9/C or B♭maj7/C", () => {
    const r = readingsFor(m("C2", "Bb3", "D4", "F4", "A4"), C, { root: 0, quality: "13sus4", bass: 0 })[0];
    expect(r.shorthand).toBe("Gm9/C");
    expect(r.shorthandAlt).toBe("B♭Δ7/C");
  });
  it("Cm7b5 → E♭m/C", () => {
    const r = readingsFor(m("C2", "Bb3", "Eb4", "Gb4"), C, { root: 0, quality: "m7b5", bass: 0 })[0];
    expect(r.shorthand).toBe("E♭m/C");
  });
});

describe("function table", () => {
  it("B♭/C with home F returns V9sus4 in F first", () => {
    const rs = readingsFor(m("C2", "Bb3", "D4", "F4"), F, { root: 10, quality: "", bass: 0 });
    const fns = homeFunctions(rs, F);
    expect(`${fns[0].label} in ${fns[0].key.tonic}:${fns[0].key.mode}`).toBe("V9sus4 in 5:major");
    expect(fns.length).toBeLessThanOrEqual(6);
  });
  it("ranks dominants, then ii types, then the rest", () => {
    const fns = homeFunctions(detect(m("D2", "C4", "F4", "A4"), C), C);
    expect(fns[0].kind).not.toBe("dominant"); // Dm7 has no dominant reading
    expect(fns[0]).toMatchObject({ label: "ii7", kind: "ii", key: C });
  });
  it("lists iiø in D minor for Em7b5", () => {
    const fns = homeFunctions(detect(m("E2", "D4", "G4", "Bb4"), C), C);
    expect(fns.some((f) => f.label === "iiø7" && f.key.tonic === 2 && f.key.mode === "minor")).toBe(true);
  });
  it("cadences: V goes straight to I, ii goes through V7", () => {
    const [v, ii] = [homeFunctions(detect(m("G2", "F4", "B4", "D5"), C), C)[0], homeFunctions(detect(m("D2", "C4", "F4", "A4"), C), C)[0]];
    expect(cadenceTargets(v).map((t) => [t.root, t.quality.key])).toEqual([[0, "maj7"]]);
    expect(cadenceTargets(ii).map((t) => [t.root, t.quality.key])).toEqual([[7, "7"], [0, "maj7"]]);
  });
});

describe("function picker", () => {
  it.each([
    [{ degree: 2, quality: "m7b5", of: 9 }, "Bø7", "iiø7 of vi"],
    [{ degree: 7, quality: "9sus4", of: 5 }, "C9sus4", "V9sus4 of IV"],
    [{ degree: 1, quality: "7", of: 0 }, "D♭7", "♭II7"],
  ])("%o → %s", (p, sym, label) => {
    expect(pickSymbol(p, C)).toBe(sym);
    expect(pickLabel(p)).toBe(label);
  });
});

describe("deleting any step", () => {
  const s0 = S.newSession(C, "shell7", 4);
  const s = [m("D2", "C4", "F4", "A4"), m("G2", "B3", "F4", "A4")].reduce(
    (s, v) => S.insertAfterCursor(s, S.makeStep(v, undefined, "nudge", C)), s0);
  it("keeps the selection on the same chord when an earlier step goes", () => {
    const d = S.deleteAt(s, 0)!;
    expect(d.cursor).toBe(1);
    expect(d.steps[d.cursor].voicing).toEqual(s.steps[2].voicing);
    expect(d.steps[0].motion).toEqual([0, 0, 0, 0]);
  });
});
