import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { ACTIONS, GameEngine, terminal } from "../src/game/engine";
import type { Action } from "../src/game/engine";
import {
  BUFFER,
  HEIGHT,
  TERMS,
  WIDTH,
  cells,
  clearRows,
  detectSpin,
  dropDistance,
  emptyBoard,
  fits,
  offsets,
  place,
  rotate,
  spawn,
} from "../src/game/geometry";
import {
  configFor,
  gravityMs,
  levelFor,
  pieceSource,
  pointsFor,
  seededRandom,
} from "../src/game/rules";
import { capture, parseReplay, ReplayPlayer } from "../src/game/replay";

describe("geometry and seeded queue", () => {
  it.each(TERMS)(
    "represents and rotates %s through four valid orientations",
    (kind) => {
      for (let facing = 0; facing < 4; facing++) {
        expect(new Set(offsets(kind, facing).map(String)).size).toBe(4);
        const piece = { ...spawn(kind), facing, y: 3 };
        for (const direction of [-1, 1]) {
          const turn = rotate(emptyBoard(), piece, direction, false);
          if (kind === "O") expect(turn).toBeNull();
          else
            expect(turn).toEqual({
              piece: { ...piece, facing: (facing + direction + 4) % 4 },
              kick: 0,
            });
        }
      }
    },
  );

  it("kicks long pieces at walls and T pieces off the floor with SRS", () => {
    const board = emptyBoard();
    const wall = { kind: "I", x: -2, y: 5, facing: 1 } as const;
    const floor = { kind: "T", x: 4, y: 18, facing: 0 } as const;
    expect(fits(board, wall)).toBe(true);
    expect(rotate(board, wall, -1, false)).toMatchObject({
      kick: 1,
      piece: { x: 0 },
    });
    expect(rotate(board, floor, 1, false)).toMatchObject({
      kick: 2,
      piece: { x: 3, y: 17 },
    });
    expect(rotate(board, floor, 1, true)).toBeNull();
  });

  it("validates obstruction, bounds and agreement between ghost and hard drop", () => {
    const board = emptyBoard();
    board[BUFFER + 12][5] = "O";
    const source = { ...spawn("T"), x: 4 };
    expect(fits(board, source, -6, 0)).toBe(false);
    expect(fits(board, source, 0, -4)).toBe(false);
    const distance = dropDistance(board, source);
    expect(fits(board, source, 0, distance)).toBe(true);
    expect(fits(board, source, 0, distance + 1)).toBe(false);
  });

  it("shifts across nonadjacent cleared rows and includes hidden rows in Modern", () => {
    const board = emptyBoard();
    board[1].fill("O");
    board[23].fill("O");
    board[20].fill("Z");
    board[19][4] = "I";
    const classic = clearRows(board, true);
    const modern = clearRows(board, false);
    expect(classic.cleared).toEqual([16, 19]);
    expect(modern.cleared).toEqual([-3, 16, 19]);
    expect(modern.board[21][4]).toBe("I");
    expect(classic.board[3].every(Boolean)).toBe(true);
  });

  it.each([
    { randomizer: "seven", count: 1 },
    { randomizer: "deck", count: 4 },
  ] as const)(
    "uses every piece exactly $count time(s) per $randomizer bag",
    ({ randomizer, count }) => {
      const length = TERMS.length * count;
      const next = pieceSource(randomizer, seededRandom("a1"));
      const same = pieceSource(randomizer, seededRandom("a1"));
      for (let round = 0; round < 10; round++) {
        const bag = Array.from({ length }, next);
        expect(bag).toEqual(Array.from({ length }, same));
        for (const kind of TERMS)
          expect(bag.filter((piece) => piece === kind)).toHaveLength(count);
      }
    },
  );
});

