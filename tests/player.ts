import { GameEngine } from "../src/game/engine";
import type { Action } from "../src/game/engine";
import {
  BUFFER,
  WIDTH,
  clearRows,
  dropDistance,
  fits,
  place,
  rotate,
} from "../src/game/geometry";
import type { Board } from "../src/game/geometry";

function evaluate(board: Board, lines: number) {
  const heights: number[] = [];
  let holes = 0;
  for (let x = 0; x < WIDTH; x++) {
    const top = board.findIndex((row) => row[x]);
    heights.push(top === -1 ? 0 : board.length - top);
    if (top !== -1) holes += board.slice(top).filter((row) => !row[x]).length;
  }
  const roughness = heights
    .slice(1)
    .reduce((sum, height, i) => sum + Math.abs(heights[i] - height), 0);
  const sum = heights.reduce((all, height) => all + height, 0);
  return (
    lines * 12 -
    holes * 14 -
    roughness * 2.4 -
    sum * 0.85 -
    Math.max(...heights) * 1.2 -
    (board.slice(0, BUFFER).some((row) => row.some(Boolean)) ? 1000 : 0)
  );
}

export function placement(game: GameEngine): Action[] {
  const { active, board } = game.getSnapshot();
  if (!active) return [];
  const choices: Action[] = ["left", "right", "cw", "ccw"];
  const queue = [{ piece: active, actions: [] as Action[] }];
  const seen = new Set<string>();
  let score = -Infinity;
  let path: Action[] = [];
  for (const { piece, actions } of queue) {
    const key = [piece.x, piece.y, piece.facing].join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    const landing = { ...piece, y: piece.y + dropDistance(board, piece) };
    const { board: after, cleared } = clearRows(place(board, landing), false);
    const rating = evaluate(after, cleared.length) - actions.length * 0.01;
    if (rating > score) {
      score = rating;
      path = actions;
    }
    if (actions.length >= 9) continue;
    for (const action of choices) {
      const dx = action === "left" ? -1 : 1;
      const next =
        action === "left" || action === "right"
          ? fits(board, piece, dx)
            ? { ...piece, x: piece.x + dx }
            : null
          : rotate(board, piece, action === "cw" ? 1 : -1, false)?.piece;
      if (next) queue.push({ piece: next, actions: [...actions, action] });
    }
  }
  return [...path, "drop"];
}
