import { CONTROLS, defaultKeys } from "../game/input";
import type { Handling, Keymap } from "../game/input";
import { MODES, PRESETS, RULES_VERSION, isPractice } from "../game/rules";
import type { Mode, Preset, Randomizer } from "../game/rules";
import { isInteger, objectOf, parseReplay } from "../game/replay";
import type { Replay } from "../game/replay";
import type { Snapshot } from "../game/engine";

export const THEMES = ["paper", "dark", "terminal", "arcade", "mono"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_LABELS: Record<Theme, string> = {
  paper: "Minimal Light",
  dark: "Modern Dark",
  terminal: "Terminal Classic",
  arcade: "Retro Arcade",
  mono: "Monochrome",
};

export interface Settings {
  defaultMode: Mode;
  level: number;
  progress: boolean;
  endless: boolean;
  ghost: boolean;
  ghostOpacity: number;
  ghostStyle: "outline" | "filled";
  preview: number;
  hold: boolean;
  halfTurn: boolean;
  countdown: boolean;
  autoPause: boolean;
  confirm: boolean;
  buffer: boolean;
  irs: boolean;
  ihs: boolean;
  handling: Handling;
  theme: Theme;
  grid: boolean;
  borders: boolean;
  particles: boolean;
  dropEffect: boolean;
  lineEffect: boolean;
  shake: boolean;
  intensity: number;
  reduced: boolean;
  scale: number;
  master: number;
  effects: number;
  music: number;
  mute: boolean;
  movementAudio: boolean;
  rotationAudio: boolean;
  touch: "auto" | "on" | "off";
  touchLayout: "standard" | "mirror";
  gestures: boolean;
  keys: { classic: Keymap; modern: Keymap };
}

export const defaultSettings = (): Settings => ({
  defaultMode: "marathon",
  level: 1,
  progress: true,
  endless: false,
  ghost: true,
  ghostOpacity: 50,
  ghostStyle: "outline",
  preview: 5,
  hold: true,
  halfTurn: false,
  countdown: true,
  autoPause: true,
  confirm: true,
  buffer: true,
  irs: true,
  ihs: true,
  handling: {
    das: 130,
    arr: 30,
    softInterval: 25,
    carry: true,
    opposite: "last",
    resetDirection: true,
  },
  theme: "paper",
  grid: true,
  borders: true,
  particles: true,
  dropEffect: true,
  lineEffect: true,
  shake: false,
  intensity: 70,
  reduced: false,
  scale: 100,
  master: 55,
  effects: 65,
  music: 0,
  mute: false,
  movementAudio: false,
  rotationAudio: true,
  touch: "auto",
  touchLayout: "standard",
  gestures: false,
  keys: { classic: defaultKeys("classic"), modern: defaultKeys("modern") },
});

const numberOr = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) => (isInteger(value, min, max) ? value : fallback);
const choice = <T extends string>(
  value: unknown,
  list: readonly T[],
  fallback: T,
) => list.find((item) => item === value) ?? fallback;
const bool = (value: unknown, fallback: boolean) =>
  typeof value === "boolean" ? value : fallback;
const physicalKey =
  /^(Key[A-Z]|Digit[0-9]|Numpad[A-Za-z0-9]+|Arrow(Left|Right|Up|Down)|Space|Escape|Shift(Left|Right)|Enter|Backspace|Bracket(Left|Right)|Comma|Period|Slash|Semicolon|Quote|Backquote|Minus|Equal|Backslash|Home|End|Page(Up|Down)|Insert|Delete)$/;
export const validKey = (code: string) => physicalKey.test(code);

function parseKeys(value: unknown, rule: "classic" | "modern"): Keymap {
  const input = objectOf(value);
  const defaults = defaultKeys(rule);
  const used = new Set<string>();
  for (const action of CONTROLS) {
    const list: unknown = input[action];
    const candidates = Array.isArray(list) ? list : defaults[action];
    defaults[action] = candidates
      .filter((code: unknown): code is string => {
        if (typeof code !== "string" || !validKey(code) || used.has(code))
          return false;
        used.add(code);
        return true;
      })
      .slice(0, 3);
  }
  return defaults;
}

