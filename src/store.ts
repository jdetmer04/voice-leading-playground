// UI state and actions. Actions call the audio engine directly; components
// only re-render the readout afterward.

import { create } from "zustand";
import * as audio from "./audio/engine";
import { downloadMidi } from "./midi";
import { type Candidate, WEIGHTS, searchVoicings } from "./theory/search";
import { HANDS } from "./theory/hands";
import { type HomeFunction, cadenceTargets } from "./theory/functions";
import { type Pick, pickSymbol } from "./theory/picker";
import { parseChord } from "./theory/parse";
import { quality } from "./theory/qualities";
import { keyName, spellInKey } from "./theory/spell";
import * as R from "./theory/rhythm";
import * as S from "./theory/session";
import { decodeSession, encodeSession } from "./theory/url";
import { type Control, loadTuning, resetAll, setValue } from "./tuning";
import type { ChordHint, Key, Meter, Session, Settings, StartType, Step, Voicing } from "./theory/types";

export type Mode = "nudge" | "next";

type NextState = {
  text: string;
  error: string | null;
  note: string | null; // lock conflicts and the like
  candidates: Candidate[];
  index: number;
  hint: ChordHint | null;
  symbol: string;
};

// What progression playback is showing: a (possibly transposed) session and its step.
type Playback = { session: Session; step: number; keyLabel: string | null };

// Undo/redo restore whole snapshots, since steps can be inserted and deleted.
type Snapshot = { session: Session; draft: Step | null };

type State = {
  session: Session;
  draft: Step | null; // edits to the selected step not yet added to the history
  clipboard: Step | null; // a copied step (in-app, not the system clipboard)
  past: Snapshot[];
  future: Snapshot[];
  startType: StartType;
  settings: Settings;
  mode: Mode;
  selected: number;
  next: NextState;
  started: boolean;
  loading: boolean;
  helpOpen: boolean;
  pendingHome: Key | null;
  message: string | null; // one-line inline notice in the hint bar
  flash: { seq: number; voices: number[] };
  playback: Playback | null;
  pick: Pick;
  panel: "share" | "tune" | null; // the one floating panel open under the top bar
  tuneSeq: number; // bumps when a tuning value changes, so views re-read them
  shareError: string | null;
};

// The chord input registers itself so key handlers can focus it in the same
// event; focusing from a render effect drops keys typed right after N.
let focusChordInput: (() => void) | null = null;
export const registerChordInput = (f: (() => void) | null) => {
  focusChordInput = f;
};
let focusPicker: (() => void) | null = null;
export const registerPicker = (f: (() => void) | null) => {
  focusPicker = f;
};

const SETTINGS_KEY = "vlp.settings";
const DEFAULT_SETTINGS: Settings = { timbre: "piano", legato: true, droneOn: false, droneVolume: 0.3, tempo: 80, loop: true, metronome: false, keyOrder: "fourths" };
const UNDO_LIMIT = 200;
const AUDITION_GAP = 0.75; // seconds between chords when auditioning a move

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* settings just won't persist */
  }
}

const EMPTY_NEXT: NextState = { text: "", error: null, note: null, candidates: [], index: 0, hint: null, symbol: "" };
const HOME: Key = { tonic: 0, mode: "major" };

const fromHash = () => (location.hash.length > 1 ? decodeSession(location.hash.slice(1)) : null);

export const useStore = create<State>(() => ({
  session: fromHash() ?? S.newSession(HOME, "shell7", 4),
  draft: null,
  clipboard: null,
  past: [],
  future: [],
  startType: "shell7",
  settings: loadSettings(),
  mode: "nudge",
  selected: 1,
  next: EMPTY_NEXT,
  started: false,
  loading: false,
  helpOpen: false,
  pendingHome: null,
  message: null,
  flash: { seq: 0, voices: [] },
  playback: null,
  pick: { degree: 2, quality: "m7", of: 0 },
  panel: null,
  tuneSeq: 0,
  shareError: null,
}));

