// MIDI export: one bar per step; with legato, held voices tie across bars.

import { Midi } from "@tonejs/midi";
import type { Session } from "./theory/types";

export function sessionToMidi(s: Session, tempo: number, legato: boolean): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(tempo);
  const track = midi.addTrack();
  track.name = "Voice-leading";
  const bar = (4 * 60) / tempo;
  const open = new Map<number, { midi: number; time: number; duration: number }>(); // voice -> note
  const flush = (voice: number) => {
    const n = open.get(voice);
    if (n) track.addNote({ ...n, velocity: 0.7 });
    open.delete(voice);
  };
  s.steps.forEach((st, i) => {
    const time = i * bar;
    for (const voice of [...open.keys()]) if (voice >= st.voicing.length) flush(voice);
    st.voicing.forEach((m, voice) => {
      const n = open.get(voice);
      if (legato && n && n.midi === m) n.duration += bar;
      else {
        flush(voice);
        open.set(voice, { midi: m, time, duration: bar });
      }
    });
  });
  for (const voice of [...open.keys()]) flush(voice);
  return midi.toArray();
}

export function downloadMidi(s: Session, tempo: number, legato: boolean) {
  const blob = new Blob([sessionToMidi(s, tempo, legato) as BlobPart], { type: "audio/midi" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "voice-leading.mid";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
