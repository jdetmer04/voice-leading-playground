// Ear-tuning: the search weights, smoothness thresholds and hand span as
// sliders. Values live in the config objects the theory modules read, and
// overrides persist in localStorage.

import { HANDS } from "./theory/hands";
import { SMOOTH, WEIGHTS } from "./theory/search";

type Group = "Cost" | "Search" | "Labels" | "Hands";

export type Control = {
  id: string;
  group: Group;
  label: string;
  help: string;
  min: number;
  max: number;
  step: number;
  target: Record<string, number>;
  field: string;
  unit?: "semitones" | "midi";
};

const c = (group: Group, target: Record<string, number>, field: string, label: string, help: string, min: number, max: number, step: number, unit?: Control["unit"]): Control =>
  ({ id: `${group}.${field}`, group, target, field, label, help, min, max, step, unit });

export const CONTROLS: Control[] = [
  c("Cost", WEIGHTS, "motion", "Motion", "Cost per semitone of total voice movement", 0, 3, 0.25),
  c("Cost", WEIGHTS, "leap", "Leap penalty", "Extra cost per semitone the biggest leap goes past the free leap", 0, 6, 0.5),
  c("Cost", WEIGHTS, "leapFree", "Free leap", "Largest single-voice move that costs nothing extra", 0, 5, 1, "semitones"),
  c("Cost", WEIGHTS, "mud", "Mud", "Cost per close interval low in the register", 0, 10, 0.5),
  c("Cost", WEIGHTS, "register", "Register pull", "Cost per semitone the upper voices drift past the free zone", 0, 4, 0.25),
  c("Cost", WEIGHTS, "registerCenter", "Register center", "Where the upper voices are pulled toward", 55, 74, 1, "midi"),
  c("Cost", WEIGHTS, "registerFree", "Free zone", "How far from the center the upper voices can sit at no cost", 0, 12, 1, "semitones"),
  c("Cost", WEIGHTS, "doubling", "Doubling", "Cost per doubled tone", 0, 6, 0.5),
  c("Search", WEIGHTS, "upperWindow", "Reach", "How far each upper voice may move when searching", 3, 12, 1, "semitones"),
  c("Labels", SMOOTH, "smoothMax", "Smooth up to", "Biggest move still labeled ● Smooth", 1, 4, 1, "semitones"),
  c("Labels", SMOOTH, "leapMax", "Leap up to", "Biggest move still labeled ▲ Leap (beyond is ■ Jump)", 3, 9, 1, "semitones"),
  c("Labels", SMOOTH, "jumpTotal", "Jump if total over", "Total motion that makes any move a ■ Jump", 6, 30, 1, "semitones"),
  c("Hands", HANDS, "maxSpan", "Hand span", "Widest reach per hand before the ✋ warning", 10, 19, 1, "semitones"),
];

export const DEFAULTS: Record<string, number> = Object.fromEntries(CONTROLS.map((x) => [x.id, x.target[x.field]]));

const KEY = "vlp.tuning";

export const valueOf = (x: Control) => x.target[x.field];

export function setValue(x: Control, v: number) {
  x.target[x.field] = v;
  save();
}

export const isChanged = (x: Control) => valueOf(x) !== DEFAULTS[x.id];

export function resetAll() {
  for (const x of CONTROLS) x.target[x.field] = DEFAULTS[x.id];
  save();
}

function save() {
  const changed = Object.fromEntries(CONTROLS.filter(isChanged).map((x) => [x.id, valueOf(x)]));
  try {
    if (Object.keys(changed).length) localStorage.setItem(KEY, JSON.stringify(changed));
    else localStorage.removeItem(KEY);
  } catch {
    /* tuning just won't persist */
  }
}

export function loadTuning() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    for (const x of CONTROLS) {
      const v = saved[x.id];
      if (typeof v === "number" && v >= x.min && v <= x.max) x.target[x.field] = v;
    }
  } catch {
    /* keep defaults */
  }
}

// The changed values as source, to paste over the defaults once they sound right.
export function asCode(): string {
  const lines = (target: object, name: string) => {
    const changed = CONTROLS.filter((x) => x.target === target && isChanged(x));
    return changed.length ? `// ${name}\n` + changed.map((x) => `  ${x.field}: ${valueOf(x)},`).join("\n") : "";
  };
  return [lines(WEIGHTS, "WEIGHTS (src/theory/search.ts)"), lines(SMOOTH, "SMOOTH (src/theory/search.ts)"), lines(HANDS, "HANDS (src/theory/hands.ts)")]
    .filter(Boolean)
    .join("\n") || "// All values are at their defaults";
}