// Share codes: the URL-hash encoding with a recognizable prefix.
const CODE_PREFIX = "VLP1-";
export const shareCode = (s: Session) => CODE_PREFIX + encodeSession(s);
function readCode(text: string): Session | null {
  const t = text.trim();
  const body = t.includes("#") ? t.slice(t.lastIndexOf("#") + 1) : t.startsWith(CODE_PREFIX) ? t.slice(CODE_PREFIX.length) : t;
  return decodeSession(body.replace(/\s+/g, ""));
}

loadTuning();

const get = useStore.getState;
const set = useStore.setState;

// Read the symbol in the Next chord box and voice it from the working chord.
// Returns whether candidates are showing.
function runSearch(index: number): boolean {
  const { next, session } = get();
  const r = parseChord(next.text);
  if (!r.ok) {
    set({ next: { ...EMPTY_NEXT, text: next.text, error: r.error } });
    return false;
  }
  const c = r.chord;
  const res = searchVoicings(working(), { root: c.root, quality: c.quality, bass: c.bass }, session.locks);
  const symbol = c.rootName + c.quality.display + (c.bassName ? "/" + c.bassName : "");
  let note: string | null = null;
  if (res.lockConflict) {
    const name = spellInKey(res.lockConflict.pc, session.home);
    note = `${res.lockConflict.voice === "melody" ? "Melody" : "Bass"} note ${name} doesn't fit ${symbol} — showing unlocked voicings`;
  }
  if (!res.candidates.length) {
    set({ next: { ...EMPTY_NEXT, text: next.text, error: "No voicing found in range — try adding a voice" } });
    return false;
  }
  const hint: ChordHint = { root: c.root, quality: c.quality.key, bass: c.bass, rootName: c.rootName };
  set({ mode: "next", next: { text: next.text, error: null, note, candidates: res.candidates, index: Math.min(index, res.candidates.length - 1), hint, symbol } });
  return true;
}

// --- Derived views (also used by components) ---

export function viewSession(st: State): Session {
  return st.playback ? { ...st.playback.session, cursor: st.playback.step } : st.session;
}
// The step the readout shows: the draft while editing, else the selected step.
export function workingStep(st: State): Step {
  return st.playback ? st.playback.session.steps[st.playback.step] : (st.draft ?? S.current(st.session));
}
// What the working step's motion is measured from.
export function previousStep(st: State): Step | undefined {
  if (st.playback) return st.playback.session.steps[st.playback.step - 1];
  return st.draft ? S.current(st.session) : S.previous(st.session);
}

const working = () => workingStep(get()).voicing;
const legato = () => get().settings.legato;

function flash(voices: number[]) {
  set((s) => ({ flash: { seq: s.flash.seq + 1, voices } }));
}

function changed(a: Voicing, b: Voicing) {
  return b.map((m, i) => (m !== a[i] ? i : -1)).filter((i) => i >= 0);
}

function snapshot() {
  const { session, draft, past } = get();
  set({ past: [...past.slice(-UNDO_LIMIT + 1), { session, draft }], future: [] });
}

function makeDraft(v: Voicing): Step | null {
  const { session } = get();
  const base = S.current(session);
  if (v.length === base.voicing.length && v.every((m, i) => m === base.voicing[i])) return null;
  return S.makeStep(v, base.voicing, "nudge", session.home);
}

// Apply a change: stop playback, record undo (unless it's only navigation),
// sound the new working chord fresh.
function apply(session: Session, draft: Step | null, opts: { sound?: boolean; message?: string | null; undoable?: boolean } = {}) {
  stopPlayback();
  const before = working();
  if (opts.undoable !== false) snapshot();
  audio.allNotesOff();
  set({ session, draft, message: opts.message ?? null });
  const v = working();
  set((s) => ({ selected: Math.min(s.selected, v.length - 1) }));
  if (opts.sound !== false) audio.play(v, false);
  flash(changed(before, v));
}

function stopPlayback() {
  if (!get().playback) return;
  audio.allNotesOff();
  set({ playback: null });
}

function restore(snap: Snapshot) {
  set({ mode: "nudge", next: EMPTY_NEXT });
  apply(snap.session, snap.draft, { undoable: false });
}

