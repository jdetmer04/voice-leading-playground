// Keyboard map as a pure function, so modes and input focus are testable.

export type KeyAction =
  | { type: "select"; voice: number }
  | { type: "nudge"; delta: number }
  | { type: "openNext"; focus: "input" | "picker" }
  | { type: "replay" }
  | { type: "hearInContext" }
  | { type: "play" }
  | { type: "drone" }
  | { type: "lockTop" }
  | { type: "lockBass" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "help" }
  | { type: "candidate"; delta: number }
  | { type: "pickCandidate"; index: number }
  | { type: "addDraft" }
  | { type: "replaceStep" }
  | { type: "escape" }
  | { type: "deleteStep" }
  | { type: "stepBy"; delta: number }
  | { type: "commit" }
  | { type: "cancel" };

export type KeyEventLike = { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; inInput: boolean; repeat: boolean };
export type KeyContext = { mode: "nudge" | "next"; hasCandidates: boolean; helpOpen: boolean };

export function routeKey(e: KeyEventLike, ctx: KeyContext): KeyAction | null {
  if (ctx.helpOpen) return e.key === "Escape" || e.key === "?" ? { type: "help" } : null;
  // Shortcuts are off while a text input has focus; it handles Enter itself.
  if (e.inInput) return e.key === "Escape" ? { type: "cancel" } : null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === "z") return e.shiftKey ? { type: "redo" } : { type: "undo" };
  if (mod) return null;

  if (ctx.mode === "next") {
    if (e.key === "Escape") return { type: "cancel" };
    if (!ctx.hasCandidates) return null;
    if (e.key === "ArrowLeft") return { type: "candidate", delta: -1 };
    if (e.key === "ArrowRight") return { type: "candidate", delta: 1 };
    if (e.key === "Enter") return { type: "commit" };
    if (/^[1-9]$/.test(e.key)) return { type: "pickCandidate", index: Number(e.key) - 1 };
    return null;
  }

  if (/^[1-6]$/.test(e.key)) return { type: "select", voice: Number(e.key) - 1 };
  switch (e.key) {
    case "ArrowUp":
      return { type: "nudge", delta: e.shiftKey ? 2 : 1 };
    case "ArrowDown":
      return { type: "nudge", delta: e.shiftKey ? -2 : -1 };
    case " ":
      return e.shiftKey ? { type: "hearInContext" } : { type: "replay" };
    case "Enter":
      return e.shiftKey ? { type: "replaceStep" } : { type: "addDraft" };
    case "Escape":
      return { type: "escape" };
    case "Delete":
    case "Backspace":
      return { type: "deleteStep" };
    case "ArrowLeft":
      return { type: "stepBy", delta: -1 };
    case "ArrowRight":
      return { type: "stepBy", delta: 1 };
    case "?":
      return { type: "help" };
  }
  switch (e.key.toLowerCase()) {
    case "n":
      return { type: "openNext", focus: "input" };
    case "f":
      return { type: "openNext", focus: "picker" };
    case "p":
      return { type: "play" };
    case "d":
      return { type: "drone" };
    case "l":
      return { type: "lockTop" };
    case "b":
      return { type: "lockBass" };
  }
  return null;
}
