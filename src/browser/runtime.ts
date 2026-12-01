import { terminal } from "../game/engine";
import type { GameEngine } from "../game/engine";
import { CONTROLS, InputRepeater } from "../game/input";
import type { Control } from "../game/input";
import type { ReplayPlayer } from "../game/replay";
import type { Settings } from "./data";

export class Runtime {
  private frame = 0;
  private previous = 0;
  private engine: GameEngine | null = null;
  private input: InputRepeater | null = null;
  private replay: ReplayPlayer | null = null;
  private detach: (() => void) | undefined;
  private stop = true;
  private readonly keyDown = new Set<string>();
  speed = 1;
  replayPaused = false;
  onReplayEnd: (() => void) | undefined;

  constructor(
    private readonly settings: () => Settings,
    private readonly command: (command: Control) => void,
  ) {}

  connect() {
    this.stop = false;
    this.previous = performance.now();
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.addEventListener("blur", this.onBlur);
    return () => {
      this.stop = true;
      this.haltFrame();
      document.removeEventListener("keydown", this.onKeyDown);
      document.removeEventListener("keyup", this.onKeyUp);
      document.removeEventListener("visibilitychange", this.onVisibility);
      window.removeEventListener("blur", this.onBlur);
      this.clearInput();
    };
  }

  attach(
    engine: GameEngine | null,
    replay: ReplayPlayer | null = null,
    handling = this.settings().handling,
  ) {
    this.detach?.();
    this.clearInput();
    this.engine = engine;
    this.replay = replay;
    this.replayPaused = false;
    this.input =
      engine && !replay
        ? new InputRepeater(handling, (action, press) =>
            engine.dispatch(action, press),
          )
        : null;
    this.detach = engine?.subscribeEvents((event) => {
      if (event.type === "spawn") this.input?.spawn();
      if (
        event.type === "pause" ||
        event.type === "game-over" ||
        event.type === "completed"
      )
        this.clearInput();
    });
    this.wake();
  }

  wake() {
    this.previous = performance.now();
    this.haltFrame();
    if (!this.stop && this.running())
      this.frame = requestAnimationFrame(this.onFrame);
  }

  down(id: string, command: Control) {
    this.advance(performance.now());
    if (
      command === "pause" ||
      command === "restart" ||
      command === "menu" ||
      command === "fullscreen"
    )
      this.command(command);
    else if (this.running()) this.input?.down(id, command);
  }

  up(id: string) {
    this.advance(performance.now());
    this.input?.up(id);
  }

  clearInput() {
    this.input?.reset();
    this.keyDown.clear();
  }

  sync() {
    this.advance(performance.now());
  }

  private running() {
    if (document.hidden || !this.engine) return false;
    if (this.replay) return !this.replayPaused && !this.replay.done;
    const phase = this.engine.getSnapshot().phase;
    return phase !== "paused" && !terminal(phase);
  }

  private haltFrame() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private onFrame = (now: number) => {
    this.frame = 0;
    this.advance(now);
    if (this.running()) this.frame = requestAnimationFrame(this.onFrame);
  };

  private advance(now: number) {
    if (!this.running()) return;
    if (now <= this.previous) return; // Input may be newer than the current animation timestamp.
    const delta = Math.min(100, now - this.previous);
    this.previous = now;
    if (this.replay) {
      this.replay.advance(delta * this.speed);
      if (this.replay.done) this.onReplayEnd?.();
    } else this.input?.advance(delta, (ms) => this.engine?.update(ms));
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (
      !this.engine ||
      !this.input ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.defaultPrevented ||
      document.querySelector("dialog[open]") ||
      (event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable], [role="textbox"]',
        )) ||
      (["Space", "Enter"].includes(event.code) &&
        event.target instanceof Element &&
        event.target.closest("button,a"))
    )
      return;
    const keys = this.settings().keys[this.engine.config.rules];
    const control = CONTROLS.find((candidate) =>
      keys[candidate].includes(event.code),
    );
    if (!control) return;
    const playable = this.running();
    if (
      !playable &&
      !["pause", "restart", "menu", "fullscreen"].includes(control)
    )
      return;
    event.preventDefault();
    if (event.repeat || this.keyDown.has(event.code)) return;
    this.keyDown.add(event.code);
    this.down(event.code, control);
  };

  private onKeyUp = (event: KeyboardEvent) => {
    this.keyDown.delete(event.code);
    this.up(event.code);
  };

  private onBlur = () => {
    this.clearInput();
    this.autoPause();
  };

  private onVisibility = () => {
    this.clearInput();
    if (document.hidden) this.autoPause();
    this.wake();
  };

  private autoPause() {
    if (!this.engine || !this.settings().autoPause) return;
    if (this.replay) {
      if (!this.replayPaused && !this.replay.done) this.command("pause");
    } else this.engine.pause();
  }
}
