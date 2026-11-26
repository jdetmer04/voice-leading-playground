// Floating panels under the top bar; one open at a time, Esc closes.

import { useRef } from "preact/hooks";
import { actions, shareCode, useStore } from "../store";
import { keyName, noteName } from "../theory/spell";
import { CONTROLS, type Control, DEFAULTS, asCode, isChanged, valueOf } from "../tuning";

function useEscClose() {
  return (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      actions.togglePanel(null);
    }
  };
}

// Save/load as a pasteable code, so progressions don't depend on the page's URL.
export function SharePanel() {
  const st = useStore();
  const code = shareCode(st.session);
  const paste = useRef<HTMLTextAreaElement>(null);
  const escClose = useEscClose();
  return (
    <div class="floating share" onKeyDown={escClose}>
      <button class="close" aria-label="Close" onClick={() => actions.togglePanel(null)}>✕</button>
      <div class="share-label">This progression ({st.session.steps.length} steps, {keyName(st.session.home)})</div>
      <textarea class="code" readOnly value={code} onFocus={(e) => e.currentTarget.select()} rows={3} />
      <div class="share-row"><button class="primary" onClick={actions.copyCode}>Copy code</button></div>
      <div class="share-label">Load a code</div>
      <textarea ref={paste} class="code" rows={3} placeholder="Paste a VLP1-… code here" spellcheck={false} />
      <div class="share-row">
        <button onClick={() => actions.loadCode(paste.current?.value ?? "")}>Load (replaces the current progression; Undo brings it back)</button>
      </div>
      <div class="inline-msg error">{st.shareError ?? ""}</div>
    </div>
  );
}

const C4 = { tonic: 0, mode: "major" as const };
function show(x: Control, v: number) {
  if (x.unit === "midi") return noteName(v, C4);
  if (x.unit === "semitones") return `${v} st`;
  return String(v);
}

// Sliders for the search weights and labels. Changes apply at once; if
// candidates are showing they re-rank, so ← → or 1–6 auditions the result.
export function TunePanel() {
  const st = useStore();
  void st.tuneSeq; // re-render on tuning changes
  const escClose = useEscClose();
  const groups = [...new Set(CONTROLS.map((x) => x.group))];
  const changed = CONTROLS.some(isChanged);
  return (
    <div class="floating tune" onKeyDown={escClose}>
      <button class="close" aria-label="Close" onClick={() => actions.togglePanel(null)}>✕</button>
      <div class="share-label">
        Tune by ear · changes apply now and are remembered in this browser.{" "}
        {st.next.candidates.length ? "Candidates re-rank live; audition with ← → or 1–6." : "Voice a chord with N to hear the effect."}
      </div>
      {groups.map((g) => (
        <fieldset>
          <legend>{g}</legend>
          {CONTROLS.filter((x) => x.group === g).map((x) => (
            <label class={`tune-row ${isChanged(x) ? "changed" : ""}`} title={x.help}>
              <span class="tune-name">{x.label}</span>
              <input type="range" min={x.min} max={x.max} step={x.step} value={valueOf(x)}
                onInput={(e) => actions.setTuning(x, Number(e.currentTarget.value))} />
              <span class="tune-val">{show(x, valueOf(x))}</span>
              <button class="tune-reset" disabled={!isChanged(x)} title={`Default: ${show(x, DEFAULTS[x.id])}`}
                onClick={(e) => { e.preventDefault(); actions.setTuning(x, DEFAULTS[x.id]); }}>↺</button>
            </label>
          ))}
        </fieldset>
      ))}
      <div class="share-row">
        <button onClick={actions.resetTuning} disabled={!changed}>Reset all</button>
        <button onClick={() => navigator.clipboard?.writeText(asCode()).catch(() => {})} disabled={!changed}
          title="Copy the changed values as code, to make them the new defaults">Copy as code</button>
      </div>
    </div>
  );
}
