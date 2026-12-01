import {
  cells,
  clearRows,
  detectSpin,
  dropDistance,
  fits,
  place,
  rotate,
  spawn,
  WIDTH,
} from "./geometry";
import type { Board, Kind, Piece, Spin } from "./geometry";
import {
  gravityMs,
  levelFor,
  pieceSource,
  pointsFor,
  seededRandom,
  startingBoard,
  targetFor,
  timeLimit,
} from "./rules";
import type { GameConfig } from "./rules";

export const ACTIONS = [
  "left",
  "right",
  "wallLeft",
  "wallRight",
  "soft",
  "floor",
  "cw",
  "ccw",
  "half",
  "drop",
  "hold",
  "progression",
  "clearBuffer",
] as const;
export const MAX_COMMANDS = 22_000;
export type Action = (typeof ACTIONS)[number];
export type Phase =
  | "countdown"
  | "playing"
  | "line-clear"
  | "spawning"
  | "paused"
  | "game-over"
  | "completed";
type ActivePhase = Exclude<Phase, "paused" | "game-over" | "completed">;
export interface Stats {
  score: number;
  level: number;
  lines: number;
  pieces: number;
  moves: number;
  rotations: number;
  hardDrops: number;
  softCells: number;
  keys: number;
  counts: readonly number[];
  spins: number;
  minis: number;
  perfects: number;
  combo: number;
  bestCombo: number;
  chain: number;
  bestChain: number;
}

export interface Command {
  at: number;
  action: Action;
  press: boolean;
}
export type GameEvent =
  | {
      type:
        | "start"
        | "spawn"
        | "move"
        | "rotate"
        | "soft"
        | "hold"
        | "lock"
        | "level"
        | "game-over"
        | "completed"
        | "pause"
        | "resume";
    }
  | { type: "countdown"; value: number }
  | { type: "drop"; distance: number; piece: Piece }
  | {
      type: "clear";
      rows: readonly number[];
      spin: Spin;
      perfect: boolean;
      combo: number;
      chain: number;
    }
  | { type: "spin"; spin: Exclude<Spin, null> };

export type Snapshot = Readonly<{
  phase: Phase;
  board: Board;
  active: Piece | null;
  ghost: Piece | null;
  hold: Kind | null;
  canHold: boolean;
  next: readonly Kind[];
  stats: Readonly<Stats>;
  elapsed: number;
  remaining: number | null;
  countdown: number;
  target: number | null;
  progression: boolean;
  pausedRun: boolean;
  config: Readonly<GameConfig>;
}>;

const startingStats = (level: number): Stats => ({
  score: 0,
  level,
  lines: 0,
  pieces: 0,
  moves: 0,
  rotations: 0,
  hardDrops: 0,
  softCells: 0,
  keys: 0,
  counts: [0, 0, 0, 0],
  spins: 0,
  minis: 0,
  perfects: 0,
  combo: -1,
  bestCombo: 0,
  chain: 0,
  bestChain: 0,
});

export const terminal = (phase: Phase) =>
  phase === "game-over" || phase === "completed";
const rotationActions = new Set<Action>(["cw", "ccw", "half"]);
const lateralActions = new Set<Action>([
  "left",
  "right",
  "wallLeft",
  "wallRight",
]);

