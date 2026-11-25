import { useEffect, useMemo, useRef } from "preact/hooks";
import { latencyMs } from "../audio/engine";
import { readingsFor } from "../theory/detect";
import { spanWarning } from "../theory/hands";
import { actions, previousStep, registerChordInput, registerPicker, shareCode, useStore, viewSession, workingStep } from "../store";
import { homeFunctions } from "../theory/functions";
import { DEGREES, OF_DEGREES, PICKER_QUALITIES, pickLabel } from "../theory/picker";
import * as S from "../theory/session";
import { smoothness } from "../theory/search";
import { keyName, noteName, tonicName } from "../theory/spell";
import type { Key, Voicing } from "../theory/types";
import { Keyboard } from "./canvases";
import { SMOOTH_LABEL, VOICE_COLORS, motionText, omittedText, spellingFor, voicingText } from "./format";

const TONICS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const KEYS: Key[] = TONICS.flatMap((t) => [
  { tonic: t, mode: "major" as const },
  { tonic: t, mode: "minor" as const },
]);
const keyValue = (k: Key) => `${k.tonic}:${k.mode}`;

function Smooth({ motion }: { motion: number[] }) {
  const l = SMOOTH_LABEL[smoothness(motion)];
  return (
    <span class={`smooth smooth-${smoothness(motion)}`}>
      {l.shape} {l.word}
    </span>
  );
}

function HandWarning({ voicing }: { voicing: Voicing }) {
  const w = spanWarning(voicing);
  return w ? <span class="hands" title="Ignorable: no split between two hands stays within a 10th">✋ {w}</span> : null;
}

export function TopBar() {
  const st = useStore();
  const { session, startType, settings, playback, past, future } = st;
  const n = workingStep(st).voicing.length;
  const blurAfter = (f: (v: string) => void) => (e: Event) => {
    const el = e.currentTarget as HTMLSelectElement | HTMLInputElement;
    f(el.value);
    el.blur();
  };
  return (
    <header class="topbar">
      <div class="row">
        <label>
          Home{" "}
          <select value={keyValue(session.home)} onChange={blurAfter((v) => {
            const [t, m] = v.split(":");
            actions.requestHome({ tonic: Number(t), mode: m as Key["mode"] });
          })}>
            {KEYS.map((k) => <option value={keyValue(k)}>{keyName(k)}</option>)}
          </select>
        </label>
        <label>
          Start{" "}
          <select value={startType} onChange={blurAfter((v) => actions.setStartType(v as "shell7"))}>
            <option value="shell7">Shell 7th</option>
            <option value="triad">Triad</option>
          </select>
        </label>
        <span class="group">
          Voices
          <button onClick={() => actions.changeVoices(-1)} disabled={n <= S.MIN_VOICES}>−</button>
          <span class="num">{n}</span>
          <button onClick={() => actions.changeVoices(1)} disabled={n >= S.MAX_VOICES}>+</button>
        </span>
        <label>
          Sound{" "}
          <select value={settings.timbre} onChange={blurAfter((v) => actions.setSettings({ timbre: v as "piano" }))}>
            <option value="piano">Piano</option>
            <option value="pad">Pad</option>
          </select>
        </label>
        <label class="check">
          <input type="checkbox" checked={settings.legato} onChange={(e) => { actions.setSettings({ legato: e.currentTarget.checked }); e.currentTarget.blur(); }} />
          Legato
        </label>
        <span class="group">
          <button class={settings.droneOn ? "on" : ""} onClick={actions.toggleDrone}>Drone (D)</button>
          <input class="vol" type="range" min={0} max={1} step={0.05} value={settings.droneVolume} title="Drone volume"
            aria-label="Drone volume" onInput={(e) => actions.setSettings({ droneVolume: Number(e.currentTarget.value) })}
            onChange={(e) => e.currentTarget.blur()} />
        </span>
        <span class="spacer" />
        <button onClick={actions.undo} disabled={!past.length}>Undo (Ctrl+Z)</button>
        <button onClick={actions.redo} disabled={!future.length}>Redo (Ctrl+Shift+Z)</button>
        <button onClick={actions.clear}>Clear</button>
      </div>
      <div class="row">
        <button class={playback && !playback.keyLabel ? "on" : ""} onClick={actions.togglePlay}>
          {playback ? "■ Stop (P)" : "▶ Play (P)"}
        </button>
        <label>
          Tempo{" "}
          <input class="tempo" type="number" min={30} max={240} value={settings.tempo}
            onChange={(e) => { const t = Number(e.currentTarget.value); if (t >= 30 && t <= 240) actions.setSettings({ tempo: t }); }} />
          <span class="sub"> BPM</span>
        </label>
        <label class="check">
          <input type="checkbox" checked={settings.loop} onChange={(e) => { actions.setSettings({ loop: e.currentTarget.checked }); e.currentTarget.blur(); }} />
          Loop
        </label>
        <label>
          Transpose{" "}
          <select value={session.home.tonic} onChange={blurAfter((v) => actions.transposeTo(Number(v)))}>
            {TONICS.map((t) => <option value={t}>{tonicName({ tonic: t, mode: session.home.mode })}</option>)}
          </select>
        </label>
        <span class="group">
          <button class={playback?.keyLabel ? "on" : ""} onClick={() => (playback?.keyLabel ? actions.togglePlay() : actions.playAllKeys())}>
            {playback?.keyLabel ? "■ Stop all keys" : "▶ All 12 keys"}
          </button>
          <select value={settings.keyOrder} onChange={blurAfter((v) => actions.setSettings({ keyOrder: v as "fourths" }))}>
            <option value="fourths">by fourths</option>
            <option value="chromatic">chromatically</option>
            <option value="random">in random order</option>
          </select>
        </span>
        <span class="spacer" />
        <button onClick={actions.exportMidi}>MIDI</button>
        <button class={st.shareOpen ? "on" : ""} onClick={() => actions.toggleShare()}>Save / load code</button>
        <button onClick={actions.toggleHelp}>Shortcuts (?)</button>
      </div>
      {st.shareOpen && <SharePanel />}
    </header>
  );
}