describe("session and scoring rules", () => {
  it("locks Classic hard drops on the next gravity tick", () => {
    const game = new GameEngine(
      configFor("classic", "plain", { countdown: 0 }),
    );
    const landing = game.getSnapshot().ghost;
    game.dispatch("drop");
    expect(game.getSnapshot().active).toEqual(landing);
    game.dispatch("left");
    expect(game.getSnapshot().active).toEqual(landing);
    game.update(619);
    expect(game.getSnapshot().stats.pieces).toBe(0);
    game.update(1);
    expect(game.getSnapshot().stats.pieces).toBe(1);
    expect(game.getSnapshot().stats.score).toBe(0);
  });

  it("holds once per lock, swaps without queue consumption, and restores the spawn state", () => {
    const game = new GameEngine(configFor("zen", "hold", { countdown: 0 }));
    const first = game.getSnapshot().active!.kind;
    const next = game.getSnapshot().next[0];
    game.dispatch("hold");
    expect(game.getSnapshot()).toMatchObject({
      hold: first,
      canHold: false,
      active: { kind: next },
    });
    game.dispatch("hold");
    expect(game.getSnapshot().active!.kind).toBe(next);
    game.dispatch("drop");
    const queue = game.getSnapshot().next;
    game.dispatch("left");
    game.dispatch("hold");
    expect(game.getSnapshot()).toMatchObject({
      active: spawn(first),
      next: queue,
      canHold: false,
    });
  });

  it("locks at its delay, extends after successful floor motion, and caps extensions at 15", () => {
    const game = new GameEngine(
      configFor("zen", "lock", { countdown: 0, lockDelay: 500 }),
    );
    game.dispatch("floor");
    for (let i = 0; i < 16; i++) {
      game.update(200);
      game.dispatch(i % 2 ? "right" : "left");
      expect(game.getSnapshot().stats.pieces).toBe(0);
    }
    game.update(299);
    expect(game.getSnapshot().stats.pieces).toBe(0);
    game.update(1);
    expect(game.getSnapshot().stats.pieces).toBe(1);
  });

  it("scores perfect clears, minis, full turns and combo without double counting", () => {
    const board = emptyBoard();
    const piece = { ...spawn("T"), x: 4, y: 8 };
    for (const [x, y] of [
      [4, 8],
      [6, 8],
      [6, 10],
    ])
      board[BUFFER + y][x] = "J";
    expect(detectSpin(board, piece, 0)).toBe("full");
    expect(detectSpin(board, piece, null)).toBeNull();
    expect(detectSpin(board, { ...piece, facing: 2 }, 1)).toBe("mini");
    expect(detectSpin(board, { ...piece, facing: 2 }, 4)).toBe("full");
    board[BUFFER + 8][4] = null;
    expect(detectSpin(board, piece, 4)).toBeNull();
    expect(pointsFor(false, 4, null, 2, 2, true, true)).toBe(6600);
    expect(pointsFor(false, 2, "mini", 2, 0, false, false)).toBe(800);
    expect(pointsFor(true, 1, null, 1, 0, false, false)).toBe(120);
  });

  it("applies perfect clear atomically, buffers a move during the animation, and spawns after its deadline", () => {
    let seed = "";
    for (let i = 0; i < 50; i++) {
      const candidate = String(i);
      if (pieceSource("seven", seededRandom(candidate))() === "I") {
        seed = candidate;
        break;
      }
    }
    expect(seed).not.toBe("");
    const game = new GameEngine(
      configFor("zen", seed, { countdown: 0, preset: "well" }),
    );
    const events: string[] = [];
    game.subscribeEvents((event) => events.push(event.type));
    game.dispatch("cw");
    game.dispatch("wallRight");
    game.dispatch("drop");
    expect(game.getSnapshot()).toMatchObject({
      phase: "line-clear",
      active: null,
      stats: { lines: 4, pieces: 1, perfects: 1, counts: [0, 0, 0, 1] },
    });
    expect(
      game
        .getSnapshot()
        .board.flat()
        .every((cell) => cell === null),
    ).toBe(true);
    game.dispatch("left");
    game.update(129);
    expect(game.getSnapshot().active).toBeNull();
    game.update(1);
    expect(game.getSnapshot().active).toMatchObject({ x: 2 });
    expect(events.filter((type) => type === "clear")).toHaveLength(1);
  });

  it("uses exact countdown and paused time in Blitz and freezes at the 120-second boundary", () => {
    const config = { ...configFor("blitz", "test"), gravity: 0 };
    const game = new GameEngine(config);
    game.update(1234);
    expect(game.getSnapshot().countdown).toBe(2);
    game.pause();
    game.update(5000);
    expect(game.getSnapshot().phase).toBe("paused");
    expect(game.time).toBe(1234);
    game.resume();
    game.update(118_766);
    expect(game.getSnapshot().stats.level).toBe(6);
    game.update(5000);
    expect(game.getSnapshot()).toMatchObject({
      phase: "completed",
      elapsed: 120_000,
      remaining: 0,
      pausedRun: true,
    });
    const outcome = game.getSnapshot();
    game.dispatch("drop");
    expect(game.getSnapshot()).toBe(outcome);
    expect(levelFor(configFor("marathon", "a"), 140, 0, true)).toBe(15);
    expect(gravityMs(configFor("classic", "a"), 15)).toBeLessThan(16);
  });

  it("finishes a top-out once and replays the exact result with pause buffer clearing", () => {
    const game = new GameEngine(configFor("marathon", "replay"));
    game.dispatch("hold");
    game.dispatch("left");
    game.pause();
    game.resume();
    game.update(3000);
    expect(game.getSnapshot().hold).toBeNull();
    let endings = 0;
    game.subscribeEvents((event) => {
      if (event.type === "game-over") endings++;
    });
    for (let i = 0; i < 30; i++) {
      game.dispatch("drop");
      game.update(33);
    }
    expect(endings).toBe(1);
    const original = capture(game);
    const imported = parseReplay(JSON.stringify(original));
    const playback = new ReplayPlayer(imported);
    while (!playback.done) playback.advance(0.5 * (1000 / 144));
    expect(playback.verify()).toBe(true);
    expect(playback.engine.getSnapshot().board).toEqual(
      game.getSnapshot().board,
    );
    expect(() =>
      parseReplay(JSON.stringify({ ...original, schema: 99 })),
    ).toThrow(/version/);
    expect(() =>
      parseReplay(
        JSON.stringify({
          ...original,
          commands: [{ at: -1, action: "drop", press: true }],
        }),
      ),
    ).toThrow(/timestamp/);
  });
});

