import type { GameEvent } from "../game/engine";
import type { Settings } from "./data";

const notes: Partial<Record<GameEvent["type"], readonly number[]>> = {
  start: [392, 523, 659],
  move: [180],
  soft: [130],
  rotate: [330],
  hold: [370, 495],
  lock: [116],
  drop: [82, 65],
  spin: [440, 587, 740],
  level: [440, 554, 659, 880],
  "game-over": [330, 277, 220, 165],
  completed: [392, 523, 659, 784, 1046],
  countdown: [330],
};
const melody = [
  196, 0, 293.66, 0, 220, 0, 329.63, 293.66, 174.61, 0, 261.63, 0, 164.81, 0,
  246.94, 0,
];

export class ArcadeAudio {
  private context: AudioContext | null = null;
  private effects: GainNode | null = null;
  private music: GainNode | null = null;
  private active = 0;
  private lastMove = -1;
  private playing = false;
  private timer: number | undefined;
  private step = 0;

  constructor(private readonly settings: () => Settings) {}

  unlock() {
    try {
      if (!this.context && typeof AudioContext === "function") {
        this.context = new AudioContext();
        this.effects = this.context.createGain();
        this.music = this.context.createGain();
        this.effects.connect(this.context.destination);
        this.music.connect(this.context.destination);
      }
      if (this.context?.state === "suspended")
        void this.context.resume().catch(() => {});
      this.refresh();
    } catch {
      /* Audio remains optional when the browser blocks it. */
    }
  }

  refresh() {
    const { mute, master, effects, music } = this.settings();
    const gain = mute ? 0 : master / 100;
    if (this.effects) this.effects.gain.value = (gain * effects) / 100;
    if (this.music) this.music.gain.value = (gain * music) / 100;
    if (!this.playing || !gain || !music) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    } else if (this.context && this.timer === undefined) {
      this.timer = window.setInterval(() => {
        const note = melody[this.step++ % melody.length];
        if (note) this.tone(note, 0, 0.27, 0.075, this.music);
      }, 290);
    }
  }

  setPlaying(playing: boolean) {
    this.playing = playing;
    this.refresh();
  }

  cue(event: GameEvent) {
    const { mute, movementAudio, rotationAudio } = this.settings();
    if (event.type === "start" || event.type === "resume")
      this.setPlaying(true);
    if (
      event.type === "pause" ||
      event.type === "game-over" ||
      event.type === "completed"
    )
      this.setPlaying(false);
    if (
      !this.context ||
      mute ||
      ((event.type === "move" || event.type === "soft") && !movementAudio) ||
      (event.type === "rotate" && !rotationAudio)
    )
      return;
    if (event.type === "move" || event.type === "soft") {
      if (this.context.currentTime - this.lastMove < 0.055) return;
      this.lastMove = this.context.currentTime;
    }
    const clear =
      event.type === "clear"
        ? event.perfect
          ? [523, 659, 784, 1046, 1318]
          : event.spin
            ? [440, 554, 740, 988]
            : [392, 494, 587, 740].slice(
                0,
                Math.min(4, Math.max(event.rows.length, event.combo + 1)),
              )
        : undefined;
    (clear ?? notes[event.type] ?? []).forEach((note, i) =>
      this.tone(note, i * 0.055, 0.105, 0.19, this.effects),
    );
  }

  dispose() {
    this.setPlaying(false);
    if (this.context) void this.context.close().catch(() => {});
    this.context = this.effects = this.music = null;
  }

  private tone(
    frequency: number,
    delay: number,
    length: number,
    volume: number,
    output: GainNode | null,
  ) {
    const context = this.context;
    if (
      !context ||
      context.state !== "running" ||
      !output ||
      this.active >= 18 ||
      output.gain.value === 0
    )
      return;
    const osc = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime + delay;
    osc.type = "triangle";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    osc.connect(gain).connect(output);
    this.active++;
    osc.onended = () => {
      this.active--;
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + length + 0.015);
  }
}