export function parseSettings(value: unknown): Settings {
  const v = objectOf(value);
  const defaults = defaultSettings();
  const handling = objectOf(v.handling);
  const blend = {
    ...defaults,
    handling: {
      das: numberOr(handling.das, defaults.handling.das, 0, 500),
      arr: numberOr(handling.arr, defaults.handling.arr, 0, 250),
      softInterval: numberOr(
        handling.softInterval,
        defaults.handling.softInterval,
        0,
        250,
      ),
      carry: bool(handling.carry, defaults.handling.carry),
      resetDirection: bool(
        handling.resetDirection,
        defaults.handling.resetDirection,
      ),
      opposite: choice(
        handling.opposite,
        ["neutral", "last"],
        defaults.handling.opposite,
      ),
    },
  };
  const toggles = [
    "progress",
    "endless",
    "ghost",
    "hold",
    "halfTurn",
    "countdown",
    "autoPause",
    "confirm",
    "buffer",
    "irs",
    "ihs",
    "grid",
    "borders",
    "particles",
    "dropEffect",
    "lineEffect",
    "shake",
    "reduced",
    "mute",
    "movementAudio",
    "rotationAudio",
    "gestures",
  ] as const;
  for (const key of toggles) blend[key] = bool(v[key], defaults[key]);
  const percentages = [
    "ghostOpacity",
    "master",
    "effects",
    "music",
    "intensity",
  ] as const;
  for (const key of percentages)
    blend[key] = numberOr(v[key], defaults[key], 0, 100);
  return {
    ...blend,
    defaultMode: choice(v.defaultMode, MODES, defaults.defaultMode),
    theme: choice(v.theme, THEMES, defaults.theme),
    level: numberOr(v.level, defaults.level, 0, 15),
    ghostStyle: choice(
      v.ghostStyle,
      ["outline", "filled"],
      defaults.ghostStyle,
    ),
    preview: numberOr(v.preview, defaults.preview, 0, 8),
    scale: numberOr(v.scale, defaults.scale, 70, 110),
    touch: choice(v.touch, ["auto", "on", "off"], defaults.touch),
    touchLayout: choice(
      v.touchLayout,
      ["standard", "mirror"],
      defaults.touchLayout,
    ),
    keys: {
      classic: parseKeys(objectOf(v.keys).classic, "classic"),
      modern: parseKeys(objectOf(v.keys).modern, "modern"),
    },
  };
}

export interface Practice {
  rules: "modern" | "classic";
  randomizer: Randomizer;
  seed: string;
  level: number;
  speed: "curve" | "fixed" | "off";
  gravity: number;
  lockDelay: number;
  preset: Preset;
  clearDelay: number;
  spawnDelay: number;
  das: number;
  arr: number;
  hold: boolean;
  preview: number;
  ghost: boolean;
  halfTurn: boolean;
}

export function practiceDefaults(
  mode: "zen" | "custom",
  settings: Settings,
): Practice {
  return {
    rules: "modern",
    randomizer: "seven",
    seed: "",
    level: Math.max(1, settings.level),
    speed: mode === "zen" ? "off" : "curve",
    gravity: 500,
    preset: PRESETS[0],
    lockDelay: 500,
    clearDelay: 130,
    spawnDelay: 0,
    das: settings.handling.das,
    arr: settings.handling.arr,
    hold: settings.hold,
    preview: settings.preview,
    ghost: settings.ghost,
    halfTurn: settings.halfTurn,
  };
}

export interface Attempt {
  id: string;
  mode: Mode;
  date: string;
  seed: string;
  rules: number;
  score: number;
  elapsed: number;
  lines: number;
  complete: boolean;
  paused: boolean;
  level: number;
  endless: boolean;
}
export interface Lifetime {
  games: number;
  completed: number;
  elapsed: number;
  lines: number;
  pieces: number;
  score: number;
  keys: number;
  quads: number;
  spins: number;
  perfects: number;
  highest: number;
  sprint: number;
  blitz: number;
}
const initial: Lifetime = {
  games: 0,
  completed: 0,
  elapsed: 0,
  lines: 0,
  pieces: 0,
  score: 0,
  keys: 0,
  quads: 0,
  spins: 0,
  perfects: 0,
  highest: 0,
  sprint: 0,
  blitz: 0,
};

export interface Data {
  settings: Settings;
  lifetime: Lifetime;
  attempts: Attempt[];
  replays: { id: string; date: string; replay: Replay }[];
}
const storageKey = "strata.arcade.v1";

function readData(): Data {
  const empty: Data = {
    settings: defaultSettings(),
    lifetime: { ...initial },
    attempts: [],
    replays: [],
  };
  try {
    const saved = objectOf(
      JSON.parse(localStorage.getItem(storageKey) ?? "null") as unknown,
    );
    if (saved.version !== 1) return empty;
    const stats = objectOf(saved.lifetime);
    for (const name of Object.keys(initial) as (keyof Lifetime)[])
      empty.lifetime[name] = numberOr(
        stats[name],
        0,
        0,
        Number.MAX_SAFE_INTEGER,
      );
    empty.settings = parseSettings(saved.settings);
    if (Array.isArray(saved.attempts)) {
      for (const row of saved.attempts.slice(0, 350) as unknown[]) {
        const item = objectOf(row);
        if (
          typeof item.id !== "string" ||
          typeof item.date !== "string" ||
          !Number.isFinite(Date.parse(item.date)) ||
          typeof item.seed !== "string" ||
          !MODES.some((mode) => mode === item.mode) ||
          !isInteger(item.rules, 1, 100) ||
          !isInteger(item.score, 0, Number.MAX_SAFE_INTEGER) ||
          !isInteger(item.elapsed, 0, Number.MAX_SAFE_INTEGER) ||
          !isInteger(item.lines, 0, Number.MAX_SAFE_INTEGER) ||
          !isInteger(item.level, 0, 15) ||
          typeof item.complete !== "boolean" ||
          typeof item.paused !== "boolean" ||
          typeof item.endless !== "boolean"
        )
          continue;
        empty.attempts.push(item as unknown as Attempt);
      }
    }
    if (Array.isArray(saved.replays)) {
      for (const row of saved.replays.slice(0, 12) as unknown[]) {
        const item = objectOf(row);
        if (
          typeof item.id !== "string" ||
          typeof item.date !== "string" ||
          !Number.isFinite(Date.parse(item.date))
        )
          continue;
        try {
          empty.replays.push({
            id: item.id,
            date: item.date,
            replay: parseReplay(JSON.stringify(item.replay)),
          });
        } catch {
          /* A corrupt replay does not affect other records. */
        }
      }
    }
  } catch {
    /* Local storage can be disabled or its root may be corrupt. */
  }
  return empty;
}

