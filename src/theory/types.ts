// Core data model (see spec, "Data model"). Pitches are MIDI numbers, pitch
// classes are 0–11; note names are spelled only at display time.

export type Midi = number; // 21..108, MIDI 60 = C4
export type PC = number; // 0..11

export type Mode = "major" | "minor";
export type Key = { tonic: PC; mode: Mode };

export type Voicing = Midi[]; // index 0 = bass, 3–6 voices

export type ChordReading = {
  symbol: string; // "C9sus4"
  root: PC;
  quality: string; // key into the quality table
  bass: PC;
  degrees: string[]; // per voice: "R", "4", "♭7", "9"
  omitted: string[]; // tones left out: ["5"]
  rootless?: boolean;
  rootName?: string; // spelling override when the user typed the root
  shorthand?: string; // slash-chord shorthand: "Gm7/C"
  shorthandAlt?: string; // a second one with another root: "B♭/C"
  romanInHome?: string; // "I9sus4", "♭VI", or "—"
};

export type Smoothness = "smooth" | "leap" | "jump";

export type VoiceLeadCost = {
  total: number;
  motion: number;
  leap: number;
  mud: number;
  register: number;
  doublings: number;
};

// What the user asked for, kept so the typed name survives reinterpretation.
export type ChordHint = { root: PC; quality: string; bass: PC; rootName?: string };

export type Step = {
  voicing: Voicing;
  readings: ChordReading[]; // best first, max 4
  source: "start" | "nudge" | "target" | "cadence";
  motion: number[]; // per-voice semitone delta from previous step
  cost?: VoiceLeadCost;
  hint?: ChordHint;
  beats?: number; // length in quarter-note beats; unset takes the step it's placed after
  anticipate?: number; // beats early (0.5 = 8th, 0.25 = 16th), tied over
};

export type Locks = { top: boolean; bass: boolean };

export type Meter = { num: number; den: 4 | 8 }; // display and MIDI only

export type Session = {
  home: Key;
  steps: Step[];
  cursor: number;
  locks: Locks;
  meter: Meter;
};

export type StartType = "shell7" | "triad";

export type Settings = {
  timbre: "piano" | "pad";
  legato: boolean;
  droneOn: boolean;
  droneVolume: number;
  tempo: number;
  loop: boolean;
  metronome: boolean;
  keyOrder: "fourths" | "chromatic" | "random";
};

export const pc = (m: number): PC => ((m % 12) + 12) % 12;
