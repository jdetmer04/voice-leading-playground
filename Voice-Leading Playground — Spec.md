# Voice-Leading Playground — Spec

Nov 24, 2026 · @Jack

## Purpose and principles

A single-page web app for learning jazz-pop harmonic vocabulary by ear: start from a voiced tonic chord, move voices or ask for a target chord, and hear, see and name every step. It is a personal practice tool, not a DAW or a notation editor.

- **Audio-first.** Every action makes a sound. The user hears better than he visualizes, so visuals support listening and never replace it.
- **No MIDI input.** All interaction is mouse and computer keyboard. MIDI *export* only.
- **Fast.** App-side work per keypress stays under 10 ms, so the only felt delay is the system's audio output latency. No visible lag, no spinners after first load.
- **Ambiguity is a feature.** Show every reasonable name and function for a chord, never pick one silently.
- **Small v1.** Build the v1 list and the UI design in this spec, use it for a week, then pick from the v2 backlog. Do not build v2 items early.

### Who it serves

A proficient pianist who already has diatonic chords, secondary dominants, bIII, bVI, tritone subs and good voicings. The gaps it targets: calling up less familiar chords (9sus4, 13sus, m7b5, altered dominants) in any key, leading into them smoothly, and hearing when a move turns into a real key change.

## Tech stack and performance

Use Vite + TypeScript, Tone.js for audio, tonal for chord and key theory, and Canvas 2D for the roll. Use React or Preact for UI chrome only. There is no backend.

| Concern | Choice | Why |
| --- | --- | --- |
| Build | Vite + TypeScript (strict) | Fast dev loop, static output |
| UI | React or Preact, minimal state store (Zustand or plain signals) | Chrome only; keep it out of the audio path |
| Audio | Tone.js `Sampler` with a self-hosted Salamander Grand subset | Real piano timbre matters for judging voicings |
| Theory | `tonal` (Chord, Note, Key, Interval) | Chord detection with multiple candidates, spelling |
| Roll | Canvas 2D, redrawn on change only | No per-frame React renders |
| Persistence | URL hash for the progression; localStorage for settings, wrapped in try/catch | No server needed |

### Performance rules

- The audio engine is a plain TypeScript module, not React state. Keypress handlers call it directly; React only re-renders the readout afterward.
- Create the AudioContext with `latencyHint: "interactive"` and set Tone's `lookAhead` low (about 0.01 s) for immediate playback. Use normal scheduling only for loop and progression playback.
- Load samples once. Sample every third semitone across about 4 octaves and let `Sampler` pitch-shift; keep the bundle under 10 MB.
- Precompute anything static, such as the chord-quality table and the function table per key, at startup.
- The voicing search (below) must return in under 5 ms. If profiling shows otherwise, move it to a Web Worker; do not do this preemptively.

## Data model

Store pitches as MIDI numbers and pitch classes as integers 0–11; spell note names only at display time, using the current key. This one rule prevents most enharmonic bugs.

```
type Midi = number;            // 21..108, MIDI 60 = C4
type PC = number;              // 0..11

type Key = { tonic: PC; mode: "major" | "minor" };

type Voicing = Midi[];         // index 0 = bass, ascending, 3–6 voices

type ChordReading = {
  symbol: string;              // "C9sus4"
  root: PC;
  quality: string;             // key into the curated quality table
  bass: PC;
  degrees: string[];           // per voice: "R", "4", "♭7", "9"
  omitted: string[];           // tones left out: ["5"]
  shorthand?: string;          // slash-chord shorthand: "Gm7/C"
  romanInHome?: string;        // "I9sus4", "♭VI", or "—"
};

type Step = {
  voicing: Voicing;
  readings: ChordReading[];    // all plausible names, best first, max 4
  source: "start" | "nudge" | "target" | "cadence";
  motion: number[];            // per-voice semitone delta from previous step
  cost?: VoiceLeadCost;        // set for target and cadence steps
};

type Session = {
  home: Key;
  steps: Step[];
  cursor: number;              // current step; undo/redo move it
  locks: { top: boolean; bass: boolean };
};

type Settings = {              // localStorage, not the URL
  timbre: "piano" | "pad";
  legato: boolean;
  droneOn: boolean;
  droneVolume: number;
  tempo: number;
};
```