// Cadence previews are auditions: evenly spaced at the default length.
const cadenceTiming = (n: number) => audio.evenly(n, (R.DEFAULT_BEATS * 60) / get().settings.tempo);
// Progression playback follows each step's length and anticipation. The
// metronome's bars restart with each pass (and each key in All 12 keys).
function rhythmTiming(steps: Step[], meter: Meter, passes = 1): audio.Timing {
  const t = R.timeline(steps);
  const spb = 60 / get().settings.tempo;
  const one = R.clicks(t.length / passes, meter);
  const clicks = Array.from({ length: passes }, (_, k) => one.map((c) => ({ at: (k * t.length) / passes + c.at, accent: c.accent }))).flat();
  return { onsets: t.onsets.map((b) => b * spb), length: t.length * spb, pickup: t.pickup * spb, clicks: clicks.map((c) => ({ ...c, at: c.at * spb })) };
}

export const actions = {
  async start() {
    if (get().started || get().loading) return;
    set({ loading: true });
    try {
      await audio.init();
      audio.setTimbre(get().settings.timbre);
      audio.setMetronome(get().settings.metronome);
      set({ started: true, loading: false });
      audio.play(working(), false);
    } catch (e) {
      set({ loading: false, message: `Sound failed to start: ${(e as Error).message}` });
    }
  },

  select(voice: number) {
    if (voice >= working().length) return;
    set({ selected: voice, message: null });
  },

  // Nudges edit the draft; nothing enters the history until it is added.
  nudge(delta: number, voice = get().selected) {
    stopPlayback();
    const { session } = get();
    const v = working();
    if (voice >= v.length) return;
    const moved = S.nudgeVoicing(v, voice, delta, session.locks);
    if (!moved) {
      const top = v.length - 1;
      const locked = (voice === 0 && session.locks.bass) || (voice === top && session.locks.top);
      const edge = v[voice] + delta < 21 || v[voice] + delta > 108;
      const blocker = delta > 0 ? "top" : "bass";
      set({
        message: locked ? `Voice ${voice + 1} is locked — press ${voice === 0 ? "B" : "L"} to unlock`
          : edge ? "That's the edge of the keyboard"
          : `Can't cross the locked ${blocker} — press ${blocker === "top" ? "L" : "B"} to unlock`,
      });
      return;
    }
    // The selection follows the moved note into its new slot.
    const next = moved.voicing;
    snapshot();
    set({ draft: makeDraft(next), selected: moved.voice, message: null });
    audio.play(next, legato());
    flash(changed(v, next));
  },

  addDraft() {
    const { draft, session } = get();
    if (!draft) return;
    apply(S.insertAfterCursor(session, draft), null, { sound: false, message: `Added as step ${session.cursor + 2}` });
  },
  replaceWithDraft() {
    const { draft, session } = get();
    if (!draft) return;
    const step = S.makeStep(draft.voicing, S.previous(session)?.voicing, S.current(session).source === "start" ? "start" : "nudge", session.home);
    apply(S.replaceAtCursor(session, step), null, { sound: false, message: `Replaced step ${session.cursor + 1}` });
  },
  discardDraft() {
    if (!get().draft) return;
    apply(get().session, null);
  },
  deleteStep(i = get().session.cursor) {
    const { session, draft } = get();
    const next = S.deleteAt(session, i);
    if (!next) {
      set({ message: "The only step can't be deleted — use Clear to start over" });
      return;
    }
    // Deleting the step a draft was made from drops the draft too.
    apply(next, i === session.cursor ? null : draft, { message: `Deleted step ${i + 1}` });
  },

  // --- Reordering and copy/paste. These refuse while a draft is open, so
  // an unsaved edit is never dropped or left pointing at the wrong step. ---
  blockedByDraft(what: string): boolean {
    if (!get().draft) return false;
    set({ message: `Add (Enter) or discard (Esc) the edit before ${what}` });
    return true;
  },
  moveStep(from: number, to: number) {
    if (actions.blockedByDraft("moving steps")) return;
    const next = S.moveStep(get().session, from, to);
    if (next) apply(next, null, { message: `Moved step ${from + 1} to ${to + 1}` });
  },
  moveSelected(delta: number) {
    const { cursor } = get().session;
    actions.moveStep(cursor, cursor + delta);
  },
  // Copies what the readout shows: the draft while editing, else the selected step.
  copyStep() {
    const step = workingStep(get());
    set({ clipboard: step, message: `Copied ${step.readings[0]?.symbol ?? "the chord"} — Ctrl+V pastes it, Ctrl+Shift+V voice-leads it` });
  },
  // Exact paste: the same notes, after the selected step.
  pasteStep() {
    const { clipboard, session } = get();
    if (!clipboard) return set({ message: "Nothing copied yet — Ctrl+C copies the selected step" });
    if (actions.blockedByDraft("pasting")) return;
    apply(S.insertAfterCursor(session, S.pasted(clipboard, session.home)), null, { message: `Pasted as step ${session.cursor + 2}` });
  },
  // Voice-led paste: the same chord, voiced smoothly from the selected step.
  pasteVoiceLed() {
    const { clipboard, session } = get();
    if (!clipboard) return set({ message: "Nothing copied yet — Ctrl+C copies the selected step" });
    if (actions.blockedByDraft("pasting")) return;
    const r = clipboard.readings[0];
    const hint: ChordHint | undefined = clipboard.hint ?? (r && { root: r.root, quality: r.quality, bass: r.bass, rootName: r.rootName });
    const q = hint && quality(hint.quality);
    const from = S.current(session).voicing;
    const c = q && searchVoicings(from, { root: hint.root, quality: q, bass: hint.bass }, session.locks).candidates[0];
    if (!c) return set({ message: "Couldn't voice-lead that chord — Ctrl+V pastes the exact notes" });
    const step = S.makeStep(c.voicing, from, "target", session.home, { cost: c.cost, hint });
    apply(S.insertAfterCursor(session, step), null, { sound: false, message: `Pasted ${step.readings[0]?.symbol ?? ""}, voice-led, as step ${session.cursor + 2}` });
    audio.playTransition(from, c.voicing, legato());
  },
  duplicateStep() {
    if (actions.blockedByDraft("duplicating")) return;
    const { session } = get();
    apply(S.insertAfterCursor(session, S.pasted(S.current(session), session.home)), null, { message: `Duplicated as step ${session.cursor + 2}` });
  },

  // --- Rhythm: length and anticipation of the selected step; the meter is display-only ---
  setBeats(beats: number) {
    const { session, draft } = get();
    if (beats === R.beatsOf(S.current(session))) return;
    apply(S.setRhythm(session, session.cursor, { beats }), draft, { sound: false, message: `Step ${session.cursor + 1} lasts ${R.beatsText(beats)} beat${beats === 1 ? "" : "s"}` });
  },
  stepBeats(delta: 1 | -1) {
    const b = R.beatsOf(S.current(get().session));
    const next = R.stepBeats(b, delta);
    if (next === b) return set({ message: delta > 0 ? `${R.beatsText(b)} beats is the longest` : "Half a beat is the shortest" });
    actions.setBeats(next);
  },
  setAnticipation(a: number) {
    const { session, draft } = get();
    const anticipate = a || undefined;
    if (anticipate === S.current(session).anticipate) return;
    const where = session.cursor === 0 ? " (heard when the progression loops)" : "";
    apply(S.setRhythm(session, session.cursor, { anticipate }), draft, {
      sound: false,
      message: anticipate ? `Step ${session.cursor + 1} pushed an ${R.anticipationName(a)} early${where}` : `Step ${session.cursor + 1} on the beat`,
    });
  },
  cycleAnticipation() {
    actions.setAnticipation(R.nextAnticipation(R.anticipationOf(S.current(get().session))));
  },
  setMeter(meter: Meter) {
    apply({ ...get().session, meter }, get().draft, { sound: false });
  },

  // Esc in nudge mode: stop playback, else drop unsaved edits.
  escape() {
    if (get().panel) return actions.togglePanel(null);
    if (get().playback) return actions.togglePlay();
    actions.discardDraft();
  },

  replay() {
    stopPlayback();
    const st = get();
    const prev = previousStep(st);
    const cur = workingStep(st);
    if (prev) audio.playTransition(prev.voicing, cur.voicing, legato());
    else audio.play(cur.voicing, false);
    flash(prev ? changed(prev.voicing, cur.voicing) : []);
  },

  // Hear the selected step in place: the step before it, the working chord
  // (the draft, if editing), then the step after it.
  hearInContext() {
    stopPlayback();
    const { session } = get();
    const around = [session.steps[session.cursor - 1]?.voicing, working(), session.steps[session.cursor + 1]?.voicing];
    const seq = around.filter((v): v is Voicing => !!v);
    audio.playSequence(seq, { ...audio.evenly(seq.length, AUDITION_GAP), legato: legato(), loop: false, holdLast: true });
  },

  undo() {
    const { past, future, session, draft } = get();
    const snap = past.at(-1);
    if (!snap) return;
    set({ past: past.slice(0, -1), future: [...future, { session, draft }] });
    restore(snap);
  },
  redo() {
    const { past, future, session, draft } = get();
    const snap = future.at(-1);
    if (!snap) return;
    set({ future: future.slice(0, -1), past: [...past, { session, draft }] });
    restore(snap);
  },

  // Selecting a step drops unsaved edits (undo brings them back).
  jump(i: number) {
    const { session, draft } = get();
    const target = Math.max(0, Math.min(session.steps.length - 1, i));
    if (target === session.cursor && !draft) {
      stopPlayback();
      audio.play(working(), false);
      return;
    }
    // Only dropping a draft is worth an undo step; moving the selection isn't.
    apply(S.jump(session, target), null, { undoable: !!draft });
  },
  stepBy(delta: number) {
    actions.jump(get().session.cursor + delta);
  },

  clear() {
    const { session, startType } = get();
    actions.cancelNext();
    apply(S.newSession(session.home, startType, working().length, session.locks, session.meter), null);
  },

  toggleLock(which: "top" | "bass") {
    const s = get().session;
    set({ session: { ...s, locks: { ...s.locks, [which]: !s.locks[which] } }, message: null });
  },

  // With a single step these reshape the start chord; later they edit the draft.
  changeVoices(delta: 1 | -1) {
    const { session, startType } = get();
    const n = working().length + delta;
    if (session.steps.length === 1 && !get().draft) {
      if (n >= S.MIN_VOICES && n <= S.MAX_VOICES) apply(S.newSession(session.home, startType, n, session.locks, session.meter), null);
      return;
    }
    const v = S.changeVoiceCount(working(), delta);
    if (v) apply(session, makeDraft(v));
  },

  setStartType(t: StartType) {
    const { session } = get();
    set({ startType: t });
    const n = working().length;
    if (session.steps.length === 1 && !get().draft) apply(S.newSession(session.home, t, n, session.locks, session.meter), null);
    else apply(session, makeDraft(S.startVoicing(session.home, t, n)));
  },

  requestHome(k: Key) {
    const { session, startType } = get();
    if (k.tonic === session.home.tonic && k.mode === session.home.mode) return;
    if (session.steps.length === 1 && !get().draft) apply(S.newSession(k, startType, working().length, session.locks, session.meter), null);
    else set({ pendingHome: k });
  },
  resolveHome(how: "transpose" | "reinterpret" | "cancel") {
    const k = get().pendingHome;
    set({ pendingHome: null });
    if (!k || how === "cancel") return;
    const s = get().session;
    if (how === "transpose") apply(S.transpose(s, k), null);
    else apply(S.reinterpret(s, k), null, { message: `Same notes, now heard in ${keyName(k)}` });
  },

  transposeTo(tonic: number) {
    const s = get().session;
    if (tonic === s.home.tonic) return;
    const k: Key = { tonic, mode: s.home.mode };
    apply(S.transpose(s, k), null, { message: `Transposed to ${keyName(k)}` });
  },

  setSettings(p: Partial<Settings>) {
    const settings = { ...get().settings, ...p };
    // Before set(): the free-running metronome starts from a store subscription
    // and must not schedule its first click while still switched off.
    if (p.metronome !== undefined) audio.setMetronome(p.metronome);
    set({ settings });
    saveSettings(settings);
    if (p.timbre) audio.setTimbre(p.timbre);
  },

  toggleHelp() {
    set((s) => ({ helpOpen: !s.helpOpen }));
  },

  // --- Progression playback ---
  togglePlay() {
    if (get().playback) return stopPlayback();
    actions.cancelNext();
    const { session, settings } = get();
    set({ playback: { session, step: 0, keyLabel: null }, message: null });
    audio.playSequence(session.steps.map((s) => s.voicing), {
      ...rhythmTiming(session.steps, session.meter),
      legato: settings.legato,
      loop: settings.loop,
      onStep: (i) => set((st) => (st.playback ? { playback: { ...st.playback, step: i } } : {})),
      onEnd: () => set({ playback: null }),
    });
  },
  playAllKeys() {
    if (get().playback) stopPlayback();
    actions.cancelNext();
    const { session, settings } = get();
    const keys = S.keyCycle(session.home, settings.keyOrder);
    // Each key is transposed from the original so the register never drifts.
    const sessions = keys.map((k) => S.transpose(session, k));
    const n = session.steps.length;
    const flat = sessions.flatMap((s) => s.steps.map((st) => st.voicing));
    const fresh = new Set(sessions.map((_, i) => i * n));
    const show = (i: number) => ({ session: sessions[Math.floor(i / n)], step: i % n, keyLabel: keyName(keys[Math.floor(i / n)]) });
    set({ playback: show(0), message: null });
    audio.playSequence(flat, {
      ...rhythmTiming(sessions.flatMap((s) => s.steps), session.meter, sessions.length),
      legato: settings.legato,
      loop: settings.loop,
      fresh,
      onStep: (i) => set((st) => (st.playback ? { playback: show(i) } : {})),
      onEnd: () => set({ playback: null }),
    });
  },

  exportMidi() {
    const { session, settings } = get();
    downloadMidi(session, settings.tempo, settings.legato);
    set({ message: "Saved voice-leading.mid" });
  },
  togglePanel(panel: State["panel"]) {
    set((s) => ({ panel: s.panel === panel ? null : panel, shareError: null }));
  },
  async copyCode() {
    try {
      await navigator.clipboard.writeText(shareCode(get().session));
      set({ message: "Code copied — paste it into Load on any copy of the app" });
    } catch {
      set({ message: "Couldn't reach the clipboard — select the code and copy it" });
    }
  },
  loadCode(text: string) {
    const s = readCode(text);
    if (!s) {
      set({ shareError: "That code didn't read — paste the whole thing, starting with VLP1-" });
      return;
    }
    actions.cancelNext();
    apply(s, null, { message: `Loaded ${s.steps.length} step${s.steps.length > 1 ? "s" : ""} in ${keyName(s.home)}` });
    set({ panel: null, shareError: null });
  },

  // --- Ear tuning: values change in place; showing candidates re-rank silently ---
  setTuning(x: Control, v: number) {
    setValue(x, v);
    actions.afterTuning();
  },
  resetTuning() {
    resetAll();
    actions.afterTuning();
  },
  afterTuning() {
    set((s) => ({ tuneSeq: s.tuneSeq + 1 }));
    if (get().next.candidates.length) runSearch(get().next.index);
  },

  // --- Home panel ---
  toggleMetronome() {
    const on = !get().settings.metronome;
    actions.setSettings({ metronome: on });
    set({ message: on ? "Metronome on — Play (P) restarts it from the top of the progression" : "Metronome off" });
  },
  toggleDrone() {
    actions.setSettings({ droneOn: !get().settings.droneOn });
  },
  // The cadence a commit would append, voice-led by the same search.
  cadenceFor(f: HomeFunction): Step[] {
    const { session } = get();
    let from = working();
    const steps: Step[] = [];
    for (const t of cadenceTargets(f)) {
      const c = searchVoicings(from, t, session.locks).candidates[0];
      if (!c) break;
      steps.push(S.makeStep(c.voicing, from, "cadence", session.home, { cost: c.cost, hint: t.hint }));
      from = c.voicing;
    }
    return steps;
  },
  previewCadence(f: HomeFunction) {
    stopPlayback();
    const steps = actions.cadenceFor(f);
    audio.playSequence([working(), ...steps.map((s) => s.voicing)], {
      ...cadenceTiming(steps.length + 1),
      legato: legato(),
      loop: false,
      holdLast: true,
    });
  },
  // One undo step removes the whole cadence (and the draft it started from).
  commitCadence(f: HomeFunction) {
    const { draft } = get();
    const steps = actions.cadenceFor(f);
    if (!steps.length) return;
    const start = working();
    let s = get().session;
    if (draft) s = S.insertAfterCursor(s, draft);
    for (const st of steps) s = S.insertAfterCursor(s, st);
    actions.cancelNext();
    apply(s, null, { sound: false, message: `Cadence into ${keyName(f.key)} added — home is still ${keyName(s.home)}` });
    audio.playSequence([start, ...steps.map((x) => x.voicing)], {
      ...cadenceTiming(steps.length + 1),
      legato: legato(),
      loop: false,
      holdLast: true,
    });
  },

  // --- Function picker: fills the input with the symbol and voices it ---
  setPick(p: Partial<Pick>) {
    const pick = { ...get().pick, ...p };
    set({ pick });
    actions.setNextText(pickSymbol(pick, get().session.home));
    actions.submitNext();
  },

  // --- Next chord ---
  openNext(target: "input" | "picker" = "input") {
    (target === "picker" ? focusPicker : focusChordInput)?.();
    if (get().mode !== "next") set({ mode: "next", message: null });
  },
  setNextText(text: string) {
    set((s) => ({ mode: "next", next: { ...EMPTY_NEXT, text, symbol: s.next.symbol } }));
  },
  submitNext() {
    stopPlayback();
    if (!get().next.text.trim()) return;
    if (runSearch(0)) audio.playTransition(working(), get().next.candidates[0].voicing, legato());
  },
  pickCandidate(index: number) {
    const { next } = get();
    if (index < 0 || index >= next.candidates.length) return;
    set({ next: { ...next, index } });
    audio.playTransition(working(), next.candidates[index].voicing, legato());
  },
  cycleCandidate(delta: number) {
    const n = get().next.candidates.length;
    if (n) actions.pickCandidate((get().next.index + delta + n) % n);
  },
  // Committing is an explicit entry: the chord goes in after the selected step.
  commitNext() {
    const { next, session } = get();
    const c = next.candidates[next.index];
    if (!c || !next.hint) return;
    const before = working();
    const step = S.makeStep(c.voicing, S.current(session).voicing, "target", session.home, { cost: c.cost, hint: next.hint });
    apply(S.insertAfterCursor(session, step), null, { sound: false });
    set({ mode: "nudge", next: EMPTY_NEXT });
    audio.playTransition(before, c.voicing, legato());
  },
  cancelNext() {
    const wasAuditioning = get().next.candidates.length > 0;
    set({ mode: "nudge", next: EMPTY_NEXT });
    if (wasAuditioning) {
      audio.allNotesOff();
      audio.play(working(), false);
    }
  },
};

