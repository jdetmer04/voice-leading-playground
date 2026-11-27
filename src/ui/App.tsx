import { useEffect } from "preact/hooks";
import { actions, useStore } from "../store";
import { routeKey } from "../keys";
import { History } from "./canvases";
import { CurrentPanel, HintBar, HomePanel, NextPanel, TopBar } from "./panels";

const NUDGE_REPEAT_MS = 125; // throttle key-repeat to ~8 nudges per second
let lastNudge = 0;

function onKeyDown(e: KeyboardEvent) {
  const st = useStore.getState();
  const el = e.target as HTMLElement;
  const inInput = el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
  if (!st.started) {
    if (!inInput) actions.start();
    return;
  }
  const a = routeKey(
    { key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, inInput, repeat: e.repeat },
    { mode: st.mode, hasCandidates: st.next.candidates.length > 0, helpOpen: st.helpOpen },
  );
  if (!a) {
    // In next-chord mode, typing anywhere goes to the chord input.
    if (st.mode === "next" && !inInput && e.key.length === 1 && !e.ctrlKey && !e.metaKey) actions.openNext();
    return;
  }
  // Ctrl+C with page text selected copies the text, not the step.
  if (a.type === "copy" && window.getSelection()?.toString()) return;
  e.preventDefault();
  if (a.type !== "nudge" && e.repeat) return;
  switch (a.type) {
    case "select":
      return actions.select(a.voice);
    case "nudge": {
      const now = performance.now();
      if (e.repeat && now - lastNudge < NUDGE_REPEAT_MS) return;
      lastNudge = now;
      return actions.nudge(a.delta);
    }
    case "openNext":
      return actions.openNext(a.focus);
    case "replay":
      return actions.replay();
    case "hearInContext":
      return actions.hearInContext();
    case "lockTop":
      return actions.toggleLock("top");
    case "lockBass":
      return actions.toggleLock("bass");
    case "undo":
      return actions.undo();
    case "redo":
      return actions.redo();
    case "help":
      return actions.toggleHelp();
    case "candidate":
      return actions.cycleCandidate(a.delta);
    case "pickCandidate":
      return actions.pickCandidate(a.index);
    case "addDraft":
      return actions.addDraft();
    case "replaceStep":
      return actions.replaceWithDraft();
    case "escape":
      return actions.escape();
    case "deleteStep":
      return actions.deleteStep();
    case "stepBy":
      return actions.stepBy(a.delta);
    case "moveStep":
      return actions.moveSelected(a.delta);
    case "copy":
      return actions.copyStep();
    case "paste":
      return a.voiceLed ? actions.pasteVoiceLed() : actions.pasteStep();
    case "duplicate":
      return actions.duplicateStep();
    case "beats":
      return actions.stepBeats(a.delta);
    case "anticipate":
      return actions.cycleAnticipation();
    case "metronome":
      return actions.toggleMetronome();
    case "commit":
      return actions.commitNext();
    case "cancel":
      (document.activeElement as HTMLElement | null)?.blur();
      return actions.cancelNext();
    case "play":
      return actions.togglePlay();
    case "drone":
      return actions.toggleDrone();
  }
}

function StartOverlay() {
  const { loading } = useStore();
  return (
    <div class="overlay start" onClick={actions.start}>
      <div class="card">
        <h1>{loading ? "Loading piano…" : "Click anywhere to turn on sound"}</h1>
        <ol>
          <li>Move a voice with ↑ ↓ (pick it with 1–6 or a click); Enter adds the result to the history.</li>
          <li>Press N, type a chord like G7, Enter, then Enter again to commit.</li>
          <li>Space replays the last move · P plays the progression.</li>
        </ol>
        <p class="sub">Chrome or Chromium recommended for the lowest audio latency.</p>
      </div>
    </div>
  );
}

const SHEET: [string, string, string][] = [
  ["Nudge", "1–6", "Select voice (1 = bass)"],
  ["Nudge", "↑ / ↓", "Move selected voice ±1 semitone (edits an unsaved draft)"],
  ["Nudge", "Shift + ↑ / ↓", "Move selected voice ±2 semitones (or ▲▲ ▼▼, or Shift-click ▲ ▼)"],
  ["Nudge", "Enter", "Add the draft to the history after the selected step"],
  ["Nudge", "Shift + Enter", "Replace the selected step with the draft"],
  ["Nudge", "Esc", "Discard the draft / stop playback"],
  ["Nudge", "← / →", "Select the previous / next step"],
  ["Nudge", "Delete / Backspace", "Delete the selected step"],
  ["Nudge", "Alt + ← / →", "Move the selected step earlier / later (or drag it in the history)"],
  ["Nudge", "Ctrl+C / Ctrl+V", "Copy the selected step (or draft) / paste it after the selected step"],
  ["Nudge", "Ctrl+Shift+V", "Paste the copied chord, voice-led from the selected step"],
  ["Nudge", "Ctrl+D", "Duplicate the selected step"],
  ["Nudge", "[ / ]", "Make the selected step shorter / longer (½ to 8 beats)"],
  ["Nudge", "A", "Push the selected step early: off → 8th → 16th"],
  ["Nudge", "N", "Open Next chord (focus the symbol input)"],
  ["Nudge", "F", "Open Next chord with the function picker focused"],
  ["Nudge", "Space", "Replay the last move (with a draft: selected step → draft)"],
  ["Nudge", "Shift + Space", "Hear the selected step (or draft) in place: step before → it → step after"],
  ["Nudge", "P", "Play / stop the progression"],
  ["Nudge", "D", "Toggle home drone"],
  ["Nudge", "M", "Toggle the metronome (clicks during playback, following tempo and meter)"],
  ["Nudge", "L / B", "Toggle top-voice lock / bass lock"],
  ["Nudge", "Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
  ["Nudge", "?", "Show this sheet"],
  ["Next chord", "Enter (in the input)", "Read the symbol and show candidates"],
  ["Next chord", "← / → or 1–6", "Cycle / pick candidates, playing each transition"],
  ["Next chord", "Enter", "Commit the candidate as a new step after the selected one"],
  ["Next chord", "Esc", "Cancel, return to Nudge"],
];

function HelpSheet() {
  return (
    <div class="overlay" onClick={actions.toggleHelp}>
      <div class="card sheet" onClick={(e) => e.stopPropagation()}>
        <h1>Shortcuts</h1>
        <table>
          <tbody>
            {SHEET.map(([m, k, a]) => (
              <tr><td class="sub">{m}</td><td><kbd>{k}</kbd></td><td>{a}</td></tr>
            ))}
          </tbody>
        </table>
        <p class="sub">Esc or ? closes this sheet.</p>
      </div>
    </div>
  );
}

export function App() {
  const { started, helpOpen } = useStore();
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <div class="app">
      <TopBar />
      <main class="main">
        <CurrentPanel />
        <aside class="side">
          <NextPanel />
          <HomePanel />
        </aside>
      </main>
      <History />
      <HintBar />
      {!started && <StartOverlay />}
      {helpOpen && <HelpSheet />}
    </div>
  );
}
