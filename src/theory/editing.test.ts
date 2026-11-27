import { describe, expect, it } from "vitest";
import { Midi as MidiFile } from "@tonejs/midi";
import { Note } from "tonal";
import { spanWarning } from "./hands";
import { searchVoicings } from "./search";
import { parseChord } from "./parse";
import * as R from "./rhythm";
import * as S from "./session";
import { decodeSession, encodeSession } from "./url";
import { sessionToMidi } from "../midi";
import { routeKey } from "../keys";
import type { Key, Voicing } from "./types";

const C: Key = { tonic: 0, mode: "major" };
const m = (...names: string[]): Voicing => names.map((n) => Note.midi(n)!);
const ev = (key: string, shiftKey = false) => ({ key, shiftKey, ctrlKey: false, metaKey: false, inInput: false, repeat: false });

function progression() {
  let s = S.newSession(C, "shell7", 4);
  for (const v of [m("D2", "C4", "F4", "A4"), m("C#2", "B3", "F4", "G#4"), m("C2", "B3", "E4", "G4")])
    s = S.insertAfterCursor(s, S.makeStep(v, S.current(s).voicing, "target", C));
  return s;
}

describe("history editing", () => {
  it("nudging produces a voicing, not a step", () => {
    const s = S.newSession(C, "shell7", 4);
    const v = S.nudgeVoicing(S.current(s).voicing, 3, 2, s.locks);
    expect(v).toEqual({ voicing: m("C2", "B3", "E4", "A4"), voice: 3 });
    expect(s.steps).toHaveLength(1);
  });
  it("respects locks", () => {
    expect(S.nudgeVoicing(m("C2", "B3", "E4", "G4"), 3, 1, { top: true, bass: false })).toBeNull();
  });
  const free = { top: false, bass: false };
  it("swaps voices that cross, and the moved note keeps the selection", () => {
    // Top E4 down past C4 to B3: C4 becomes the top voice.
    expect(S.nudgeVoicing(m("C2", "G3", "C4", "E4"), 3, -5, free)).toEqual({ voicing: m("C2", "G3", "B3", "C4"), voice: 2 });
    // Bass up past the voice above it.
    expect(S.nudgeVoicing(m("C3", "D3", "G3", "B3"), 0, 2, free)).toEqual({ voicing: m("D3", "D3", "G3", "B3"), voice: 0 });
    expect(S.nudgeVoicing(m("C3", "D3", "G3", "B3"), 0, 3, free)).toEqual({ voicing: m("D3", "D#3", "G3", "B3"), voice: 1 });
    // A whole step can pass a voice a half step away.
    expect(S.nudgeVoicing(m("C2", "E4", "F4", "A4"), 1, 2, free)).toEqual({ voicing: m("C2", "F4", "F#4", "A4"), voice: 2 });
  });
  it("doesn't swap at a unison", () => {
    expect(S.nudgeVoicing(m("C2", "E4", "F4", "A4"), 1, 1, free)).toEqual({ voicing: m("C2", "F4", "F4", "A4"), voice: 1 });
    expect(S.nudgeVoicing(m("C2", "E4", "F4", "A4"), 2, -1, free)).toEqual({ voicing: m("C2", "E4", "E4", "A4"), voice: 2 });
  });
  it("can't cross a locked top or bass", () => {
    const lockedTop = { top: true, bass: false };
    expect(S.nudgeVoicing(m("C2", "E4", "G4", "A4"), 2, 2, lockedTop)).toEqual({ voicing: m("C2", "E4", "A4", "A4"), voice: 2 });
    expect(S.nudgeVoicing(m("C2", "E4", "A4", "A4"), 2, 1, lockedTop)).toBeNull();
    expect(S.nudgeVoicing(m("C3", "D3", "G3", "B3"), 1, -2, { top: false, bass: true })).toEqual({ voicing: m("C3", "C3", "G3", "B3"), voice: 1 });
  });
  it("inserts after the selected step without discarding later ones, and recomputes motion", () => {
    let s = S.jump(progression(), 1);
    s = S.insertAfterCursor(s, S.makeStep(m("D2", "C4", "F4", "Bb4"), undefined, "nudge", C));
    expect(s.steps).toHaveLength(5);
    expect(s.cursor).toBe(2);
    expect(s.steps[2].motion).toEqual([0, 0, 0, 1]);
    expect(s.steps[3].motion).toEqual([-1, -1, 0, -2]);
  });
  it("deletes the selected step and relinks motion", () => {
    const s = S.deleteAt(S.jump(progression(), 2), 2)!;
    expect(s.steps).toHaveLength(3);
    expect(s.cursor).toBe(1);
    expect(s.steps[2].motion).toEqual([-2, -1, -1, -2]);
    expect(S.deleteAt(S.newSession(C, "shell7", 4), 0)).toBeNull();
  });
  it("moves a step, relinking motion, and the selection follows it", () => {
    const s = progression(); // Cmaj7 Dm7 C#7 Cmaj7
    const later = S.moveStep(s, 1, 3)!;
    expect(later.steps.map((x) => x.voicing)).toEqual([s.steps[0], s.steps[2], s.steps[3], s.steps[1]].map((x) => x.voicing));
    expect(later.cursor).toBe(3);
    expect(later.steps[1].motion).toEqual([1, 0, 1, 1]);
    expect(later.steps[3].motion).toEqual([2, 1, 1, 2]);
    const earlier = S.moveStep(s, 3, 0)!;
    expect(earlier.steps[0].voicing).toEqual(s.steps[3].voicing);
    expect(earlier.steps[0].motion).toEqual([0, 0, 0, 0]);
    expect(earlier.cursor).toBe(0);
    expect(S.moveStep(s, 1, 1)).toBeNull();
    expect(S.moveStep(s, 0, 4)).toBeNull();
  });
  it("re-reads a pasted step against the current home", () => {
    const st = progression().steps[1];
    const p = S.pasted(st, { tonic: 2, mode: "minor" });
    expect(p.voicing).toEqual(st.voicing);
    expect(p.readings[0].romanInHome).toBe("i7");
  });
  it("cycles keys by fourths from home", () => {
    expect(S.keyCycle(C, "fourths").map((k) => k.tonic)).toEqual([0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7]);
    const r = S.keyCycle(C, "random").map((k) => k.tonic);
    expect(r[0]).toBe(0);
    expect([...r].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it("transposes in the nearest direction", () => {
    const s = S.transpose(progression(), { tonic: 7, mode: "major" });
    expect(s.steps[0].voicing).toEqual(m("G1", "F#3", "B3", "D4"));
    expect(s.steps[1].readings[0].symbol).toBe("Am7");
  });
});

describe("hands", () => {
  it("accepts ordinary voicings", () => {
    expect(spanWarning(m("C2", "B3", "E4", "G4"))).toBeNull();
    expect(spanWarning(m("C2", "G2", "E3", "Bb3", "D4", "G4"))).toBeNull();
  });
  it("warns when the right hand needs a 12th", () => {
    expect(spanWarning(m("C2", "E4", "B5"))).toBe("right hand needs a 12th");
  });
});

describe("search", () => {
  it("offers up to 6 candidates", () => {
    const r = parseChord("Am9");
    if (!r.ok) throw new Error();
    const cs = searchVoicings(m("C2", "B3", "E4", "G4"), { root: r.chord.root, quality: r.chord.quality, bass: r.chord.bass }).candidates;
    expect(cs.length).toBe(6);
  });
});

describe("url", () => {
  it("round-trips a session, keeping typed names", () => {
    let s = progression();
    s = S.insertAfterCursor(s, S.makeStep(m("C2", "Bb3", "D4", "F4"), undefined, "target", C, { hint: { root: 10, quality: "", bass: 0, rootName: "B♭" } }));
    const d = decodeSession(encodeSession(s))!;
    expect(d.steps.map((x) => x.voicing)).toEqual(s.steps.map((x) => x.voicing));
    expect(d.steps.at(-1)!.readings[0].symbol).toBe("B♭/C");
    expect(d.cursor).toBe(s.cursor);
    expect(decodeSession("garbage!")).toBeNull();
  });
  it("round-trips lengths, anticipations and the meter", () => {
    let s = S.setRhythm(progression(), 2, { beats: 1.5, anticipate: 0.25 });
    s = { ...S.setRhythm(s, 3, { beats: 8 }), meter: { num: 6, den: 8 } };
    const d = decodeSession(encodeSession(s))!;
    expect(d.steps.map((x) => [R.beatsOf(x), R.anticipationOf(x)])).toEqual(s.steps.map((x) => [R.beatsOf(x), R.anticipationOf(x)]));
    expect(d.meter).toEqual({ num: 6, den: 8 });
  });
  it("reads version 1 codes at the default length", () => {
    const v1 = btoa(String.fromCharCode(1, 0, 0, 1, 4, 36, 59, 64, 67)).replace(/=+$/, "");
    const d = decodeSession(v1)!;
    expect(d.steps[0].voicing).toEqual(m("C2", "B3", "E4", "G4"));
    expect(R.beatsOf(d.steps[0])).toBe(R.DEFAULT_BEATS);
    expect(d.meter).toEqual(R.DEFAULT_METER);
  });
  it("puts crossed voices from older codes in order", () => {
    const s = S.newSession(C, "shell7", 4);
    const crossed = { ...s, steps: [{ ...s.steps[0], voicing: m("C2", "E4", "B3", "G4") }] };
    expect(decodeSession(encodeSession(crossed))!.steps[0].voicing).toEqual(m("C2", "B3", "E4", "G4"));
  });
});

describe("rhythm", () => {
  it("steps lengths through the choices", () => {
    expect(R.stepBeats(2, 1)).toBe(3);
    expect(R.stepBeats(2, -1)).toBe(1.5);
    expect(R.stepBeats(0.5, -1)).toBe(0.5);
    expect(R.stepBeats(8, 1)).toBe(8);
  });
  it("lays out onsets, pulling anticipated steps early", () => {
    const t = R.timeline([{ beats: 4 }, { beats: 2, anticipate: 0.5 }, { beats: 2 }, { beats: 4, anticipate: 0.25 }]);
    expect(t.downbeats).toEqual([0, 4, 6, 8]);
    expect(t.onsets).toEqual([0, 3.5, 6, 7.75]);
    expect(t.length).toBe(12);
    expect(t.pickup).toBe(0);
  });
  it("leaves the step before an anticipation at least a 16th, and picks up on repeats", () => {
    const t = R.timeline([{ beats: 2, anticipate: 0.5 }, { beats: 0.5 }, { beats: 0.5, anticipate: 0.5 }]);
    expect(t.onsets).toEqual([0, 2, 2.25]);
    expect(t.pickup).toBe(0.25);
    expect(R.timeline([{}, {}]).length).toBe(2 * R.DEFAULT_BEATS);
  });
  it("names positions in the meter's own unit", () => {
    const four = { num: 4, den: 4 } as const;
    expect(R.position(0, four)).toBe("1.1");
    expect(R.position(5.5, four)).toBe("2.2&");
    expect(R.position(4.5, { num: 6, den: 8 })).toBe("2.4");
    expect(R.beatsText(1.5)).toBe("1½");
    expect(R.beatsText(0.5)).toBe("½");
  });
  it("clicks each beat of the meter, accenting bar starts", () => {
    const at = (cs: { at: number; accent: boolean }[]) => cs.map((c) => (c.accent ? `${c.at}!` : `${c.at}`)).join(" ");
    expect(at(R.clicks(6, { num: 4, den: 4 }))).toBe("0! 1 2 3 4! 5");
    expect(at(R.clicks(7, { num: 3, den: 4 }))).toBe("0! 1 2 3! 4 5 6!");
    expect(at(R.clicks(6, { num: 6, den: 8 }))).toBe("0! 1.5 3! 4.5");
    expect(at(R.clicks(4, { num: 12, den: 8 }))).toBe("0! 1.5 3");
    expect(R.clicks(5.5, { num: 4, den: 4 })).toHaveLength(6);
  });
  it("new steps take the selected step's length; replacing keeps the rhythm", () => {
    let s = S.setRhythm(S.newSession(C, "shell7", 4), 0, { beats: 4, anticipate: 0.5 });
    s = S.insertAfterCursor(s, S.makeStep(m("D2", "C4", "F4", "A4"), undefined, "target", C));
    expect(s.steps[1].beats).toBe(4);
    expect(s.steps[1].anticipate).toBeUndefined();
    s = S.setRhythm(s, 1, { beats: 1, anticipate: 0.25 });
    s = S.replaceAtCursor(s, S.makeStep(m("G2", "B3", "F4", "A4"), undefined, "nudge", C));
    expect([s.steps[1].beats, s.steps[1].anticipate]).toEqual([1, 0.25]);
    expect(S.pasted(s.steps[1], C).anticipate).toBe(0.25);
    // A replacement that says nothing about rhythm (even explicitly) keeps it.
    const blank = S.makeStep(m("G2", "B3", "F4", "G4"), undefined, "nudge", C, { beats: undefined, anticipate: undefined });
    expect([S.replaceAtCursor(s, blank).steps[1].beats, S.replaceAtCursor(s, blank).steps[1].anticipate]).toEqual([1, 0.25]);
  });
});

describe("midi", () => {
  it("writes each step's length and ties held voices with legato", () => {
    const s = progression(); // four steps at the default length
    const tied = new MidiFile(sessionToMidi(s, 80, true));
    const loose = new MidiFile(sessionToMidi(s, 80, false));
    expect(loose.tracks[0].notes).toHaveLength(16);
    expect(tied.tracks[0].notes.length).toBeLessThan(16);
    expect(loose.duration).toBeCloseTo((4 * R.DEFAULT_BEATS * 60) / 80, 2);
  });
  it("starts anticipated steps early and writes the meter", () => {
    let s = progression(); // Cmaj7 Dm7 C#7 Cmaj7; F4 is held from Dm7 into C#7
    s = S.setRhythm(s, 0, { beats: 4 });
    s = S.setRhythm(s, 1, { beats: 3 });
    s = S.setRhythm(s, 2, { beats: 2, anticipate: 0.5 });
    s = { ...s, meter: { num: 3, den: 4 } };
    const f = new MidiFile(sessionToMidi(s, 60, false));
    const starts = [...new Set(f.tracks[0].notes.map((n) => n.time))].sort((a, b) => a - b);
    expect(starts).toEqual([0, 4, 6.5, 9]);
    expect(f.duration).toBeCloseTo(11, 2);
    expect(f.header.timeSignatures[0].timeSignature).toEqual([3, 4]);
    // With legato, the held F4 is one note from Dm7 through the pushed C#7.
    const f4 = new MidiFile(sessionToMidi(s, 60, true)).tracks[0].notes.filter((n) => n.midi === Note.midi("F4"));
    expect(f4.map((n) => [n.time, n.duration])).toEqual([[4, 5]]);
  });
});

describe("keys", () => {
  it("Enter adds, Shift+Enter replaces, Delete deletes in nudge mode", () => {
    const ctx = { mode: "nudge" as const, hasCandidates: false, helpOpen: false };
    expect(routeKey(ev("Enter"), ctx)).toEqual({ type: "addDraft" });
    expect(routeKey(ev("Enter", true), ctx)).toEqual({ type: "replaceStep" });
    expect(routeKey(ev("Delete"), ctx)).toEqual({ type: "deleteStep" });
    expect(routeKey(ev(" "), ctx)).toEqual({ type: "replay" });
    expect(routeKey(ev(" ", true), ctx)).toEqual({ type: "hearInContext" });
  });
  it("copy, paste, duplicate and move-step keys work in nudge mode only", () => {
    const ctx = { mode: "nudge" as const, hasCandidates: false, helpOpen: false };
    const mod = (key: string, shiftKey = false) => ({ ...ev(key, shiftKey), ctrlKey: true });
    expect(routeKey(mod("c"), ctx)).toEqual({ type: "copy" });
    expect(routeKey(mod("v"), ctx)).toEqual({ type: "paste", voiceLed: false });
    expect(routeKey(mod("V", true), ctx)).toEqual({ type: "paste", voiceLed: true });
    expect(routeKey(mod("d"), ctx)).toEqual({ type: "duplicate" });
    expect(routeKey({ ...ev("ArrowLeft"), altKey: true }, ctx)).toEqual({ type: "moveStep", delta: -1 });
    expect(routeKey(ev("ArrowRight"), ctx)).toEqual({ type: "stepBy", delta: 1 });
    expect(routeKey(mod("v"), { ...ctx, mode: "next" })).toBeNull();
    expect(routeKey(ev("m"), ctx)).toEqual({ type: "metronome" });
  });
  it("number keys pick candidates in next-chord mode", () => {
    expect(routeKey(ev("4"), { mode: "next", hasCandidates: true, helpOpen: false })).toEqual({ type: "pickCandidate", index: 3 });
  });
});

describe("ear tuning", () => {
  it("changes the live config, reports changes as code, and resets", async () => {
    const { CONTROLS, setValue, resetAll, asCode, isChanged } = await import("../tuning");
    const { WEIGHTS } = await import("./search");
    const reg = CONTROLS.find((x) => x.id === "Cost.register")!;
    setValue(reg, 3);
    expect(WEIGHTS.register).toBe(3);
    expect(asCode()).toContain("register: 3,");
    resetAll();
    expect(WEIGHTS.register).toBe(1);
    expect(CONTROLS.some(isChanged)).toBe(false);
  });
});
