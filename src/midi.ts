// MIDI export: each step lasts its own number of beats, anticipated steps
// start early, and with legato, held voices tie across steps.

import { Midi } from "@tonejs/midi";
import { timeline } from "./theory/rhythm";
import type { Session } from "./theory/types";

export function sessionToMidi(s: Session, tempo: number, legato: boolean): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(tempo);
  midi.header.timeSignatures.push({ ticks: 0, timeSignature: [s.meter.num, s.meter.den] });
  midi.header.update();
  const track = midi.addTrack();
  track.name = "Voice-leading";
  const spb = 60 / tempo;
  const t = timeline(s.steps);
  const open = new Map<number, { midi: number; time: number; duration: number }>(); // voice -> note
  const flush = (voice: number) => {
    const n = open.get(voice);
    if (n) track.addNote({ ...n, velocity: 0.7 });
    open.delete(voice);
  };
  s.steps.forEach((st, i) => {
    const start = t.onsets[i] * spb;
    const end = (t.onsets[i + 1] ?? t.length) * spb;
    for (const voice of [...open.keys()]) if (voice >= st.voicing.length) flush(voice);
    st.voicing.forEach((m, voice) => {
      const n = open.get(voice);
      if (legato && n && n.midi === m) n.duration = end - n.time;
      else {
        flush(voice);
        open.set(voice, { midi: m, time: start, duration: end - start });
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
