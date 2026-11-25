// Canvas 2D views, redrawn on change only.

import { useEffect, useRef } from "preact/hooks";
import { useStore, actions, viewSession } from "../store";
import type { Step } from "../theory/types";
import { VOICE_COLORS } from "./format";
import type { Voicing } from "../theory/types";

const LO = 24; // C1
const HI = 84; // C6
const BLACK = new Set([1, 3, 6, 8, 10]);

function setup(canvas: HTMLCanvasElement, w: number, h: number) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function Keyboard({ voicing, prev, flashVoices, flashSeq }: { voicing: Voicing; prev?: Voicing; flashVoices: number[]; flashSeq: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 15;
  const whites: number[] = [];
  for (let m = LO; m <= HI; m++) if (!BLACK.has(m % 12)) whites.push(m);
  const width = whites.length * W;
  const height = 64;

  useEffect(() => {
    const draw = (glow: boolean) => {
      const ctx = setup(ref.current!, width, height);
      const keyX = (m: number) => {
        const wi = whites.findIndex((w) => w >= m);
        return BLACK.has(m % 12) ? wi * W - 4.5 : wi * W;
      };
      const voiceOf = (m: number) => voicing.indexOf(m);
      const prevOf = (m: number) => (prev ? prev.indexOf(m) : -1);
      const mark = (m: number, x: number, y: number, w: number, h: number) => {
        const vi = voiceOf(m);
        const pi = prevOf(m);
        if (vi >= 0) {
          ctx.fillStyle = VOICE_COLORS[vi];
          ctx.fillRect(x + 1.5, y + h - 18, w - 3, 15);
          if (glow && flashVoices.includes(vi)) {
            ctx.strokeStyle = css("--text");
            ctx.lineWidth = 2;
            ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
          }
        } else if (pi >= 0) {
          ctx.strokeStyle = VOICE_COLORS[pi];
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(x + 2, y + h - 17.5, w - 4, 14);
          ctx.setLineDash([]);
        }
      };
      ctx.clearRect(0, 0, width, height);
      for (const m of whites) {
        const x = keyX(m);
        ctx.fillStyle = "#d9dbe0";
        ctx.fillRect(x, 0, W - 1, height);
        mark(m, x, 0, W - 1, height);
        if (m % 12 === 0) {
          ctx.fillStyle = "#555b66";
          ctx.font = "8px system-ui";
          ctx.fillText(`C${m / 12 - 1}`, x + 2, 9);
        }
      }
      for (let m = LO; m <= HI; m++) {
        if (!BLACK.has(m % 12)) continue;
        const x = keyX(m);
        ctx.fillStyle = "#23262c";
        ctx.fillRect(x, 0, 9, 40);
        mark(m, x - 1, 0, 11, 40);
      }
    };
    draw(true);
    const t = window.setTimeout(() => draw(false), 220);
    return () => clearTimeout(t);
  }, [voicing.join(), prev?.join(), flashSeq]);

  return <canvas ref={ref} class="keyboard" aria-label="Keyboard display" />;
}

const COL = 92;

export function History() {
  const st = useStore();
  const session = viewSession(st);
  const draft = st.playback ? null : st.draft;
  const ref = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const { cursor } = session;
  // The unsaved draft is drawn as a dashed column right after the selected step.
  const cols: { step: Step; draft: boolean }[] = session.steps.map((step) => ({ step, draft: false }));
  if (draft) cols.splice(cursor + 1, 0, { step: draft, draft: true });
  const sig = cols.map((c) => c.step.voicing.join() + c.step.readings[0]?.symbol + c.draft).join(";") + "@" + cursor;

  useEffect(() => {
    const height = 108;
    const width = Math.max(wrap.current!.clientWidth, cols.length * COL + 16);
    const ctx = setup(ref.current!, width, height);
    const all = cols.flatMap((c) => c.step.voicing);
    const lo = Math.min(...all) - 1;
    const hi = Math.max(...all) + 1;
    const top = 8;
    const bottom = height - 26;
    const y = (m: number) => bottom - ((m - lo) / Math.max(1, hi - lo)) * (bottom - top);
    const x = (i: number) => 8 + i * COL + COL / 2;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = css("--panel-hi");
    ctx.fillRect(8 + cursor * COL, 0, COL, height);
    ctx.strokeStyle = css("--accent");
    ctx.lineWidth = 1;
    ctx.strokeRect(8.5 + cursor * COL, 0.5, COL - 1, height - 1);
    if (draft) {
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(8.5 + (cursor + 1) * COL, 0.5, COL - 1, height - 1);
      ctx.setLineDash([]);
    }
    for (let i = 0; i < cols.length; i++) {
      const v = cols[i].step.voicing;
      const alpha = (j: number) => (cols[j]?.draft ? 0.6 : 1);
      for (let vi = 0; vi < v.length; vi++) {
        ctx.strokeStyle = VOICE_COLORS[vi];
        ctx.fillStyle = VOICE_COLORS[vi];
        ctx.lineWidth = 2;
        const next = cols[i + 1]?.step.voicing[vi];
        if (next !== undefined) {
          ctx.globalAlpha = Math.min(alpha(i), alpha(i + 1));
          if (cols[i].draft || cols[i + 1].draft) ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(x(i), y(v[vi]));
          ctx.lineTo(x(i + 1), y(next));
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.globalAlpha = alpha(i);
        ctx.beginPath();
        ctx.arc(x(i), y(v[vi]), 2.5, 0, Math.PI * 2);
        ctx.fill();
        // Voice crossing marker
        if (vi > 0 && v[vi] <= v[vi - 1]) {
          ctx.fillStyle = css("--warn");
          ctx.font = "bold 11px system-ui";
          ctx.fillText("×", x(i) + 5, y(v[vi]) + 4);
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = i === cursor ? css("--text") : css("--muted");
      ctx.font = `${i === cursor ? "600 " : cols[i].draft ? "italic " : ""}13px system-ui`;
      ctx.textAlign = "center";
      ctx.fillText(cols[i].draft ? "draft (Enter)" : (cols[i].step.readings[0]?.symbol ?? "—"), x(i), height - 9);
      ctx.textAlign = "left";
      if (i > 0) {
        ctx.fillStyle = css("--muted");
        ctx.fillText("→", 8 + i * COL - 5, height - 9);
      }
    }
    const el = wrap.current!;
    const cx = 8 + cursor * COL;
    if (cx < el.scrollLeft || cx + COL * 2 > el.scrollLeft + el.clientWidth) el.scrollLeft = cx - el.clientWidth / 2;
  }, [sig]);

  const onClick = (e: MouseEvent) => {
    if (st.playback) return;
    const rect = ref.current!.getBoundingClientRect();
    const i = Math.floor((e.clientX - rect.left - 8) / COL);
    if (i < 0 || i >= cols.length || cols[i].draft) return;
    actions.jump(draft && i > cursor ? i - 1 : i);
  };

  return (
    <section class="history">
      <h2>
        History <span class="sub">click a step to select and hear it · ✕ deletes it · {session.steps.length} step{session.steps.length > 1 ? "s" : ""}</span>
      </h2>
      <div class="history-scroll" ref={wrap}>
        <div class="history-inner">
          <canvas ref={ref} onClick={onClick} />
          {!st.playback &&
            cols.map((c, i) =>
              c.draft ? (
                <button class="col-x" style={{ left: `${8 + (i + 1) * COL - 20}px` }} title="Discard the draft (Esc)" aria-label="Discard draft" onClick={actions.discardDraft}>✕</button>
              ) : session.steps.length > 1 ? (
                <button class="col-x" style={{ left: `${8 + (i + 1) * COL - 20}px` }} title={`Delete step ${i + 1 - (draft && i > cursor ? 1 : 0)}`}
                  aria-label={`Delete step ${i + 1}`} onClick={() => actions.deleteStepAt(draft && i > cursor ? i - 1 : i)}>✕</button>
              ) : null,
            )}
        </div>
      </div>
    </section>
  );
}