describe("zero-time replays", () => {
  it("runs commands recorded in the first millisecond before reporting completion", () => {
    const game = new GameEngine(
      configFor("marathon", "zero", { countdown: 0 }),
    );
    for (let i = 0; i < 25; i++) game.dispatch("drop");
    expect(game.time).toBe(0);
    const player = new ReplayPlayer(capture(game));
    expect(player.done).toBe(false);
    player.advance(0);
    expect(player.verify()).toBe(true);
  });
});

describe("properties", () => {
  it("keeps state and outcomes identical across 30, 60, 120, 144, 240 FPS and uneven slices", () => {
    const choices = ACTIONS.filter((action) => action !== "clearBuffer");
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.array(
          fc.tuple(
            fc.constantFrom(...choices),
            fc.integer({ min: 0, max: 400 }),
          ),
          { maxLength: 160 },
        ),
        (seed, sequence) => {
          const config = configFor("custom", seed, {
            countdown: 75,
            gravity: 19,
            lockDelay: 140,
            halfTurn: true,
          });
          const reference = new GameEngine(config);
          const runs = [30, 60, 120, 144, 240, 0].map((fps) => ({
            fps,
            game: new GameEngine(config),
          }));
          for (const [action, wait] of sequence) {
            reference.update(wait);
            reference.dispatch(action);
            for (const { fps, game } of runs) {
              for (let remaining = wait, frame = 0; remaining > 0; frame++) {
                const delta = Math.min(
                  remaining,
                  fps ? 1000 / fps : [5, 40, 90, 11][frame % 4],
                );
                game.update(delta);
                remaining -= delta;
              }
              game.dispatch(action);
              expect(game.time).toBe(reference.time);
              const actual = game.getSnapshot();
              const expected = reference.getSnapshot();
              expect([
                actual.phase,
                actual.board,
                actual.active,
                actual.stats,
                actual.hold,
                actual.next,
              ]).toEqual([
                expected.phase,
                expected.board,
                expected.active,
                expected.stats,
                expected.hold,
                expected.next,
              ]);
            }
          }
        },
      ),
      { numRuns: 100, seed: 2701 },
    );
  });

  it("maintains board, ghost, and score invariants after arbitrary actions", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom<Action>(...ACTIONS), { maxLength: 300 }),
        (commands) => {
          const game = new GameEngine(
            configFor("zen", "property", { countdown: 0, halfTurn: true }),
          );
          let previousLines = 0;
          for (const action of commands) {
            game.dispatch(action);
            game.update(8);
            const { board, active, ghost, stats, phase } = game.getSnapshot();
            expect(board).toHaveLength(HEIGHT + BUFFER);
            expect(
              board.every(
                (row) =>
                  row.length === WIDTH && row.some((cell) => cell === null),
              ),
            ).toBe(true);
            expect(stats.lines).toBeGreaterThanOrEqual(previousLines);
            expect(stats.score).toBeGreaterThanOrEqual(0);
            previousLines = stats.lines;
            if (active && ghost) {
              expect(cells(active)).toHaveLength(4);
              expect(fits(board, active)).toBe(true);
              expect(ghost.y - active.y).toBe(dropDistance(board, active));
              expect(place(board, ghost).flat().filter(Boolean)).toHaveLength(
                board.flat().filter(Boolean).length + 4,
              );
            }
            if (terminal(phase)) break;
          }
        },
      ),
      { numRuns: 250, seed: 957 },
    );
  });
});
