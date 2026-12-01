import { memo, useEffect, useRef } from "react";
import type { CSSProperties, PointerEvent } from "react";
import {
  BUFFER,
  HEIGHT,
  WIDTH,
  cells,
  dropDistance,
  emptyBoard,
  offsets,
} from "../game/geometry";
import type { Board, Kind, Piece } from "../game/geometry";
import type { GameEngine } from "../game/engine";
import type { Settings, Theme } from "../browser/data";
import type { Runtime } from "../browser/runtime";

const defaultColors: Record<Kind, string> = {
  I: "#54ceee",
  O: "#ffc261",
  T: "#a88cff",
  S: "#6bdab1",
  Z: "#ff8d92",
  J: "#668aff",
  L: "#f49d68",
};
const mono: Record<Kind, string> = {
  I: "#f8f8f8",
  O: "#cccccc",
  T: "#ededed",
  S: "#a3a3a3",
  Z: "#eeeeee",
  J: "#9a9a9a",
  L: "#dedede",
};
export function colorFor(kind: Kind, theme: Theme) {
  if (theme === "mono") return mono[kind];
  if (theme === "terminal" && kind === "L") return "#eef8f0";
  return defaultColors[kind];
}

const sample = emptyBoard();
const arrangement = [
  ".J.....O..",
  "JJJ...OO..",
  "LLZ....OSS",
  "LZZ..TTSSO",
  "LZIIIITJOO",
  "SSZLLTTJOO",
  ".SSZZLTJJL",
  "IITZZZJOLL",
];
arrangement.forEach((row, y) =>
  Array.from(row).forEach((kind, x) => {
    if (kind !== ".")
      sample[BUFFER + HEIGHT - arrangement.length + y][x] = kind as Kind;
  }),
);
const demo: Piece = { kind: "T", x: 4, y: 5, facing: 0 };
const demoGhost: Piece = { ...demo, y: demo.y + dropDistance(sample, demo) };