// Save/load as a pasteable code, so progressions don't depend on the page's URL.
function SharePanel() {
  const st = useStore();
  const code = shareCode(st.session);
  const paste = useRef<HTMLTextAreaElement>(null);
  const escClose = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      actions.toggleShare(false);
    }
  };
  return (
    <div class="share" onKeyDown={escClose}>
      <button class="close" aria-label="Close" onClick={() => actions.toggleShare(false)}>✕</button>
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

export function CurrentPanel() {
  const st = useStore();
  const { selected, flash, draft, playback } = st;
  const session = viewSession(st);
  const step = workingStep(st);
  const prev = previousStep(st);
  const [best, ...others] = step.readings;
  const home = session.home;
  const v = step.voicing;
  const sp = spellingFor(best, home);
  const rows = Array.from({ length: S.MAX_VOICES }, (_, k) => S.MAX_VOICES - 1 - k); // top row first
  const motion = draft || playback ? S.motionBetween(prev?.voicing, v) : step.motion;
  const nudgeBtn = (i: number, delta: number, label: string, locked: boolean) => (
    <button
      aria-label={`Voice ${i + 1} ${delta > 0 ? "up" : "down"} ${Math.abs(delta) === 2 ? "a whole step" : "a half step"}`}
      title={Math.abs(delta) === 1 ? "Half step (Shift-click: whole step)" : "Whole step"}
      disabled={locked || !!playback}
      onClick={(e) => { e.stopPropagation(); actions.nudge(e.shiftKey && Math.abs(delta) === 1 ? delta * 2 : delta, i); }}
    >{label}</button>
  );

  return (
    <section class="current">
      <div class="readout">
        <div class="symbol-line">
          <span class="symbol">{best?.symbol ?? "—"}</span>
          {prev && <Smooth motion={motion} />}
          {playback?.keyLabel ? (
            <span class="big-key">{playback.keyLabel}</span>
          ) : draft ? (
            <span class="draft-tag" title="Enter adds it after the selected step; Shift+Enter replaces the selected step; Esc discards">✎ unsaved edit</span>
          ) : (
            <span class="step-tag">step {session.cursor + 1} of {session.steps.length}</span>
          )}
        </div>
        <div class="also">
          {best?.shorthand && <span class="shorthand">= {best.shorthand}{best.shorthandAlt ? ` or ${best.shorthandAlt}` : ""} </span>}
          {best && omittedText(best).trim()}
          {others.length > 0 && <span> also: {others.map((r) => r.symbol + omittedText(r)).join(", ")}</span>}
        </div>
        <div class="roman">
          {best ? `${best.romanInHome ?? "—"} in ${keyName(home)}` : "No name for these notes"}
          <HandWarning voicing={v} />
        </div>
      </div>

      <table class="stack">
        <thead>
          <tr><th colSpan={2}>Voice stack</th><th></th><th></th><th>degree</th><th>move</th><th>lock</th></tr>
        </thead>
        <tbody>
          {rows.map((i) => {
            if (i >= v.length) return <tr class="empty"><td colSpan={7}></td></tr>;
            const isTop = i === v.length - 1;
            const isBass = i === 0;
            const locked = (isTop && session.locks.top) || (isBass && session.locks.bass);
            const crossed = (i > 0 && v[i] <= v[i - 1]) || (i < v.length - 1 && v[i] >= v[i + 1]);
            const d = motion[i] ?? 0;
            return (
              <tr class={`voice ${i === selected ? "selected" : ""}`} onClick={() => actions.select(i)}>
                <td class="vnum"><span class="chip" style={{ background: VOICE_COLORS[i] }}>{i + 1}</span></td>
                <td class="note">
                  {flash.voices.includes(i) && <span class="flashbar" key={flash.seq} />}
                  {noteName(v[i], home, sp)}
                </td>
                <td class="arrows">
                  {nudgeBtn(i, 2, "▲▲", locked)}
                  {nudgeBtn(i, 1, "▲", locked)}
                  {nudgeBtn(i, -1, "▼", locked)}
                  {nudgeBtn(i, -2, "▼▼", locked)}
                </td>
                <td class="sel">{i === selected ? "◀ selected" : crossed ? <span class="warn">× crossed</span> : ""}</td>
                <td class="degree">{best?.degrees[i] ?? ""}</td>
                <td class="motion">{prev ? (d === 0 ? <span class="held">0 held</span> : motionText(d)) : ""}</td>
                <td class="lock">
                  {(isTop || isBass) && (
                    <button class={locked ? "on" : ""} onClick={(e) => { e.stopPropagation(); actions.toggleLock(isTop ? "top" : "bass"); }}>
                      {locked ? "Locked" : "Lock"} ({isTop ? "L" : "B"})
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div class="draft-actions">
        {draft && !playback && (
          <>
            <button class="primary" onClick={actions.addDraft}>Add as new step (Enter)</button>
            <button onClick={actions.replaceWithDraft}>Replace step {session.cursor + 1} (Shift+Enter)</button>
            <button onClick={actions.discardDraft}>Discard (Esc)</button>
          </>
        )}
      </div>

      <div class="kb-wrap">
        <div class="kb-caption">Keyboard <span class="sub">current = filled · previous = dashed ghost</span></div>
        <Keyboard voicing={v} prev={prev?.voicing} flashVoices={flash.voices} flashSeq={flash.seq} />
      </div>
    </section>
  );
}

function moveSummary(motion: number[], from: number[], to: number[], home: Key) {
  const parts: string[] = [];
  parts.push(motion[0] === 0 ? `bass holds ${noteName(from[0], home)}` : `bass ${noteName(from[0], home)}→${noteName(to[0], home)}`);
  const upper = motion.slice(1).map(Math.abs);
  const moving = upper.filter((d) => d > 0);
  const held = upper.length - moving.length;
  if (moving.length) parts.push(`${moving.length} voice${moving.length > 1 ? "s" : ""} move ≤ ${Math.max(...moving)}`);
  if (held) parts.push(`${held} held`);
  return parts.join(" · ");
}

export function NextPanel() {
  const st = useStore();
  const { mode, next, session } = st;
  const input = useRef<HTMLInputElement>(null);
  const active = mode === "next";
  const c = next.candidates[next.index];
  const from = workingStep(st).voicing;

  useEffect(() => {
    registerChordInput(() => input.current?.focus());
    return () => registerChordInput(null);
  }, []);

  return (
    <section class={`next ${active ? "active" : ""}`}>
      <h2>Next chord <span class="sub">(N)</span></h2>
      <input
        ref={input}
        class="chord-input"
        placeholder="type a chord, e.g. F#m7b5"
        value={next.text}
        spellcheck={false}
        autocomplete="off"
        onFocus={() => useStore.getState().mode !== "next" && actions.openNext()}
        onInput={(e) => actions.setNextText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            actions.submitNext();
            if (useStore.getState().next.candidates.length) e.currentTarget.blur();
          } else if (e.key === "Escape") {
            e.preventDefault();
            actions.cancelNext();
            e.currentTarget.blur();
          }
        }}
      />
      <Picker />
      <div class="cands">
        {c ? (
          <>
            <div class="cand-head">
              <button onClick={() => actions.cycleCandidate(-1)} aria-label="Previous candidate">◀</button>
              {next.candidates.map((x, i) => (
                <button class={`chip-btn ${i === next.index ? "on" : ""}`} onClick={() => actions.pickCandidate(i)}
                  title={`${SMOOTH_LABEL[x.label].word}${spanWarning(x.voicing) ? " · wide for two hands" : ""}`}>
                  {i + 1} <span class={`smooth-${x.label}`}>{SMOOTH_LABEL[x.label].shape}</span>{spanWarning(x.voicing) ? " ✋" : ""}
                </button>
              ))}
              <button onClick={() => actions.cycleCandidate(1)} aria-label="Next candidate">▶</button>
              <Smooth motion={c.motion} />
            </div>
            <div class="cand-notes"><strong>{next.symbol}</strong> {voicingText(c.voicing, session.home, next.hint ? readingsFor(c.voicing, session.home, next.hint)[0] : undefined)}</div>
            <div class="cand-detail">
              {moveSummary(c.motion, from, c.voicing, session.home)}
              {c.omitted.length > 0 && <span> · {c.omitted.join(", ")} omitted</span>}
              {" "}<HandWarning voicing={c.voicing} />
            </div>
            <div class="cand-actions">
              <button class="primary" onClick={actions.commitNext}>Commit (Enter)</button>
              <button onClick={actions.cancelNext}>Cancel (Esc)</button>
            </div>
          </>
        ) : (
          <div class="cand-empty">{active ? "Press Enter to voice the chord from the current one." : "Press N to choose the next chord."}</div>
        )}
      </div>
      <div class={`inline-msg ${next.error ? "error" : ""}`}>{next.error ?? next.note ?? ""}</div>
    </section>
  );
}

function Picker() {
  const { pick } = useStore();
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    registerPicker(() => first.current?.focus());
    return () => registerPicker(null);
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" && useStore.getState().next.candidates.length) {
      e.preventDefault();
      actions.commitNext();
      (e.currentTarget as HTMLElement).blur();
    }
  };
  return (
    <div class="picker">
      or
      <select ref={first} value={pick.degree} onKeyDown={onKey} onChange={(e) => actions.setPick({ degree: Number(e.currentTarget.value) })} aria-label="Degree">
        {DEGREES.map((d) => <option value={d.semis}>{d.label}</option>)}
      </select>
      <select value={pick.quality} onKeyDown={onKey} onChange={(e) => actions.setPick({ quality: e.currentTarget.value })} aria-label="Quality">
        {PICKER_QUALITIES.map((q) => <option value={q.key}>{q.display || "maj"}</option>)}
      </select>
      of
      <select value={pick.of} onKeyDown={onKey} onChange={(e) => actions.setPick({ of: Number(e.currentTarget.value) })} aria-label="Of degree">
        {OF_DEGREES.map((o) => <option value={o.semis}>{o.label}</option>)}
      </select>
      <span class="pick-label">{pickLabel(pick)}</span>
    </div>
  );
}

export function HomePanel() {
  const st = useStore();
  const step = workingStep(st);
  const home = viewSession(st).home;
  const fns = useMemo(() => homeFunctions(step.readings, home), [step, home.tonic, home.mode]);
  const busy = !!st.playback;
  return (
    <section class="home">
      <h2>Where could this be home? <span class="sub">▶ hear · Commit adds the cadence</span></h2>
      <div class="home-rows">
        {Array.from({ length: 6 }, (_, i) => {
          const f = fns[i];
          if (!f) return <div class="home-row" />;
          const isHome = f.key.tonic === home.tonic && f.key.mode === home.mode;
          const reading = step.readings[f.reading];
          return (
            <div class={`home-row filled ${isHome ? "is-home" : ""}`}>
              <span class="fn">
                <strong>{f.label}</strong> in {keyName(f.key)}
                {isHome && <span class="sub"> (home)</span>}
                {f.reading > 0 && <span class="sub"> as {reading.symbol}</span>}
              </span>
              {f.kind !== "tonic" && (
                <>
                  <button disabled={busy} title="Hear the cadence without adding it" onClick={() => actions.previewCadence(f)}>▶</button>
                  <button disabled={busy} onClick={() => actions.commitCadence(f)}>Commit</button>
                </>
              )}
            </div>
          );
        })}
        {!fns.length && <div class="placeholder">No strong function in any key — try naming it differently.</div>}
      </div>
    </section>
  );
}

export function HintBar() {
  const st = useStore();
  const { mode, selected, next, message, pendingHome, started, draft, playback } = st;
  let hints: string;
  if (playback) hints = "P or Esc stop";
  else if (mode === "next")
    hints = next.candidates.length ? "← → or 1–6 audition candidates · Enter commit · Esc cancel · click the input to retype" : "Type a chord · Enter voice it · Esc back to nudge";
  else if (draft) hints = `Enter add as new step · Shift+Enter replace step · Esc discard · ↑↓ keep moving voice ${selected + 1}`;
  else hints = `↑↓ move voice ${selected + 1} · Shift = whole step · ←→ steps · N next chord · F function picker · P play · D drone · ? all keys`;
  const lat = started ? latencyMs() : null;
  return (
    <footer class="hintbar">
      {pendingHome ? (
        <span class="ask">
          Change home to {keyName(pendingHome)}:{" "}
          <button class="primary" onClick={() => actions.resolveHome("transpose")}>Transpose (notes move)</button>
          <button onClick={() => actions.resolveHome("reinterpret")}>Reinterpret (notes stay)</button>
          <button onClick={() => actions.resolveHome("cancel")}>Cancel</button>
        </span>
      ) : (
        <span>
          {message && <span class="notice">{message} · </span>}
          {hints}
        </span>
      )}
      <span class="latency">{lat !== null ? `output latency ≈ ${lat} ms` : ""}</span>
    </footer>
  );
}