export class GameEngine {
  readonly config: Readonly<GameConfig>;
  private readonly nextKind: () => Kind;
  private readonly listeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: GameEvent) => void>();
  private pending: GameEvent[] = [];
  private readonly log: Command[] = [];
  private readonly record: boolean;
  private readonly target: number | null;
  private readonly limit: number | null;
  private readonly classic: boolean;
  private board: Board;
  private active: Piece | null = null;
  private held: Kind | null = null;
  private usedHold = false;
  private next: readonly Kind[];
  private stats: Stats;
  private phase: Phase = "countdown";
  private beforePause: ActivePhase = "playing";
  private pausedRun = false;
  private progression: boolean;
  private snapshot: Snapshot;
  private dirty = true;
  private now = 0;
  private fractional = 0;
  private gravityAt = Infinity;
  private lockAt = Infinity;
  private phaseAt = 0;
  private lastRotation: number | null = null;
  private resets = 0;
  private lockExpired = false;
  private dropped = false;
  private buffered: { lateral?: Action; rotation?: Action; hold?: Action } = {};

  constructor(config: GameConfig, record = true) {
    this.config = Object.freeze({ ...config });
    this.record = record;
    this.classic = config.rules === "classic";
    this.target = targetFor(config);
    this.limit = timeLimit(config.mode);
    this.progression = config.progression;
    this.board = startingBoard(config.preset);
    this.nextKind = pieceSource(config.randomizer, seededRandom(config.seed));
    this.next = Array.from(
      { length: Math.max(1, config.preview) },
      this.nextKind,
    );
    this.stats = startingStats(config.level);
    this.phaseAt = config.countdown;
    if (config.countdown === 0) this.begin();
    this.snapshot = this.readSnapshot();
    this.pending = [];
    this.dirty = false;
  }

  get time() {
    return this.now;
  }
  get elapsed() {
    return Math.max(0, this.now - this.config.countdown);
  }
  getSnapshot = () => this.snapshot;
  getCommands = () => this.log.map((entry) => ({ ...entry }));
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  subscribeEvents = (listener: (event: GameEvent) => void) => {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  };

  dispose() {
    this.listeners.clear();
    this.eventListeners.clear();
  }

  pause() {
    if (this.phase === "paused" || terminal(this.phase)) return;
    this.dispatch("clearBuffer", false);
    this.beforePause = this.phase as ActivePhase;
    this.phase = "paused";
    this.pausedRun = true;
    this.emit({ type: "pause" });
    this.publish();
  }

  resume() {
    if (this.phase !== "paused") return;
    this.phase = this.beforePause;
    this.emit({ type: "resume" });
    this.publish();
  }

  dispatch(action: Action, press = true) {
    if (this.phase === "paused" || terminal(this.phase)) return;
    let affectedBuffer = false;
    if (press) {
      this.stats.keys++;
      this.dirty = true;
    }
    if (action === "clearBuffer") {
      affectedBuffer = Object.keys(this.buffered).length > 0;
      this.buffered = {};
    } else if (this.phase === "playing") this.apply(action);
    else if (this.config.buffer) {
      if (lateralActions.has(action) && this.buffered.lateral !== action) {
        this.buffered.lateral = action;
        affectedBuffer = true;
      }
      if (
        this.config.initialRotate &&
        rotationActions.has(action) &&
        this.buffered.rotation !== action
      ) {
        this.buffered.rotation = action;
        affectedBuffer = true;
      }
      if (this.config.initialHold && action === "hold" && !this.buffered.hold) {
        this.buffered.hold = action;
        affectedBuffer = true;
      }
    }
    if (
      this.record &&
      this.log.length <= MAX_COMMANDS &&
      (this.dirty || affectedBuffer)
    )
      this.log.push({ at: this.now, action, press });
    this.publish();
  }

  update(delta: number) {
    if (
      !Number.isFinite(delta) ||
      delta < 0 ||
      this.phase === "paused" ||
      terminal(this.phase)
    )
      return;
    this.fractional += delta;
    const whole = Math.floor(this.fractional + 1e-8);
    this.fractional = Math.max(0, this.fractional - whole);
    if (whole === 0) return;
    const end = this.now + Math.min(whole, 600_000);
    while (this.now < end && !terminal(this.phase)) {
      if (this.phase === "countdown") {
        const previous = Math.ceil((this.phaseAt - this.now) / 1000);
        this.now = Math.min(
          end,
          this.phaseAt,
          this.phaseAt - (previous - 1) * 1000,
        );
        if (this.now === this.phaseAt) this.begin();
        else if (previous !== Math.ceil((this.phaseAt - this.now) / 1000))
          this.emit({ type: "countdown", value: previous - 1 });
        continue;
      }
      const timeAt =
        this.limit === null ? Infinity : this.config.countdown + this.limit;
      const levelAt =
        this.config.mode === "blitz" && this.progression
          ? this.config.countdown +
            (Math.floor(this.elapsed / 20_000) + 1) * 20_000
          : Infinity;
      const deadline =
        this.phase === "playing"
          ? Math.min(this.gravityAt, this.lockAt)
          : this.phaseAt;
      this.now = Math.min(end, timeAt, levelAt, deadline);
      if (this.now === timeAt) this.finish("completed");
      else {
        if (this.now === deadline) {
          if (this.phase !== "playing") this.activateNext();
          else if (this.lockAt <= this.gravityAt) this.expireLock();
          else this.gravitate();
        }
        if (this.now === levelAt && !terminal(this.phase)) this.updateLevel();
      }
    }
    this.publish();
  }

  private readSnapshot(previous?: Snapshot): Snapshot {
    return {
      phase: this.phase,
      board: this.board,
      active: this.active,
      hold: this.held,
      ghost:
        previous?.active === this.active && previous?.board === this.board
          ? previous.ghost
          : this.active && {
              ...this.active,
              y: this.active.y + dropDistance(this.board, this.active),
            },
      canHold: this.config.hold && !this.usedHold,
      next: this.next.slice(0, this.config.preview),
      stats: { ...this.stats },
      elapsed: this.elapsed,
      remaining:
        this.limit === null ? null : Math.max(0, this.limit - this.elapsed),
      countdown: Math.max(
        0,
        Math.ceil((this.config.countdown - this.now) / 1000),
      ),
      target: this.target,
      progression: this.progression,
      pausedRun: this.pausedRun,
      config: this.config,
    };
  }

  private publish() {
    if (
      this.dirty ||
      Math.floor(this.elapsed / 50) !== Math.floor(this.snapshot.elapsed / 50)
    ) {
      this.snapshot = this.dirty
        ? this.readSnapshot(this.snapshot)
        : {
            ...this.snapshot,
            elapsed: this.elapsed,
            remaining:
              this.limit === null
                ? null
                : Math.max(0, this.limit - this.elapsed),
          };
      this.dirty = false;
      for (const listener of this.listeners) listener();
    }
    const events = this.pending;
    this.pending = [];
    for (const event of events)
      for (const listener of this.eventListeners) listener(event);
  }

  private emit(event: GameEvent) {
    this.dirty = true;
    this.pending.push(event);
  }

  private begin() {
    this.phase = "playing";
    this.emit({ type: "start" });
    this.activateNext();
  }

  private activateNext() {
    this.phase = "playing";
    this.install(this.take());
    if (terminal(this.phase)) return;
    const { hold, lateral, rotation } = this.buffered;
    this.buffered = {};
    if (hold) this.apply(hold);
    if (lateral) this.apply(lateral);
    if (rotation) this.apply(rotation);
  }

  private take() {
    const [first, ...remaining] = this.next;
    this.next = [...remaining, this.nextKind()];
    return first;
  }

  private install(kind: Kind) {
    const piece = spawn(kind);
    if (!fits(this.board, piece)) {
      this.finish("game-over");
      return;
    }
    this.active = piece;
    this.lastRotation = null;
    this.resets = 0;
    this.lockExpired = false;
    this.dropped = false;
    this.gravityAt = this.now + gravityMs(this.config, this.stats.level);
    this.lockAt = Infinity;
    this.updateGround(false);
    this.emit({ type: "spawn" });
  }

  private apply(action: Action) {
    const active = this.active;
    if (!active || this.phase !== "playing" || this.dropped) return;
    if (action === "hold") {
      if (!this.config.hold || this.usedHold) return;
      const replacement = this.held ?? this.take();
      this.held = active.kind;
      this.usedHold = true;
      this.emit({ type: "hold" });
      this.install(replacement);
    } else if (action === "progression") {
      if (!this.classic) return;
      this.progression = !this.progression;
      if (this.progression) this.updateLevel();
      this.dirty = true;
    } else if (action === "drop") {
      const distance = dropDistance(this.board, active);
      this.active = { ...active, y: active.y + distance };
      this.stats.hardDrops++;
      this.emit({ type: "drop", distance, piece: this.active });
      if (this.classic) {
        this.dropped = true;
        if (!Number.isFinite(this.gravityAt)) this.gravityAt = this.now + 1;
      } else {
        if (distance) this.lastRotation = null;
        this.stats.score += distance * 2;
        this.lock();
      }
    } else if (action === "soft" || action === "floor") {
      const distance =
        action === "floor"
          ? dropDistance(this.board, active)
          : Number(fits(this.board, active, 0, 1));
      if (distance === 0) return;
      this.active = { ...active, y: active.y + distance };
      this.lastRotation = null;
      this.stats.softCells += distance;
      if (!this.classic) this.stats.score += distance;
      this.updateGround(false);
      this.emit({ type: "soft" });
    } else if (lateralActions.has(action)) {
      const direction = action === "left" || action === "wallLeft" ? -1 : 1;
      const limit = action === "wallLeft" || action === "wallRight" ? WIDTH : 1;
      let distance = 0;
      while (
        distance < limit &&
        fits(this.board, active, (distance + 1) * direction, 0)
      )
        distance++;
      if (!distance) return;
      this.active = { ...active, x: active.x + distance * direction };
      this.lastRotation = null;
      this.stats.moves += distance;
      this.updateGround(true);
      this.emit({ type: "move" });
    } else if (rotationActions.has(action)) {
      if (action === "half" && !this.config.halfTurn) return;
      const result = rotate(
        this.board,
        active,
        action === "half" ? 2 : action === "ccw" ? -1 : 1,
        this.classic,
      );
      if (!result) return;
      this.active = result.piece;
      this.lastRotation =
        action === "half" ? Math.min(3, result.kick) : result.kick;
      this.stats.rotations++;
      this.updateGround(true);
      this.emit({ type: "rotate" });
    }
  }

  private updateGround(manipulated: boolean) {
    if (this.classic || !this.active) return;
    const grounded = !fits(this.board, this.active, 0, 1);
    if (this.lockExpired && grounded) {
      this.lockAt = this.now;
      return;
    }
    if (this.lockAt !== Infinity && manipulated && this.resets < 15) {
      this.resets++;
      this.lockAt = this.now + this.config.lockDelay;
    }
    if (!grounded && this.resets < 15) this.lockAt = Infinity;
    if (grounded && this.lockAt === Infinity)
      this.lockAt = this.now + this.config.lockDelay;
  }

  private expireLock() {
    if (this.active && !fits(this.board, this.active, 0, 1)) this.lock();
    else {
      this.lockExpired = true;
      this.lockAt = Infinity;
    }
  }

  private gravitate() {
    if (!this.active) return;
    this.gravityAt = this.now + gravityMs(this.config, this.stats.level);
    if (this.dropped || !fits(this.board, this.active, 0, 1)) {
      if (this.classic) this.lock();
      return;
    }
    this.active = { ...this.active, y: this.active.y + 1 };
    this.lastRotation = null;
    this.updateGround(false);
    this.dirty = true;
  }

  private lock() {
    const active = this.active;
    if (!active) return;
    if (!fits(this.board, active) || cells(active).every(([, y]) => y < 0)) {
      this.finish("game-over");
      return;
    }
    let spin = this.classic
      ? null
      : detectSpin(this.board, active, this.lastRotation);
    const result = clearRows(place(this.board, active), this.classic);
    const lines = result.cleared.length;
    if (spin === "mini" && lines >= 3) spin = "full";
    const perfect =
      !this.classic &&
      lines > 0 &&
      result.board.every((row) => row.every((cell) => cell === null));
    this.board = result.board;
    this.active = null;
    this.usedHold = false;
    this.stats.pieces++;
    this.stats.lines += lines;
    if (spin === "full") this.stats.spins++;
    if (spin === "mini") this.stats.minis++;
    if (perfect) this.stats.perfects++;
    const difficult = lines > 0 && (lines >= 4 || spin !== null);
    const chained = difficult && this.stats.chain > 0;
    if (lines) {
      const counts = this.stats.counts.slice();
      counts[Math.min(lines, 4) - 1]++;
      this.stats.counts = counts;
      this.stats.chain = !this.classic && difficult ? this.stats.chain + 1 : 0;
    }
    this.stats.combo = !this.classic && lines > 0 ? this.stats.combo + 1 : -1;
    this.stats.bestCombo = Math.max(this.stats.bestCombo, this.stats.combo);
    this.stats.bestChain = Math.max(this.stats.bestChain, this.stats.chain);
    this.stats.score += pointsFor(
      this.classic,
      lines,
      spin,
      this.stats.level,
      this.stats.combo,
      chained,
      perfect,
    );
    this.emit({ type: "lock" });
    if (lines)
      this.emit({
        type: "clear",
        rows: result.cleared,
        spin,
        perfect,
        combo: this.stats.combo,
        chain: this.stats.chain,
      });
    else if (spin) this.emit({ type: "spin", spin });
    this.updateLevel();
    if (this.target !== null && this.stats.lines >= this.target) {
      this.finish("completed");
      return;
    }
    const delay = (lines ? this.config.clearDelay : 0) + this.config.spawnDelay;
    if (delay === 0) this.activateNext();
    else {
      this.phase = lines && this.config.clearDelay ? "line-clear" : "spawning";
      this.phaseAt = this.now + delay;
    }
  }

  private updateLevel() {
    if (!this.progression) return;
    const level = levelFor(
      this.config,
      this.stats.lines,
      this.elapsed,
      this.progression,
    );
    if (level === this.stats.level) return;
    this.stats.level = level;
    this.gravityAt = this.now + gravityMs(this.config, level);
    this.emit({ type: "level" });
  }

  private finish(phase: "completed" | "game-over") {
    this.phase = phase;
    this.active = null;
    this.emit({ type: phase });
  }
}
