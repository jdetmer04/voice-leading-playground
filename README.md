# Voice-Leading Playground

Spec: `Voice-Leading Playground — Spec.md`. All seven v1 stages are built. The spec's usability check and tuning by ear are still to do.

Changes from the spec after use:
- Nudges edit an unsaved **draft**. Enter adds it after the selected step, Shift+Enter replaces the selected step and Esc discards it. Any step can be deleted with its ✕ (or Del for the selected one). Undo/redo restore whole snapshots.
- Voices no longer cross: a voice nudged past a neighbour swaps places with it, and the selection follows the moved note. Unisons don't swap; locked voices can't be crossed.
- Steps can be reordered by dragging them in the history (or Alt+← / Alt+→). Ctrl+C copies the selected step, Ctrl+V pastes the same notes after the selected step, Ctrl+Shift+V pastes the same chord voice-led from it, and Ctrl+D duplicates. These refuse while an unsaved draft is open.
- **Rhythm:** each step has a length in beats (Length buttons or [ / ]) and an optional push an 8th or 16th early (Push buttons or A). The Meter menu sets the time signature for display and MIDI. **Metronome (M)** clicks each beat (dotted quarters in 6/8 and 12/8), accenting each bar. It runs on its own, so you can click through steps against it; Play restarts it from the top of the progression. Playback and MIDI export follow the rhythm; the history shows each step's bar position, length and push.
- Whole-step ▲▲ ▼▼ buttons (Shift-click on ▲ ▼ also works).
- Next chord offers up to 6 candidates (1–6 picks one) and flags voicings that are wide for two hands (✋). Tune this with `HANDS` in `src/theory/hands.ts`.
- **Save / load code** replaces Copy link, so saved progressions don't depend on the page's address. The URL hash still keeps the progression across reloads.
- Sus dominants only show as V in the home panel (not as ♭II or ♭VII).

```
npm install
npm run dev      # http://localhost:5173 (Chrome/Chromium recommended)
npm test         # theory fixtures from the spec
npm run build
```

## Tuning the search by ear

Click **Tune by ear** in the top bar to open sliders for the search cost weights, the smoothness label thresholds and the hand-span warning. Changes apply immediately. If Next chord candidates are showing, they re-rank on the spot, so you can audition the new order with ← → or 1–6. Your values are remembered in this browser. When they sound right, **Copy as code** gives you the changed values to paste over the defaults (`WEIGHTS`/`SMOOTH` in `src/theory/search.ts`, `HANDS` in `src/theory/hands.ts`).

## Layout

- `src/theory/` — pure modules: quality table, parser, detector, spelling, Roman numerals, omissions + search, session ops (+ Vitest tests)
- `src/audio/engine.ts` — Tone.js sampler/pad, legato diffing, outside React
- `src/store.ts` — Zustand store and actions; `src/keys.ts` — keyboard map as a pure function
- `src/tuning.ts` — slider definitions over the live config objects, persisted in localStorage
- `src/ui/` — Preact chrome (`panels.tsx`, floating `floating.tsx`) and the two canvases (keyboard, history)

Piano samples: Salamander Grand Piano (Alexander Holm, CC-BY 3.0), via the Tone.js audio repo, self-hosted in `public/samples/`.