function paint(
  ctx: CanvasRenderingContext2D,
  size: number,
  x: number,
  y: number,
  kind: Kind,
  settings: Settings,
  ghost = false,
  sample = false,
) {
  if (y < 0) return;
  const margin = size * 0.08;
  const edge = size - margin * 2;
  const left = x * size + margin;
  const top = y * size + margin;
  const ink = colorFor(kind, settings.theme);
  ctx.beginPath();
  ctx.roundRect(
    left,
    top,
    edge,
    edge,
    settings.theme === "terminal" ? 0 : size * 0.09,
  );
  ctx.fillStyle = ink;
  if (ghost) {
    ctx.globalAlpha = settings.ghostOpacity / 100;
    ctx.lineWidth = Math.max(1, size * 0.052);
    ctx.strokeStyle = ink;
    if (settings.ghostStyle === "filled") ctx.fill();
    else ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }
  ctx.globalAlpha = sample ? 0.83 : 1;
  ctx.fill();
  if (settings.borders) {
    ctx.fillStyle = "#ffffff58";
    ctx.fillRect(
      left + size * 0.09,
      top + size * 0.09,
      edge - size * 0.18,
      Math.max(1, size * 0.045),
    );
    ctx.strokeStyle = "#00000026";
    ctx.lineWidth = Math.max(1, size * 0.035);
    ctx.stroke();
  }
  if (settings.theme === "mono") {
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = "#0009";
    ctx.lineWidth = size * 0.045;
    const pattern = ["I", "O", "T", "S", "Z", "J", "L"].indexOf(kind);
    for (let line = 0; line <= pattern; line++) {
      const p = ((line + 1) * size) / (pattern + 2);
      ctx.beginPath();
      ctx.moveTo(left + p, top + size * 0.13);
      ctx.lineTo(left + p, top + edge - size * 0.13);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export const Preview = memo(function Preview({
  kind,
  theme,
}: {
  kind: Kind | null;
  theme: Theme;
}) {
  return (
    <span
      className="piece-preview"
      aria-label={kind ? kind + " piece" : "No piece"}
      role="img"
    >
      {kind &&
        offsets(kind).map(([x, y]) => (
          <i
            key={x + ":" + y}
            className={"p-" + kind}
            style={
              {
                "--block": colorFor(kind, theme),
                "--x": x,
                "--y": y,
              } as CSSProperties
            }
          />
        ))}
      {!kind && <span aria-hidden="true">—</span>}
    </span>
  );
});

interface BoardProps {
  engine: GameEngine | null;
  settings: Settings;
  runtime?: Runtime;
  replay?: boolean;
}

export const BoardView = memo(function BoardView({
  engine,
  settings,
  runtime,
  replay,
}: BoardProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ctx = element.getContext("2d");
    if (!ctx) return;
    let priorBoard: Board | undefined;
    let priorPiece: Piece | null | undefined;
    let priorWidth = 0;
    const draw = () => {
      const snapshot = engine?.getSnapshot();
      const board = snapshot?.board ?? sample;
      const active = snapshot ? snapshot.active : demo;
      const ghost = snapshot ? snapshot.ghost : demoGhost;
      const width = Math.max(
        WIDTH,
        Math.round(
          element.clientWidth * Math.min(2, window.devicePixelRatio || 1),
        ),
      );
      if (priorBoard === board && priorPiece === active && width === priorWidth)
        return;
      const size = width / WIDTH;
      const height = width * 2;
      if (element.width !== width || element.height !== height) {
        element.width = width;
        element.height = height;
      }
      priorBoard = board;
      priorPiece = active;
      priorWidth = width;
      ctx.fillStyle =
        settings.theme === "terminal"
          ? "#0b1512"
          : settings.theme === "arcade"
            ? "#1e1739"
            : "#13182c";
      ctx.fillRect(0, 0, width, height);
      if (settings.grid) {
        ctx.strokeStyle = settings.theme === "terminal" ? "#1e3d32" : "#252c43";
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = 1; x < WIDTH; x++) {
          ctx.moveTo(x * size, 0);
          ctx.lineTo(x * size, height);
        }
        for (let y = 1; y < HEIGHT; y++) {
          ctx.moveTo(0, y * size);
          ctx.lineTo(width, y * size);
        }
        ctx.stroke();
      }
      board.slice(BUFFER).forEach((row, y) =>
        row.forEach((kind, x) => {
          if (kind) paint(ctx, size, x, y, kind, settings, false, !engine);
        }),
      );
      if (ghost && settings.ghost)
        for (const [x, y] of cells(ghost))
          paint(ctx, size, x, y, ghost.kind, settings, true);
      if (active)
        for (const [x, y] of cells(active))
          paint(ctx, size, x, y, active.kind, settings);
    };
    const unsubscribe = engine?.subscribe(draw);
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    window.addEventListener("resize", draw);
    draw();
    return () => {
      unsubscribe?.();
      observer.disconnect();
      window.removeEventListener("resize", draw);
    };
  }, [engine, settings]);

  useEffect(() => {
    if (
      !engine ||
      !settings.intensity ||
      settings.reduced ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const field = region.current;
    if (!field || typeof field.animate !== "function") return;
    const layer = field.querySelector<HTMLDivElement>(".board-effects");
    if (!layer) return;
    const effects = new Set<Animation>();
    const track = (animation: Animation, element?: Element) => {
      effects.add(animation);
      const finish = () => {
        effects.delete(animation);
        element?.remove();
      };
      animation.onfinish = animation.oncancel = finish;
    };
    const strength = settings.intensity / 100;
    const unsubscribe = engine.subscribeEvents((event) => {
      if (event.type === "drop" && event.distance > 0 && settings.dropEffect) {
        const trail = document.createElement("i");
        const [x] = cells(event.piece).reduce((edge, point) =>
          point[0] < edge[0] ? point : edge,
        );
        const y = Math.min(...cells(event.piece).map(([, row]) => row));
        trail.className = "drop-trail";
        trail.style.cssText =
          "left:" +
          x * 10 +
          "%;top:" +
          Math.max(0, y - event.distance) * 5 +
          "%;height:" +
          Math.min(event.distance, y) * 5 +
          "%;background:" +
          colorFor(event.piece.kind, settings.theme);
        layer.append(trail);
        track(
          trail.animate(
            [{ opacity: Math.min(strength, 0.45) }, { opacity: 0 }],
            { duration: 160 },
          ),
          trail,
        );
        if (settings.shake)
          track(
            field.animate(
              [
                { transform: "translateY(2px)" },
                { transform: "translateY(0)" },
              ],
              { duration: 140 },
            ),
          );
      }
      if (event.type === "clear" && settings.lineEffect) {
        for (const y of event.rows.filter((row) => row >= 0)) {
          const row = document.createElement("i");
          row.className = "clear-trail";
          row.style.top = y * 5 + "%";
          layer.append(row);
          track(
            row.animate(
              [
                { opacity: strength, scale: "1 1" },
                { opacity: 0, scale: "0.7 0.1" },
              ],
              { duration: 170 },
            ),
            row,
          );
          if (settings.particles)
            for (let i = 0; i < 7; i++) {
              const fragment = document.createElement("i");
              fragment.className = "particle";
              fragment.style.left = 8 + i * 14 + "%";
              fragment.style.top = 2 + y * 5 + "%";
              layer.append(fragment);
              track(
                fragment.animate(
                  [
                    { opacity: strength, transform: "translate(0,0)" },
                    {
                      opacity: 0,
                      transform:
                        "translate(" +
                        (i - 3) * 9 +
                        "px, " +
                        (i % 2 ? 28 : -35) +
                        "px)",
                    },
                  ],
                  { duration: 290 },
                ),
                fragment,
              );
            }
        }
      }
    });
    return () => {
      unsubscribe();
      effects.forEach((effect) => effect.cancel());
      layer.replaceChildren();
    };
  }, [engine, settings]);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (
      !settings.gestures ||
      !engine ||
      replay ||
      event.pointerType === "mouse" ||
      gesture.current
    )
      return;
    gesture.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const action =
      Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy)
        ? dx < 0
          ? "left"
          : "right"
        : dy > 30
          ? "drop"
          : Math.hypot(dx, dy) < 18
            ? engine?.config.rules === "classic"
              ? "ccw"
              : "cw"
            : null;
    if (action) {
      runtime?.down("gesture", action);
      runtime?.up("gesture");
    }
  }

  return (
    <div
      ref={region}
      className={
        "board-inner" +
        (settings.gestures && engine && !replay ? " gestures" : "")
      }
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        gesture.current = null;
      }}
      onLostPointerCapture={() => {
        gesture.current = null;
      }}
    >
      <canvas
        ref={canvas}
        aria-label={
          engine ? "Falling block playfield" : "Preview of the Strata playfield"
        }
        role="img"
      />
      <div className="board-effects" aria-hidden="true" />
    </div>
  );
});