// The drone follows the home key, or the key being played in All 12 keys.
useStore.subscribe((st) => {
  const home = st.playback?.session.home ?? st.session.home;
  audio.updateDrone(st.started && st.settings.droneOn, home.tonic, st.settings.droneVolume);
});

// The metronome runs freely whenever it's on and the progression isn't
// playing (playback brings its own clicks, from the top). It restarts on
// the downbeat when the tempo or meter changes.
const metronomeKey = (st: State) =>
  st.started && st.settings.metronome && !st.playback ? `${st.settings.tempo}:${R.meterName(st.session.meter)}` : null;
useStore.subscribe((st, prev) => {
  const key = metronomeKey(st);
  if (key === metronomeKey(prev)) return;
  if (!key) return audio.stopClicks();
  const spb = 60 / st.settings.tempo;
  const bar = R.beatsPerBar(st.session.meter);
  audio.runClicks(R.clicks(bar, st.session.meter).map((c) => ({ at: c.at * spb, accent: c.accent })), bar * spb);
});

// Keep the progression in the URL hash so a reload or a shared link restores it.
useStore.subscribe((st, prev) => {
  if (st.session === prev.session) return;
  try {
    history.replaceState(null, "", `#${encodeSession(st.session)}`);
  } catch {
    /* ignore */
  }
});

if (import.meta.env.DEV) Object.assign(window, { vlp: { store: useStore, actions, weights: WEIGHTS, hands: HANDS } });
