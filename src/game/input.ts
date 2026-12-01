import type { Action } from "./engine";

export const CONTROLS = [
  "left",
  "right",
  "soft",
  "cw",
  "ccw",
  "half",
  "drop",
  "hold",
  "pause",
  "restart",
  "progression",
  "menu",
  "fullscreen",
] as const;
export type Control = (typeof CONTROLS)[number];
export type Keymap = Record<Control, string[]>;
export const CONTROL_LABEL: Record<Control, string> = {
  left: "Move left",
  right: "Move right",
  soft: "Soft drop",
  cw: "Rotate clockwise",
  ccw: "Rotate counterclockwise",
  half: "Rotate 180°",
  drop: "Hard drop",
  hold: "Hold piece",
  pause: "Pause / resume",
  restart: "Restart",
  progression: "Toggle progression",
  menu: "Return to arcade",
  fullscreen: "Fullscreen",
};
const modern: Keymap = {
  left: ["ArrowLeft"],
  right: ["ArrowRight"],
  soft: ["ArrowDown"],
  cw: ["ArrowUp", "KeyX"],
  ccw: ["KeyZ"],
  half: ["KeyA"],
  drop: ["Space"],
  hold: ["KeyC", "ShiftLeft"],
  pause: ["KeyP", "Escape"],
  restart: ["KeyR"],
  progression: [],
  menu: ["KeyQ"],
  fullscreen: ["KeyF"],
};
const classic: Keymap = {
  ...modern,
  left: ["ArrowLeft", "KeyH"],
  right: ["ArrowRight", "KeyL"],
  soft: ["ArrowDown", "KeyJ"],
  cw: ["KeyX"],
  ccw: ["ArrowUp", "KeyK", "KeyZ"],
  half: [],
  hold: [],
  pause: ["KeyP"],
  progression: ["KeyM"],
  menu: ["KeyQ", "Escape"],
};
export const defaultKeys = (rules: "classic" | "modern"): Keymap =>
  structuredClone(rules === "classic" ? classic : modern);

export function keyLabel(code: string) {
  return (
    (
      {
        ArrowLeft: "←",
        ArrowRight: "→",
        ArrowUp: "↑",
        ArrowDown: "↓",
        Space: "Space",
        Escape: "Esc",
        ShiftLeft: "L Shift",
        ShiftRight: "R Shift",
      } as Record<string, string>
    )[code] ?? code.replace(/^(Key|Digit)/, "")
  );
}

export interface Handling {
  das: number;
  arr: number;
  softInterval: number;
  carry: boolean;
  opposite: "last" | "neutral";
  resetDirection: boolean;
}

type Direction = "left" | "right";
const isDirection = (control: Control): control is Direction =>
  control === "left" || control === "right";
const isGameAction = (
  control: Control,
): control is Exclude<Control, "pause" | "restart" | "menu" | "fullscreen"> =>
  control !== "pause" &&
  control !== "restart" &&
  control !== "menu" &&
  control !== "fullscreen";

export class InputRepeater {
  private readonly held = new Map<string, Control>();
  private horizontal: Direction | null = null;
  private horizontalAt = Infinity;
  private softAt = Infinity;
  private clock = 0;
  private readonly deadlines: Record<Direction, number> = {
    left: Infinity,
    right: Infinity,
  };

  constructor(
    public handling: Handling,
    private readonly send: (action: Action, press: boolean) => void,
  ) {}

  down(id: string, control: Control) {
    if (!isGameAction(control) || this.held.has(id)) return;
    const already = this.contains(control);
    this.held.set(id, control);
    if (isDirection(control)) {
      this.select(!already ? control : this.horizontal);
      if (!already && this.horizontal === control) this.send(control, true);
    } else if (control === "soft") {
      if (!already) {
        this.softAt = this.handling.softInterval
          ? this.clock + this.handling.softInterval
          : Infinity;
        this.send(this.handling.softInterval ? "soft" : "floor", true);
      }
    } else if (!already) this.send(control, true);
  }

  up(id: string) {
    const control = this.held.get(id);
    if (!control) return;
    this.held.delete(id);
    if (isDirection(control) && !this.contains(control)) {
      this.deadlines[control] = Infinity;
      const before = this.horizontal;
      this.select(null);
      if (before !== this.horizontal && this.horizontal)
        this.send(this.horizontal, false);
    }
    if (control === "soft" && !this.contains("soft")) this.softAt = Infinity;
  }

  advance(delta: number, advanceGame: (ms: number) => void) {
    if (!Number.isFinite(delta) || delta < 0) return;
    const end = this.clock + delta;
    while (Math.min(this.horizontalAt, this.softAt) <= end) {
      const next = Math.min(this.horizontalAt, this.softAt);
      const step = next - this.clock;
      this.clock = next;
      advanceGame(step);
      if (this.horizontalAt <= next && this.horizontal) {
        const action = this.handling.arr
          ? this.horizontal
          : this.horizontal === "left"
            ? "wallLeft"
            : "wallRight";
        this.horizontalAt = next + (this.handling.arr || 8);
        this.send(action, false);
      }
      if (this.softAt <= next) {
        this.softAt = next + this.handling.softInterval;
        this.send("soft", false);
      }
    }
    const remainder = end - this.clock;
    this.clock = end;
    advanceGame(remainder);
  }

  spawn() {
    if (this.horizontal && !this.handling.carry)
      this.horizontalAt = this.clock + this.handling.das;
    if (this.contains("soft") && this.handling.softInterval === 0)
      this.send("floor", false);
  }

  reset() {
    this.held.clear();
    this.horizontal = null;
    this.horizontalAt =
      this.softAt =
      this.deadlines.left =
      this.deadlines.right =
        Infinity;
  }

  private contains(control: Control) {
    return [...this.held.values()].includes(control);
  }

  private select(preferred: Direction | null) {
    const before = this.horizontal;
    const available = [...this.held.values()].filter(isDirection);
    if (
      this.handling.opposite === "neutral" &&
      available.includes("left") &&
      available.includes("right")
    )
      this.horizontal = null;
    else this.horizontal = preferred ?? available.at(-1) ?? null;
    if (before === this.horizontal) return;
    if (before && available.includes(before))
      this.deadlines[before] = this.horizontalAt;
    const prior = this.horizontal ? this.deadlines[this.horizontal] : Infinity;
    this.horizontalAt = this.horizontal
      ? !this.handling.resetDirection && Number.isFinite(prior)
        ? Math.max(prior, this.clock)
        : this.clock + this.handling.das
      : Infinity;
  }
}