The session is a pure value; every edit returns a new session. That makes undo/redo, URL encoding and "play history" trivial.

## v1 features

v1 has eight parts: setup, nudging, next chord, the readout, the home panel, locks and keys, sound, and transport. Everything else waits for v2.

1. **Setup.** Pick a home key (12 tonics, major or minor) and a starting voicing:
   - *Shell 7th:* bass on the root, then 7–3–5 above it. C major: C2 | B3 E4 G4. C minor uses Cm7: C2 | B♭3 E♭4 G4.
   - *Triad:* bass on the root, then 1–3–5 close above it. C major: C2 | C4 E4 G4.
   - Default on first load: C major, shell 7th, 4 voices. Buttons add or remove an upper voice (3–6 total).
   - Changing the home key when steps exist asks one question: **Transpose** (the notes move to the new key) or **Reinterpret** (the notes stay; Roman numerals and the home panel recompute). Reinterpret is a learning tool in itself.
2. **Nudge.** Select a voice and move it by a half step or a whole step. Each nudge creates a new step and plays it.
   - Locked voices can't be nudged; their arrows are disabled and the hint bar says why.
   - **Legato playback (default on):** voices that didn't move keep sounding; only moved voices retrigger. This is what makes voice leading audible.
   - Voices are register slots, always in ascending order. A voice nudged past a neighbour swaps places with it (the selection follows the moved note); unisons don't swap, and no voice can cross a locked bass or top.
3. **Next chord.** Type a chord symbol (`F#m7b5`, `Db13sus`, `G7alt`, `Bb/C`) or use the function picker. The app shows up to 3 candidate voicings from the current chord, each with a smoothness label. ←/→ cycles through them and plays each transition; Enter commits; Esc cancels.
   - **Function picker:** degree (I–VII with ♭/♯) × quality × "of" (home, or another degree for applied chords). Examples: iiø of vi, V9sus4 of IV, ♭II7 of I. The resulting symbol appears in the input, spelled in the current key, so the picker also teaches the symbol.
   - When tones were omitted to fit the voice count, the candidate says so ("5 omitted").
4. **Readout** for the current step:
   - All plausible chord names, best first (max 4), with the **slash-chord shorthand** when one exists (C9sus4 = Gm7/C).
   - The Roman numeral relative to home, or "—" when it has no standard function.
   - **The chord degree of every voice** (R, 3, ♭7, 9, ♯11…), shown in the voice stack. Knowing which finger has the 9th is how a chord transfers to the real keyboard.
   - Per-voice motion (+1, −2, 0), with held common tones marked.
   - The history strip (see UI design).
5. **Home panel.** "Where could this be home?" lists up to 6 keys where the current chord has a strong function ("V9sus4 in F", "iiø in D minor").
   - **Commit** per key: plays and appends a short cadence from the current chord into that key (e.g. current → V7 → I), voice-led by the same search, so you hear the move become a key change. Undo removes the whole cadence in one step.
   - **Home drone:** a quiet sustained home tonic and fifth, low, under everything, with its own volume.
6. **Locks and keys.**
   - Lock the top voice (harmonize under a held melody note) and lock the bass (pedal point). The search treats locked voices as fixed.
   - Transpose the whole progression to any key, or play it through all 12 keys (by fourths, chromatically, or in random order), with the current key shown large while it plays.
7. **Sound.** Two timbres: sampled piano (default) and a soft sustained pad. Piano notes decay, so held voices fade; the pad makes long voice-leading chains easy to follow.
8. **Rhythm.** Each step lasts a number of beats (quarter notes: ½, 1, 1½, 2, 3, 4, 6 or 8; default 2, and a new step takes the length of the step it follows). A step can be **pushed** an 8th or 16th early, tied over the beat; the step before it gives up that time (always keeping at least a 16th), and a push on step 1 is heard when the progression loops. A session meter (4/4, 3/4, 2/4, 5/4, 6/8, 12/8) is for display, MIDI and the metronome. The **metronome** (M, off by default, remembered per browser) clicks each beat (dotted quarters in compound meters), accenting the first of each bar. It runs on its own, so you can click through steps against it; Play restarts it from the top of the progression, and its bars restart with each pass of the loop. Playback, All 12 keys and MIDI export follow the rhythm; auditions and cadence previews stay evenly spaced.
9. **Transport and saving.** Replay the last transition, play the whole progression at a set tempo, undo/redo, clear, export MIDI (via `@tonejs/midi`), and copy a link (the session is saved in the URL hash).