export class DataStore {
  private state = readData();
  private readonly listeners = new Set<() => void>();
  private error = "";
  get = () => this.state;
  getError = () => this.error;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  write(change: Partial<Data>) {
    this.state = { ...this.state, ...change };
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ version: 1, ...this.state }),
      );
      this.error = "";
    } catch {
      this.error =
        "Browser storage is unavailable or full. Changes are available for this visit.";
    }
    for (const listener of this.listeners) listener();
  }

  clearStatistics() {
    this.write({ lifetime: { ...initial } });
  }

  record(id: string, snapshot: Snapshot) {
    if (this.state.attempts.some((entry) => entry.id === id)) return;
    const { stats, config, elapsed } = snapshot;
    const complete = snapshot.phase === "completed";
    const previous = this.state.lifetime;
    const sprint = config.mode === "sprint" && complete;
    this.write({
      lifetime: {
        games: previous.games + 1,
        completed: previous.completed + Number(complete),
        elapsed: previous.elapsed + elapsed,
        lines: previous.lines + stats.lines,
        pieces: previous.pieces + stats.pieces,
        score: previous.score + stats.score,
        keys: previous.keys + stats.keys,
        quads: previous.quads + stats.counts[3],
        spins: previous.spins + stats.spins + stats.minis,
        perfects: previous.perfects + stats.perfects,
        highest: Math.max(previous.highest, stats.score),
        sprint: sprint
          ? Math.min(previous.sprint || Infinity, elapsed)
          : previous.sprint,
        blitz:
          config.mode === "blitz" && complete
            ? Math.max(previous.blitz, stats.score)
            : previous.blitz,
      },
      attempts: retainAttempts([
        {
          id,
          mode: config.mode,
          date: new Date().toISOString(),
          seed: config.seed,
          rules: RULES_VERSION,
          score: stats.score,
          elapsed,
          lines: stats.lines,
          complete,
          paused: snapshot.pausedRun,
          level: config.level,
          endless: config.endless,
        },
        ...this.state.attempts,
      ]),
    });
  }

  saveReplay(id: string, replay: Replay) {
    const validated = parseReplay(JSON.stringify(replay));
    const existing = this.state.replays.filter((entry) => entry.id !== id);
    this.write({
      replays: [
        { id, date: new Date().toISOString(), replay: validated },
        ...existing,
      ].slice(0, 12),
    });
  }
}

function retainAttempts(attempts: Attempt[]) {
  if (attempts.length <= 350) return attempts;
  const keep = new Set(attempts.slice(0, 300).map((run) => run.id));
  for (const mode of MODES.filter(canRank)) {
    for (const run of ranked(
      attempts,
      mode,
      mode === "daily" ? dailySeed() : undefined,
    ).slice(0, 10)) {
      keep.add(run.id);
    }
  }
  return attempts.filter((run) => keep.has(run.id));
}

export function ranked(attempts: Attempt[], mode: Mode, seed?: string) {
  return attempts
    .filter(
      (item) =>
        item.mode === mode &&
        item.rules === RULES_VERSION &&
        (!seed || item.seed === seed) &&
        ((mode !== "sprint" && mode !== "blitz") || item.complete),
    )
    .sort((a, b) =>
      mode === "sprint"
        ? a.elapsed - b.elapsed
        : b.score - a.score || a.elapsed - b.elapsed,
    );
}
export const canRank = (mode: Mode) => !isPractice(mode);
export const dailySeed = () =>
  "strata-" + new Date().toISOString().slice(0, 10);
export const randomSeed = () =>
  Array.from(crypto.getRandomValues(new Uint16Array(3)), (value) =>
    value.toString(16).padStart(4, "0"),
  ).join("");
export const timeLabel = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return (
    String(Math.floor(seconds / 60)).padStart(2, "0") +
    ":" +
    String(seconds % 60).padStart(2, "0") +
    "." +
    String(Math.floor((ms % 1000) / 10)).padStart(2, "0")
  );
};
export const numberLabel = (number: number) => number.toLocaleString("en-US");
export function exportJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
