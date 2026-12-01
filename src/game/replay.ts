import { ACTIONS, GameEngine, MAX_COMMANDS, terminal } from "./engine";
import type { Action, Command, Snapshot } from "./engine";
import { MODES, PRESETS, RULES_VERSION, seedOf } from "./rules";
import type { GameConfig } from "./rules";

const REPLAY_VERSION = 1;
const ENGINE_VERSION = 1;
export const MAX_REPLAY_BYTES = 1_000_000;
const MAX_TIME = 4 * 60 * 60 * 1000;

export interface Replay {
  schema: typeof REPLAY_VERSION;
  engine: typeof ENGINE_VERSION;
  rules: typeof RULES_VERSION;
  config: GameConfig;
  commands: Command[];
  duration: number;
  paused: boolean;
  summary: {
    score: number;
    lines: number;
    elapsed: number;
    pieces: number;
    phase: string;
    checksum: number;
  };
}

export function objectOf(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export const isInteger = (
  value: unknown,
  min: number,
  max: number,
): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= min &&
  value <= max;

function oneOf<T extends string>(
  value: unknown,
  set: readonly T[],
): value is T {
  return typeof value === "string" && set.some((option) => option === value);
}

function checkConfig(value: unknown): GameConfig {
  const v = objectOf(value);
  if (
    !oneOf(v.mode, MODES) ||
    !oneOf(v.rules, ["classic", "modern"]) ||
    !oneOf(v.randomizer, ["seven", "deck", "random"]) ||
    !oneOf(v.preset, PRESETS) ||
    typeof v.seed !== "string" ||
    !v.seed.trim() ||
    v.seed.length > 64 ||
    !isInteger(v.level, v.rules === "classic" ? 0 : 1, 15) ||
    !isInteger(v.countdown, 0, 5000) ||
    !isInteger(v.preview, 0, 8) ||
    !(v.gravity === null || v.gravity === 0 || isInteger(v.gravity, 5, 5000)) ||
    !isInteger(v.lockDelay, 0, 2000) ||
    !isInteger(v.clearDelay, 0, 1000) ||
    !isInteger(v.spawnDelay, 0, 1000) ||
    typeof v.progression !== "boolean" ||
    typeof v.endless !== "boolean" ||
    typeof v.hold !== "boolean" ||
    typeof v.halfTurn !== "boolean" ||
    typeof v.buffer !== "boolean" ||
    typeof v.initialRotate !== "boolean" ||
    typeof v.initialHold !== "boolean"
  ) {
    throw new Error("The replay contains invalid game rules.");
  }
  return {
    mode: v.mode,
    rules: v.rules,
    randomizer: v.randomizer,
    preset: v.preset,
    seed: v.seed,
    level: v.level,
    countdown: v.countdown,
    preview: v.preview,
    gravity: v.gravity,
    lockDelay: v.lockDelay,
    clearDelay: v.clearDelay,
    spawnDelay: v.spawnDelay,
    progression: v.progression,
    endless: v.endless,
    hold: v.hold,
    halfTurn: v.halfTurn,
    buffer: v.buffer,
    initialRotate: v.initialRotate,
    initialHold: v.initialHold,
  };
}

function summarize(snapshot: Snapshot, elapsed: number): Replay["summary"] {
  const { score, lines, pieces } = snapshot.stats;
  const { phase, board, active, next, hold } = snapshot;
  return {
    score,
    lines,
    pieces,
    elapsed,
    phase,
    checksum: seedOf(
      JSON.stringify([board, active, next, hold, snapshot.stats, phase]),
    ),
  };
}

export function capture(engine: GameEngine): Replay {
  const snapshot = engine.getSnapshot();
  if (!terminal(snapshot.phase))
    throw new Error("Finish the run before saving a replay.");
  const commands = engine.getCommands();
  if (commands.length > MAX_COMMANDS || engine.time > MAX_TIME)
    throw new Error("This run exceeds the replay recording limit.");
  return {
    schema: REPLAY_VERSION,
    engine: ENGINE_VERSION,
    rules: RULES_VERSION,
    config: engine.config,
    commands,
    duration: engine.time,
    paused: snapshot.pausedRun,
    summary: summarize(snapshot, engine.elapsed),
  };
}

export function parseReplay(data: string): Replay {
  if (data.length > MAX_REPLAY_BYTES)
    throw new Error("This replay exceeds the 1 MB limit.");
  const v = objectOf(JSON.parse(data) as unknown);
  if (
    v.schema !== REPLAY_VERSION ||
    v.engine !== ENGINE_VERSION ||
    v.rules !== RULES_VERSION
  )
    throw new Error("This replay uses an unsupported version.");
  const config = checkConfig(v.config);
  const summary = objectOf(v.summary);
  if (
    !isInteger(v.duration, 0, MAX_TIME) ||
    typeof v.paused !== "boolean" ||
    !Array.isArray(v.commands) ||
    v.commands.length > MAX_COMMANDS ||
    !isInteger(summary.score, 0, Number.MAX_SAFE_INTEGER) ||
    !isInteger(summary.lines, 0, 1_000_000) ||
    !isInteger(summary.pieces, 0, 1_000_000) ||
    !isInteger(summary.elapsed, 0, v.duration) ||
    !isInteger(summary.checksum, 0, 0xffffffff) ||
    !oneOf(summary.phase, ["game-over", "completed"])
  )
    throw new Error("The replay metadata is invalid.");
  let last = 0;
  const commands: Command[] = v.commands.map((input: unknown) => {
    const command = objectOf(input);
    if (
      !isInteger(command.at, last, v.duration as number) ||
      !oneOf(command.action, ACTIONS) ||
      typeof command.press !== "boolean"
    )
      throw new Error("Invalid replay command or timestamp.");
    last = command.at;
    return {
      at: command.at,
      action: command.action as Action,
      press: command.press,
    };
  });
  const replay: Replay = {
    schema: REPLAY_VERSION,
    engine: ENGINE_VERSION,
    rules: RULES_VERSION,
    config,
    commands,
    duration: v.duration,
    paused: v.paused,
    summary: {
      score: summary.score,
      lines: summary.lines,
      elapsed: summary.elapsed,
      pieces: summary.pieces,
      phase: summary.phase,
      checksum: summary.checksum,
    },
  };
  return replay;
}

export class ReplayPlayer {
  readonly engine: GameEngine;
  private index = 0;
  private position = 0;
  private started = false;

  constructor(readonly replay: Replay) {
    this.engine = new GameEngine(replay.config, false);
  }

  get done() {
    return this.started && this.position >= this.replay.duration;
  }

  advance(delta: number) {
    if (!Number.isFinite(delta) || delta < 0) return;
    this.started = true;
    const nextPosition = Math.min(this.replay.duration, this.position + delta);
    const target = Math.floor(nextPosition + 1e-8);
    while (
      this.index < this.replay.commands.length &&
      this.replay.commands[this.index].at <= target
    ) {
      const { at, action, press } = this.replay.commands[this.index++];
      this.advanceEngine(at);
      this.engine.dispatch(action, press);
    }
    this.advanceEngine(target);
    this.position = nextPosition;
  }

  verify() {
    const actual = summarize(this.engine.getSnapshot(), this.engine.elapsed);
    return (
      this.done &&
      this.engine.time === this.replay.duration &&
      Object.entries(this.replay.summary).every(
        ([key, value]) => actual[key as keyof typeof actual] === value,
      )
    );
  }

  private advanceEngine(target: number) {
    while (
      this.engine.time < target &&
      !terminal(this.engine.getSnapshot().phase)
    ) {
      this.engine.update(Math.min(600_000, target - this.engine.time));
    }
  }
}