### Keyboard map

| Mode | Key | Action |
| --- | --- | --- |
| Nudge (default) | 1–6 | Select voice (1 = bass) |
| Nudge | ↑ / ↓ | Move selected voice ±1 semitone |
| Nudge | Shift + ↑ / ↓ | Move selected voice ±2 semitones |
| Nudge | N | Open Next chord (focus the symbol input) |
| Nudge | F | Open Next chord with the function picker focused |
| Nudge | Space | Replay last transition |
| Nudge | P | Play / stop the whole progression |
| Nudge | D | Toggle home drone |
| Nudge | M | Toggle the metronome |
| Nudge | [ / ] | Make the selected step shorter / longer |
| Nudge | A | Push the selected step early: off → 8th → 16th |
| Nudge | Alt + ← / → | Move the selected step earlier / later (or drag it in the history) |
| Nudge | Ctrl+C / Ctrl+V / Ctrl+Shift+V / Ctrl+D | Copy / paste / paste voice-led / duplicate the selected step |
| Nudge | L / B | Toggle top-voice lock / bass lock |
| Nudge | Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Nudge | ? | Show the shortcut sheet |
| Next chord | Enter (in the input) | Read the symbol and show candidates |
| Next chord | ← / → | Cycle candidates, playing each transition |
| Next chord | Enter | Commit the selected candidate, return to Nudge |
| Next chord | Esc | Cancel, return to Nudge |

## UI design

The whole app is one fixed screen with four regions: a thin top bar, the current chord on the left, the next chord and home panel on the right, and the history strip along the bottom. Nothing opens in tabs or modals; the voice stack is the main control.

```
┌─ TOP BAR ──────────────────────────────────────────────────────────────────────┐
│ Home [C major ▾]  Start [Shell 7th ▾]  Voices [− 4 +]  Sound [Piano ▾]  Drone (D)     │
│ ▶ Play (P)  Tempo [80]   Transpose [▾]  All 12 keys   Undo  Redo   MIDI  Copy link  ?  │
├─ CURRENT CHORD ─────────────────────────────────────┬─ NEXT CHORD  (N) ────────────────────┤
│  C9sus4                    ● Smooth           │  [ type a chord, e.g. F#m7b5      ] │
│  = Gm7/C   also: B♭/C (5 omitted)            │  or  [ii ▾] [ø7 ▾] of [vi ▾]       │
│  I9sus4 in C major                            │                                     │
│                                               │  ◀  candidate 1 of 3  ▶   ● Smooth  │
│  VOICE STACK              degree  move  lock  │   bass C2→F2 · 3 voices move ≤ 1   │
│  4  D5    ▲ ▼              9      +2    [L]  │   Enter commit · Esc cancel          │
│  3  B♭4   ▲ ▼             ♭7       0         ├─ WHERE COULD THIS BE HOME? ─────────┤
│  2  F4    ▲ ▼  ◀ selected  4      −1         │  V9sus4 in F major       [Commit] │
│  1  C2    ▲ ▼              R       0    [B]  │  I9sus4 in C major (home)         │
│                                               │  V/V in B♭ major         [Commit] │
│  KEYBOARD   current = filled · previous = ghost│                                     │
│  [ C1 … C6, voice colors ]                    │                                     │
├─ HISTORY ─────────────────────────────────────────────────────────────────────────┤
│  Cmaj7  →  Dm7  →  D♭7  →  Cmaj7  →  C9sus4   (one column per step, a line per voice) │
├─ HINT BAR ────────────────────────────────────────────────────────────────────────┤
│  ↑↓ move voice 2 · Shift = whole step · N next chord · Space replay · ? all keys     │
└─────────────────────────────────────────────────────────────────────────┘
```

### Layout rules

