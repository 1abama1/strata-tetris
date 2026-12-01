import { describe, expect, it } from "vitest";
import { InputRepeater } from "../src/game/input";
import type { Action } from "../src/game/engine";
import type { Handling } from "../src/game/input";

const defaults: Handling = {
  das: 130,
  arr: 30,
  softInterval: 25,
  carry: true,
  opposite: "last",
  resetDirection: true,
};
function setup(options: Partial<Handling> = {}) {
  let now = 0;
  const sent: [number, Action, boolean][] = [];
  const input = new InputRepeater(
    { ...defaults, ...options },
    (action, press) => sent.push([now, action, press]),
  );
  return {
    input,
    sent,
    step: (delta: number) =>
      input.advance(delta, (time) => {
        now += time;
      }),
  };
}

describe("input timeline", () => {
  it("moves once immediately, then repeats at DAS and ARR boundaries", () => {
    const { input, sent, step } = setup();
    input.down("ArrowLeft", "left");
    input.down("ArrowLeft", "left");
    step(129);
    expect(sent).toEqual([[0, "left", true]]);
    step(31);
    expect(sent).toEqual([
      [0, "left", true],
      [130, "left", false],
      [160, "left", false],
    ]);
    input.up("ArrowLeft");
    step(1000);
    expect(sent).toHaveLength(3);
  });

  it("preserves last-key priority and optionally resumes previous DAS charge", () => {
    const { input, sent, step } = setup({ resetDirection: false });
    input.down("left", "left");
    step(120);
    input.down("right", "right");
    step(20);
    input.up("right");
    step(0);
    expect(sent).toEqual([
      [0, "left", true],
      [120, "right", true],
      [140, "left", false],
      [140, "left", false],
    ]);
  });

  it("supports neutral opposite keys, zero ARR, and blur reset", () => {
    const { input, sent, step } = setup({ opposite: "neutral", arr: 0 });
    input.down("first", "left");
    input.down("second", "right");
    step(500);
    expect(sent).toEqual([[0, "left", true]]);
    input.up("first");
    step(130);
    expect(sent.slice(-2)).toEqual([
      [500, "right", false],
      [630, "wallRight", false],
    ]);
    input.reset();
    step(150);
    expect(sent).toHaveLength(3);
  });

  it("repeats soft drop independently and never repeats hard drop without a new press", () => {
    const { input, sent, step } = setup();
    input.down("drop", "drop");
    input.down("down", "soft");
    step(75);
    expect(sent).toEqual([
      [0, "drop", true],
      [0, "soft", true],
      [25, "soft", false],
      [50, "soft", false],
      [75, "soft", false],
    ]);
    input.up("drop");
    input.down("drop", "drop");
    expect(sent.at(-1)).toEqual([75, "drop", true]);
  });

  it("can reset DAS on spawn and reapply instant soft drop to a new piece", () => {
    const { input, sent, step } = setup({ carry: false, softInterval: 0 });
    input.down("left", "left");
    input.down("down", "soft");
    step(120);
    input.spawn();
    step(130);
    expect(sent).toEqual([
      [0, "left", true],
      [0, "floor", true],
      [120, "floor", false],
      [250, "left", false],
    ]);
  });
});
