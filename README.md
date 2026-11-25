# Voice-Leading Playground

Spec: `Voice-Leading Playground — Spec.md`. All seven v1 stages are built. The spec's usability check and tuning by ear are still to do.

Changes from the spec after use:
- Nudges edit an unsaved **draft**. Enter adds it after the selected step, Shift+Enter replaces the selected step and Esc discards it. Any step can be deleted with its ✕ (or Del for the selected one). Undo/redo restore whole snapshots.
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

All weights live in `WEIGHTS` in `src/theory/search.ts`; smoothness thresholds in `SMOOTH`. In dev you can change them live from the browser console, e.g. `vlp.weights.register = 2` or `vlp.hands.maxSpan = 16`, then re-audition with Enter in the Next chord box.

## Layout

- `src/theory/` — pure modules: quality table, parser, detector, spelling, Roman numerals, omissions + search, session ops (+ Vitest tests)
- `src/audio/engine.ts` — Tone.js sampler/pad, legato diffing, outside React
- `src/store.ts` — Zustand store and actions; `src/keys.ts` — keyboard map as a pure function
- `src/ui/` — Preact chrome and the two canvases (keyboard, history)

Piano samples: Salamander Grand Piano (Alexander Holm, CC-BY 3.0), via the Tone.js audio repo, self-hosted in `public/samples/`.