- **One screen, fixed regions.** Desktop only, at least 1100 px wide. Panels never resize or reflow when content changes: reserve room for 6 voices, 4 readings, 3 candidates and 6 home rows, and leave unused rows empty.
- **The voice stack is the main control.** The top voice is at the top, like a staff. Each row shows voice number, note with octave, ▲▼ buttons, chord degree, motion and lock. Clicking a row selects it; the buttons mirror the arrow keys, so everything works by mouse too.
- **The keyboard is display-only.** C1–C6 drawn small; current notes filled in their voice colors, previous notes as outlined ghosts, so each move is visible as a jump from ghost to fill. Clicking keys does nothing in v1, which avoids a control whose meaning is unclear.
- **The history strip** shows one column per step with its chord symbol underneath and a thin line per voice across steps. Click a column to jump to it and hear it; the current column is highlighted.
- **The hint bar** always shows the 3–5 shortcuts relevant right now, and changes with the mode and the selected voice.

### Clarity rules

- **No hidden modes.** Next-chord mode outlines its panel in the accent color and changes the hint bar; Esc always returns to Nudge.
- **Every button has a text label** and shows its shortcut in parentheses. The only icon-only buttons are ▲▼ and ▶.
- **Every action gives feedback in the same frame:** it makes a sound, and the voice that changed flashes briefly in the stack and on the keyboard.
- **Never rely on color alone.** Smoothness is a word plus a shape (● Smooth, ▲ Leap, ■ Jump); locks show a text label; voices have numbers as well as colors.
- **Errors stay inline**, one line, in the panel where they happened ("Couldn't read 'Cm7b9#13' — try Cm7b9 or C13b9"). No alerts, no toasts.
- **Only one thing moves per action.** A nudge updates the readout and roll; nothing else shifts position.

### Visual style

- Dark neutral background, light text, one accent color for focus and mode.
- Voice colors from the Okabe–Ito palette (colorblind-safe), fixed per voice number.
- Real glyphs: ♭ ♯ ø ° Δ rather than b, #, m7b5. Input accepts plain ASCII and the display converts it.
- Type scale: the current chord symbol large (about 44 px); its shorthand and Roman numeral about 18 px; everything else 13–15 px. One sans-serif family; tabular numbers for motion values.

### First run and help

- Opens on C major, shell 7th, with a start overlay: "Click anywhere to turn on sound," plus a three-line quick start (move a voice with ↑↓; press N and type a chord; try a Commit button).
- "?" opens a shortcut sheet over the page; Esc or ? closes it.

### Usability check

After stage 4 and again at the end: someone who hasn't read the spec should be able to move a voice, type `G7` and commit it, and commit into a new key within 60 seconds, with no help. If not, simplify before adding anything.

## Voicing search, omissions and theory tables

The search is brute force over a small space: each voice tries the target's chord tones within a fifth of where it is now, and every combination is scored. With 4–6 voices this is a few thousand candidates at most.

### Omission rules (which tones to keep)

Given a target chord's tones and the voice count, keep tones in this priority order and drop from the bottom:

1. Bass note: the root, or the slash bass if one is given
2. 3rd, or the suspended tone for sus chords
3. 7th (or 6th for 6 chords)
4. Alterations (b9, #9, #11, b13, b5) — never dropped before plain extensions
5. Extensions (9, 13)
6. 5th — dropped first unless altered (keep the b5 in m7b5)
7. Root in the upper voices — only if the bass doesn't have it

Also: drop a natural 11 when the chord has a major 3rd (so C13 never voices F). Allow at most one doubled tone, and only when there are more voices than kept tones.

### Candidates

- **Bass:** the bass note in the two octaves nearest the current bass, clamped to E1–G3.
- **Upper voices:** every kept chord tone within ±7 semitones of that voice's current pitch, clamped to C3–C6.
- **Locked voices:** a single candidate, their current pitch. If that pitch isn't in the target chord, report it plainly ("melody note E doesn't fit C9sus4") and offer the unlocked result.
- Keep only combinations that cover every kept tone and stay in ascending order (no crossing).

### Cost

```
cost = sum(|motion per voice|)
     + 2 × max(0, biggest leap − 2)          // reward stepwise motion
     + 3 × mudCount                           // low-interval violations, below
     + 1 × max(0, |upperCenter − 64| − 6)     // register gravity toward E4 (MIDI 64)
     + 2 × doublings

mudCount = adjacent voice pairs where
  (lower note < 48 [C3] and interval < 7 semitones)   // under a 5th, very low
  or (lower note < 52 [E3] and interval < 3)          // under a minor 3rd, low
```

All weights live in one config object so they can be tuned by ear. Return the 3 lowest-cost voicings that differ in at least one voice.

**Smoothness label** (starting thresholds, tune by ear): ● Smooth when every voice moves ≤ 2 semitones; ▲ Leap when the biggest move is 3–5 semitones; ■ Jump when any voice moves more than 5 or the total motion is over 14. It warns, never blocks. Locked voices count as 0 motion. Rank candidates by cost; the label is only a summary.

### Chord naming

Don't rely on `Chord.detect` alone; it misses shells and rootless voicings. Use a custom detector:

- Try each pitch class present as a candidate root, and match the interval set against a curated quality table (maj, 6, maj7, maj9, 6/9, m, m6, m7, m9, m11, mMaj7, 7, 9, 13, 7b9, 7#9, 7#11, 7b13, 7alt, 7sus4, 9sus4, 13sus4, m7b5, dim, dim7, aug, maj7#5, maj7#11).
- Allow a missing 5th and a missing root (rootless); penalize each missing tone.
- Score: fewest missing tones, then root in bass, then the simpler quality. Fall back to `Chord.detect` only to fill gaps.
- Always return several readings when they tie (C6 and Am7/C).

For each reading, label every voice with its degree from the root: R, ♭9, 9, ♯9, ♭3, 3, 4 or 11, ♯11, ♭5, 5, ♯5 or ♭13, 6 or 13, ♭7, 7. Above the 7th, call them 9/11/13 rather than 2/4/6, except in sus chords (4) and 6 chords (6). The same pitch can get different degrees under different readings; the voice stack shows the best reading's.

### Slash-chord shorthand

Take the upper-voice pitch classes (the chord minus its bass). Find the common triad or 7th chord (maj, m, dim, aug, maj7, m7, 7, m7b5) that covers the most of them, preferring full coverage and then fewer notes. Examples to test: C9sus4 → Gm7/C (or Bb/C), C13sus → Gm9/C or Bbmaj7/C, Cm7b5 → Ebm/C.

### Function table (home panel)

For each of the 24 keys, check the current chord against:

- Diatonic functions in major (I, ii, iii, IV, V, vi, viiø) and minor (i, iiø, bIII, iv, v, V, bVI, bVII)
- Dominant family as V: 7, 9, 13, 7sus4, 9sus4, 13sus, altered
- bII7 as a tritone sub of V, and common major-key mixture (iv, bVI, bVII, bIII)

Rank the dominant family first (strongest pull), then ii and iiø, then the rest; show at most 6. For the commit cadence: V-family chords resolve straight to I; ii-type chords go through V7; everything else goes through V7 → I.

## Anticipated hiccups

The riskiest areas are enharmonic spelling, chord naming for incomplete voicings, and audio latency; handle them deliberately from the start.

| Area | Problem | Handling |
| --- | --- | --- |
| Spelling | F♯ vs G♭, D♭7 vs C♯7 | Store integers; spell at display time from the home key. For chords outside the key, pick the spelling with fewer accidentals (the tritone sub of G7 in C is D♭7). No double sharps or flats. Accept occasional oddities. |
| Naming | `Chord.detect` returns nothing or odd names for shells and rootless voicings | Custom detector with a curated quality table (see Voicing search); cap at 4 readings. |
| Ambiguity | 3-note sets have many names | Show ties together; rank by root-in-bass, then simplicity. |
| Audio start | Browsers block audio until a user gesture | Start overlay that calls `Tone.start()` and loads samples. |
| Latency on Linux | PipeWire and browser output latency vary; Firefox is often higher than Chrome | `latencyHint: "interactive"`, low lookAhead, a small debug readout of `baseLatency + outputLatency`. Recommend Chrome or Chromium. |
| Piano decay | Held voices fade, so legato voice leading is hard to follow on piano | The pad timbre; keep it one click away in the top bar. |
| Legato playback | Releasing and retriggering the wrong notes | Diff old and new voicings by voice index; release only moved voices and attack only their new pitches. Two voices landing on the same pitch: sound it once. |
| Hanging notes | Notes stuck after undo, transpose, mode changes or fast key-repeat | One `allNotesOff()` on every structural change; ignore key-repeat for nudges, or throttle it to about 8 per second. |
| Shortcut conflicts | Number keys vs candidate choice; arrows nudge vs cycle; typing in the input triggers shortcuts | Two explicit modes (keyboard map). Shortcuts are off while a text input has focus, except Enter and Esc. `preventDefault` on handled keys so arrows don't scroll. |
| Register drift | Long chains creep up or down the keyboard | Register-gravity term in the cost; hard range clamps per voice. |
| Voice count | Target needs more tones than there are voices | Drop by omission priority and say what was dropped ("9 omitted"); the user can add a voice. |
| Impossible locks | A locked melody note isn't in the target chord | Say so in one line and offer the best unlocked voicing as candidate 1. |
| Home key change | Unclear whether notes should move | Ask: Transpose or Reinterpret (v1 features, Setup). |
| Symbol parsing | Users type `C-7`, `CM7`, `Cø7`, `Cmin7b5`, `C7(b9)` | Normalize common aliases before parsing; on failure, one inline line with two close suggestions. |
| Undo | Branching history; multi-chord cadences | A new edit after undo discards the redo stack. A cadence commit is one undo step. |
| URL length | Long progressions | Encode the session compactly (key + voicing bytes, base64url). |
| Samples | Large download, slow first load | Every third semitone across 4 octaves, one velocity layer, self-hosted; the browser caches them. |

### Tests

Use Vitest for the pure theory modules. Fixtures to include:

- Naming: C2 | B3 E4 G4 → Cmaj7. E3 G3 B3 D4 → Em7 first, with Cmaj9 (rootless) also listed. C F G B♭ D → C9sus4.
- Degrees: C2 F4 B♭4 D5 as C9sus4 → R, 4, ♭7, 9.
- Shorthand: C9sus4 → Gm7/C; C13sus → Gm9/C; Cm7b5 → E♭m/C.
- Search: Dm7 → D♭7 → Cmaj7 (the chromatic ii7–♭II7–Imaj7 slide) is labeled Smooth, with every voice moving ≤ 1 semitone. A move to a chord a tritone away still returns 3 candidates. A locked top voice never moves.
- Omissions: C13 in 4 voices keeps 3, ♭7 and 13, and never voices F. Cm7b5 keeps the ♭5.
- Function table: B♭/C with home F returns "V9sus4 in F" first.
- Keys: typing "23" in the chord input changes no voice and selects nothing.

## Build order and v2 backlog

Build v1 in seven stages, each one usable before the next starts.

1. **Static layout.** Build the UI design wireframe with fake data: all regions, fixed sizes, the hint bar, the start overlay. Check it against the layout and clarity rules before any logic.
2. **Sound and nudging.** Audio engine, starting voicings, voice stack controls, legato playback, the pad timbre.
3. **Naming.** Custom chord detector, degrees, readout, the keyboard and history strip.
4. **Next chord.** Symbol input, omission rules, voicing search, smoothness labels, 3 candidates with ←/→ audition.
5. **Home panel.** Function table, commit cadences, home drone.
6. **Shorthand and picker.** Slash-chord shorthand, function picker.
7. **Finish v1.** Locks, transpose and all 12 keys, undo/redo, URL save, MIDI export, shortcut sheet.

After stage 4, stop and tune the cost weights by ear before going on, and run the usability check from UI design. Everything after it depends on the search sounding right.

### v2 backlog (only after a week of use)

- **Ear mode:** hide names, play the move, guess the quality, then reveal.
- **Substitution menu:** for the current chord, audition tritone sub, related ii, backdoor, sus version and borrowed equivalent in place.
- **Comping patterns:** whole notes, Charleston, bossa, with a tempo control.
- **Phrasebook:** name and save short progressions as reusable moves, transposable to any key.

### Out of scope

MIDI input, staff notation, audio analysis of recordings, and generated "suggest a progression" features.
