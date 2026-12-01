export const WIDTH = 10;
export const HEIGHT = 20;
export const BUFFER = 4;
export const TERMS = ["I", "O", "T", "S", "Z", "J", "L"] as const;
export type Kind = (typeof TERMS)[number];
export type Cell = Kind | null;
export type Board = readonly (readonly Cell[])[];
export type Point = readonly [x: number, y: number];
export type Piece = Readonly<{
  kind: Kind;
  x: number;
  y: number;
  facing: number;
}>;

const base: Record<Kind, readonly Point[]> = {
  I: [
    [0, 1],
    [1, 1],
    [2, 1],
    [3, 1],
  ],
  O: [
    [1, 0],
    [2, 0],
    [1, 1],
    [2, 1],
  ],
  T: [
    [1, 0],
    [0, 1],
    [1, 1],
    [2, 1],
  ],
  S: [
    [1, 0],
    [2, 0],
    [0, 1],
    [1, 1],
  ],
  Z: [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 1],
  ],
  J: [
    [0, 0],
    [0, 1],
    [1, 1],
    [2, 1],
  ],
  L: [
    [2, 0],
    [0, 1],
    [1, 1],
    [2, 1],
  ],
};

function orientations(kind: Kind): readonly (readonly Point[])[] {
  const span = kind === "I" ? 3 : 2;
  const states = [base[kind]];
  for (let i = 1; i < 4; i++) {
    states.push(
      kind === "O" ? base.O : states[i - 1].map(([x, y]) => [span - y, x]),
    );
  }
  return states;
}

const shapes = Object.fromEntries(
  TERMS.map((kind) => [kind, orientations(kind)]),
) as Record<Kind, readonly (readonly Point[])[]>;

const normalKicks: Record<string, readonly Point[]> = {
  "01": [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  "10": [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
  "12": [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, -2],
    [1, -2],
  ],
  "21": [
    [0, 0],
    [-1, 0],
    [-1, -1],
    [0, 2],
    [-1, 2],
  ],
  "23": [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
  "32": [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  "30": [
    [0, 0],
    [-1, 0],
    [-1, 1],
    [0, -2],
    [-1, -2],
  ],
  "03": [
    [0, 0],
    [1, 0],
    [1, -1],
    [0, 2],
    [1, 2],
  ],
};

const longKicks: Record<string, readonly Point[]> = {
  "01": [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, 1],
    [1, -2],
  ],
  "10": [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, -1],
    [-1, 2],
  ],
  "12": [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, -2],
    [2, 1],
  ],
  "21": [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, 2],
    [-2, -1],
  ],
  "23": [
    [0, 0],
    [2, 0],
    [-1, 0],
    [2, -1],
    [-1, 2],
  ],
  "32": [
    [0, 0],
    [-2, 0],
    [1, 0],
    [-2, 1],
    [1, -2],
  ],
  "30": [
    [0, 0],
    [1, 0],
    [-2, 0],
    [1, 2],
    [-2, -1],
  ],
  "03": [
    [0, 0],
    [-1, 0],
    [2, 0],
    [-1, -2],
    [2, 1],
  ],
};

const classicKicks: readonly Point[] = [
  [0, 0],
  [-1, 0],
  [1, 0],
];
const halfTurnKicks: readonly Point[] = [
  [0, 0],
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, -2],
];

export function offsets(kind: Kind, facing = 0) {
  return shapes[kind][facing];
}

export function cells(piece: Piece): Point[] {
  return offsets(piece.kind, piece.facing).map(([x, y]) => [
    piece.x + x,
    piece.y + y,
  ]);
}

export const spawn = (kind: Kind): Piece => ({ kind, x: 3, y: -1, facing: 0 });
export const emptyRow = (): Cell[] => Array<Cell>(WIDTH).fill(null);
export const emptyBoard = (): Cell[][] =>
  Array.from({ length: HEIGHT + BUFFER }, emptyRow);

export function occupied(board: Board, x: number, y: number) {
  return (
    x < 0 ||
    x >= WIDTH ||
    y < -BUFFER ||
    y >= HEIGHT ||
    board[y + BUFFER][x] !== null
  );
}

export function fits(board: Board, piece: Piece, dx = 0, dy = 0) {
  return offsets(piece.kind, piece.facing).every(
    ([x, y]) => !occupied(board, piece.x + x + dx, piece.y + y + dy),
  );
}

export function dropDistance(board: Board, piece: Piece) {
  let distance = 0;
  while (fits(board, piece, 0, distance + 1)) distance++;
  return distance;
}

export function rotate(
  board: Board,
  piece: Piece,
  direction: number,
  classic: boolean,
) {
  if (piece.kind === "O") return null;
  const facing = (piece.facing + direction + 4) % 4;
  const transition = String(piece.facing) + facing;
  const kicks = classic
    ? classicKicks
    : direction === 2
      ? halfTurnKicks
      : (piece.kind === "I" ? longKicks : normalKicks)[transition];
  for (const [kick, [dx, dy]] of kicks.entries()) {
    const candidate = { ...piece, x: piece.x + dx, y: piece.y + dy, facing };
    if (fits(board, candidate)) return { piece: candidate, kick };
  }
  return null;
}

export function place(board: Board, piece: Piece): Board {
  const copy = board.slice();
  const rows = new Map<number, Cell[]>();
  for (const [x, y] of cells(piece)) {
    const index = y + BUFFER;
    const row = rows.get(index) ?? [...copy[index]];
    row[x] = piece.kind;
    rows.set(index, row);
    copy[index] = row;
  }
  return copy;
}

export function clearRows(board: Board, visibleOnly: boolean) {
  const remaining: (readonly Cell[])[] = [];
  const cleared: number[] = [];
  board.forEach((row, index) => {
    const y = index - BUFFER;
    if ((!visibleOnly || y >= 0) && row.every((cell) => cell !== null))
      cleared.push(y);
    else remaining.push(row);
  });
  return {
    board: cleared.length
      ? [...Array.from({ length: cleared.length }, emptyRow), ...remaining]
      : board,
    cleared,
  };
}

export type Spin = "mini" | "full" | null;

export function detectSpin(
  board: Board,
  piece: Piece,
  kick: number | null,
): Spin {
  if (piece.kind !== "T" || kick === null) return null;
  const x = piece.x + 1;
  const y = piece.y + 1;
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([dx, dy]) => occupied(board, x + dx, y + dy));
  if (corners.filter(Boolean).length < 3) return null;
  return kick === 4 ||
    (corners[piece.facing] && corners[(piece.facing + 1) % 4])
    ? "full"
    : "mini";
}
