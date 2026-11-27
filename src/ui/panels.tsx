import { useEffect, useMemo, useRef } from "preact/hooks";
import { latencyMs } from "../audio/engine";
import { readingsFor } from "../theory/detect";
import { spanWarning } from "../theory/hands";
import { actions, previousStep, registerChordInput, registerPicker, useStore, viewSession, workingStep } from "../store";
import { homeFunctions } from "../theory/functions";
import { DEGREES, OF_DEGREES, pickLabel } from "../theory/picker";
import { QUALITIES } from "../theory/qualities";
import * as R from "../theory/rhythm";
import * as S from "../theory/session";
import { smoothness } from "../theory/search";
import { keyName, noteName, tonicName } from "../theory/spell";
import type { Key, Voicing } from "../theory/types";
import { Keyboard } from "./canvases";
import { SharePanel, TunePanel } from "./floating";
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
        <label title="For display and MIDI export; lengths are counted in beats">
          Meter{" "}
          <select value={R.meterName(session.meter)} onChange={blurAfter((v) => actions.setMeter(R.METERS.find((m) => R.meterName(m) === v)!))}>
            {R.METERS.map((m) => <option value={R.meterName(m)}>{R.meterName(m)}</option>)}
          </select>
        </label>
        <button class={settings.metronome ? "on" : ""} onClick={(e) => { actions.toggleMetronome(); e.currentTarget.blur(); }}
          title="Click each beat, accenting each bar; it runs on its own and restarts from the top when the progression plays (M)">Metronome (M)</button>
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
        <button class={st.panel === "tune" ? "on" : ""} onClick={() => actions.togglePanel("tune")}>Tune by ear</button>
        <button class={st.panel === "share" ? "on" : ""} onClick={() => actions.togglePanel("share")}>Save / load code</button>
        <button onClick={actions.toggleHelp}>Shortcuts (?)</button>
      </div>
      {st.panel === "share" && <SharePanel />}
      {st.panel === "tune" && <TunePanel />}
    </header>
  );
}

// Length and anticipation of the selected step (a draft takes them when added).
function Rhythm() {
  const st = useStore();
  const session = viewSession(st);
  const step = session.steps[session.cursor];
  const beats = R.beatsOf(step);
  const ant = R.anticipationOf(step);
  const off = !!st.playback;
  return (
    <div class="rhythm">
      <span class="sub">Length</span>
      <span class="seg">
        {R.BEAT_CHOICES.map((b) => (
          <button class={`chip-btn ${b === beats ? "on" : ""}`} disabled={off} title={`${R.beatsText(b)} beat${b === 1 ? "" : "s"} ([ / ])`}
            onClick={() => actions.setBeats(b)}>{R.beatsText(b)}</button>
        ))}
      </span>
      <span class="sub">beats · at {R.position(R.timeline(session.steps).downbeats[session.cursor], session.meter)}</span>
      <span class="sub push-label">Push</span>
      <span class="seg">
        {R.ANTICIPATIONS.map((a) => (
          <button class={`chip-btn ${a === ant ? "on" : ""}`} disabled={off} onClick={() => actions.setAnticipation(a)}
            title={a ? `Sound this chord an ${R.anticipationName(a)} early, tied over the beat (A)${session.cursor === 0 ? " — on step 1, heard when looping" : ""}` : "On the beat (A)"}>
            {R.anticipationName(a)}
          </button>
        ))}
      </span>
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

      <Rhythm />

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
                <td class="sel">{i === selected ? "◀ selected" : ""}</td>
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
            <button title="Hear the edit after the selected step, as it would be added" onClick={actions.replay}>
              ▶ {session.cursor + 1} → edit (Space)
            </button>
            {session.steps.length > 1 && (
              <button title="Hear the edit in place of the selected step, between its neighbours" onClick={actions.hearInContext}>
                ▶ {[session.cursor > 0 && `${session.cursor}`, "edit", session.cursor < session.steps.length - 1 && `${session.cursor + 2}`].filter(Boolean).join(" → ")} (Shift+Space)
              </button>
            )}
            <span class="sep" />
            <button class="primary" onClick={actions.addDraft}>Add as step {session.cursor + 2} (Enter)</button>
            <button onClick={actions.replaceWithDraft}>Replace {session.cursor + 1} (Shift+Enter)</button>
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
        {QUALITIES.map((q) => <option value={q.key}>{q.display || "maj"}</option>)}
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
  else if (draft) hints = `Space hear from step ${st.session.cursor + 1} · Shift+Space hear in place · Enter add · Shift+Enter replace · Esc discard`;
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
