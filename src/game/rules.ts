import { TERMS, emptyBoard } from "./geometry";
import type { Kind, Spin } from "./geometry";

export const RULES_VERSION = 1;
export const MODES = [
  "marathon",
  "classic",
  "sprint",
  "blitz",
  "zen",
  "daily",
  "custom",
] as const;
export type Mode = (typeof MODES)[number];
export type Randomizer = "seven" | "deck" | "random";
export const PRESETS = ["empty", "well", "stairs"] as const;
export type Preset = (typeof PRESETS)[number];
export interface GameConfig {
  mode: Mode;
  seed: string;
  rules: "classic" | "modern";
  randomizer: Randomizer;
  level: number;
  progression: boolean;
  endless: boolean;
  countdown: number;
  hold: boolean;
  halfTurn: boolean;
  preview: number;
  gravity: number | null;
  lockDelay: number;
  clearDelay: number;
  spawnDelay: number;
  preset: Preset;
  buffer: boolean;
  initialRotate: boolean;
  initialHold: boolean;
}

export const isPractice = (mode: Mode) => mode === "zen" || mode === "custom";

export function configFor(
  mode: Mode,
  seed: string,
  options: Partial<GameConfig> = {},
): GameConfig {
  const practice = isPractice(mode);
  const classic =
    mode === "classic" || (mode === "custom" && options.rules === "classic");
  const standard = mode === "daily" || mode === "sprint" || mode === "blitz";
  const buffer = options.buffer ?? true;
  return {
    mode,
    seed,
    rules: classic ? "classic" : "modern",
    randomizer: practice
      ? (options.randomizer ?? (classic ? "deck" : "seven"))
      : classic
        ? "deck"
        : "seven",
    level: standard
      ? 1
      : Math.max(
          classic ? 0 : 1,
          Math.min(
            classic && !practice ? 9 : 15,
            options.level ?? (classic ? 0 : 1),
          ),
        ),
    progression: standard
      ? mode !== "sprint"
      : (options.progression ?? mode !== "zen"),
    endless: mode === "marathon" && (options.endless ?? false),
    countdown: options.countdown ?? 3000,
    hold: !classic && (practice ? (options.hold ?? true) : true),
    halfTurn:
      !classic && (mode === "daily" ? false : (options.halfTurn ?? false)),
    preview: practice
      ? (options.preview ?? (classic ? 1 : 5))
      : classic
        ? 1
        : 5,
    gravity: practice
      ? options.gravity === undefined
        ? mode === "zen"
          ? 0
          : null
        : options.gravity
      : null,
    lockDelay: practice ? (options.lockDelay ?? 500) : 500,
    clearDelay: practice ? (options.clearDelay ?? 130) : 130,
    spawnDelay: practice ? (options.spawnDelay ?? 0) : 0,
    preset: practice ? (options.preset ?? "empty") : "empty",
    buffer,
    initialRotate: buffer && !classic && (options.initialRotate ?? true),
    initialHold: buffer && !classic && (options.initialHold ?? true),
  };
}

export function seedOf(seed: string) {
  let hash = 2166136261;
  for (const character of seed)
    hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  return hash >>> 0;
}

export function seededRandom(seed: string) {
  let state = seedOf(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function pieceSource(randomizer: Randomizer, nextRandom: () => number) {
  const bag: Kind[] = [];
  return () => {
    if (randomizer === "random")
      return TERMS[Math.floor(nextRandom() * TERMS.length)];
    if (bag.length === 0) {
      for (let i = 0; i < (randomizer === "deck" ? 4 : 1); i++)
        bag.push(...TERMS);
      for (let i = bag.length - 1; i > 0; i--) {
        const swap = Math.floor(nextRandom() * (i + 1));
        [bag[i], bag[swap]] = [bag[swap], bag[i]];
      }
    }
    return bag.pop() as Kind;
  };
}

export function startingBoard(preset: Preset) {
  const board = emptyBoard();
  if (preset === "well") {
    for (let y = 20; y < 24; y++) {
      for (let x = 0; x < 9; x++) board[y][x] = "J";
    }
  } else if (preset === "stairs") {
    for (let x = 0; x < 10; x++) {
      for (let step = 0; step < x % 5; step++) board[23 - step][x] = "S";
    }
  }
  return board;
}

export function gravityMs(config: GameConfig, level: number) {
  if (config.gravity === 0) return Infinity;
  if (config.gravity !== null) return config.gravity;
  if (config.rules === "classic")
    return Math.max(8, Math.round(620 * 0.74 ** level));
  return Math.max(
    5,
    Math.round(1000 * (0.8 - 0.007 * (level - 1)) ** (level - 1)),
  );
}

export const targetFor = (config: GameConfig) =>
  config.mode === "marathon" && !config.endless
    ? 150
    : config.mode === "sprint"
      ? 40
      : config.mode === "daily"
        ? 60
        : null;
export const timeLimit = (mode: Mode) => (mode === "blitz" ? 120_000 : null);

export function levelFor(
  config: GameConfig,
  lines: number,
  elapsed: number,
  progression: boolean,
) {
  if (!progression) return config.level;
  const increase =
    config.mode === "blitz"
      ? Math.floor(elapsed / 20_000)
      : Math.floor(lines / (config.rules === "classic" ? 8 : 10));
  return Math.min(15, config.level + increase);
}

export function pointsFor(
  classic: boolean,
  lines: number,
  spin: Spin,
  level: number,
  combo: number,
  chained: boolean,
  perfect: boolean,
) {
  if (classic)
    return ([0, 60, 180, 420, 1000][lines] ?? lines * 250) * (level + 1);
  const base =
    spin === "full"
      ? [400, 800, 1200, 1600]
      : spin === "mini"
        ? [100, 200, 400]
        : [0, 100, 300, 500, 800];
  const clear = (base[lines] ?? 1600 + lines * 200) * (chained ? 1.5 : 1);
  const perfectBonus = perfect
    ? ([0, 800, 1200, 1800, 2000][lines] ?? 2000)
    : 0;
  return (clear + Math.max(0, combo) * 50 + perfectBonus) * level;
}
