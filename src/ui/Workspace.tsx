import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { terminal } from "../game/engine";
import type { GameEngine, Snapshot } from "../game/engine";
import { keyLabel } from "../game/input";
import type { Control } from "../game/input";
import { MODES } from "../game/rules";
import type { Mode } from "../game/rules";
import { numberLabel, timeLabel } from "../browser/data";
import type { Attempt, Settings } from "../browser/data";
import type { Runtime } from "../browser/runtime";
import { BoardView, Preview } from "./Board";
import { catalog } from "./catalog";

const empty = () => null;
const emptySubscribe = () => () => {};
const useSnapshot = (engine: GameEngine | null) =>
  useSyncExternalStore(
    engine?.subscribe ?? emptySubscribe,
    engine?.getSnapshot ?? empty,
  );

export const ModeRail = memo(function ModeRail({
  mode,
  choose,
  start,
  session,
  endless,
}: {
  mode: Mode;
  choose: (mode: Mode) => void;
  start: () => void;
  session: boolean;
  endless: boolean;
}) {
  return (
    <aside className="mode-rail">
      <div className="rail-heading">
        <h2>Game mode</h2>
        <span>{MODES.length} modes</span>
      </div>
      <div className="mode-list" aria-label="Game mode">
        {MODES.map((id) => {
          const item = catalog[id];
          return (
            <button
              className="mode-card"
              key={id}
              aria-pressed={id === mode}
              onClick={() => choose(id)}
            >
              <span className={"mode-icon " + item.color} aria-hidden="true">
                {item.symbol}
              </span>
              <span className="mode-copy">
                <strong>{item.name}</strong>
                <span>
                  {id === "marathon" && endless
                    ? "An endless run"
                    : item.description}
                </span>
              </span>
              <i className="radio-mark" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <button className="primary start-button" onClick={start}>
        <span aria-hidden="true" className="play-mark" />
        {session ? "New game" : "Start game"}
      </button>
    </aside>
  );
});

export const RunStats = memo(function RunStats({
  engine,
  settings,
  mode,
  best,
  boardLabel,
}: {
  engine: GameEngine | null;
  settings: Settings;
  mode: Mode;
  best?: Attempt;
  boardLabel: string;
}) {
  const snap = useSnapshot(engine);
  const [announcement, setAnnouncement] = useState<{
    engine: GameEngine;
    text: string;
  }>();
  useEffect(
    () =>
      engine?.subscribeEvents((event) => {
        if (event.type === "clear") {
          const line =
            ["Single", "Double", "Triple", "Quad clear"][
              event.rows.length - 1
            ] ?? "Multi-line clear";
          const effect = event.perfect
            ? "Perfect clear · " + line
            : event.spin === "mini"
              ? "T-spin mini · " + line
              : event.spin === "full"
                ? "T-spin · " + line
                : line;
          setAnnouncement({ engine, text: effect });
        } else if (event.type === "spin")
          setAnnouncement({
            engine,
            text: event.spin === "mini" ? "T-spin mini" : "T-spin",
          });
      }),
    [engine],
  );
  const stats = snap?.stats;
  const classic = snap ? snap.config.rules === "classic" : mode === "classic";
  const preview =
    snap?.next ??
    (classic ? (["J"] as const) : (["J", "S", "L", "I", "O"] as const));
  const seconds = (snap?.elapsed ?? 0) / 1000;
  const rate = seconds ? ((stats?.pieces ?? 0) / seconds).toFixed(2) : "0.00";
  const elapsed =
    snap?.remaining ?? snap?.elapsed ?? (mode === "blitz" ? 120_000 : 0);
  const pairs = [
    [
      "Lines",
      String(stats?.lines ?? 0) + (snap?.target ? " / " + snap.target : ""),
    ],
    [
      "Level",
      stats?.level ??
        (classic ? Math.min(settings.level, 9) : Math.max(1, settings.level)),
    ],
    [
      snap?.remaining !== null && (snap || mode === "blitz")
        ? "Time left"
        : "Time",
      timeLabel(elapsed),
    ],
    ["Pieces / sec", rate],
  ];
  return (
    <aside className="stats-rail" aria-label={boardLabel}>
      <div className="rail-heading">
        <h2>Run stats</h2>
      </div>
      <div className="score-card panel">
        <span className="eyeline">Score</span>
        <strong data-testid="score">
          {numberLabel(stats?.score ?? 0).padStart(6, "0")}
        </strong>
        <div className="best">
          <span>{mode === "sprint" ? "Best time" : "Personal best"}</span>
          <b>
            {best
              ? mode === "sprint"
                ? timeLabel(best.elapsed)
                : numberLabel(best.score)
              : "—"}
          </b>
        </div>
      </div>
      <dl className="meters panel">
        {pairs.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd
              data-testid={
                label === "Time" || label === "Time left"
                  ? "timer"
                  : label === "Lines"
                    ? "lines"
                    : undefined
              }
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="panel preview-panel">
        <div className="mini-heading">
          <h3>Next</h3>
          <span>{preview.length} in queue</span>
        </div>
        {preview.length ? (
          <div className="previews" aria-label="Next pieces">
            {preview.map((kind, index) => (
              <Preview key={index + kind} kind={kind} theme={settings.theme} />
            ))}
          </div>
        ) : (
          <p className="muted">Queue hidden</p>
        )}
      </div>
      {(snap?.config.hold ?? !classic) && (
        <div className="panel preview-panel hold-panel">
          <div className="mini-heading">
            <h3>Hold</h3>
            <span>
              {snap?.canHold === false
                ? "Used"
                : keyLabel(settings.keys.modern.hold[0] ?? "") || "Ready"}
            </span>
          </div>
          <div
            className="hold-piece"
            data-testid="hold"
            aria-disabled={snap?.canHold === false}
          >
            <Preview kind={snap?.hold ?? null} theme={settings.theme} />
            {!snap?.hold && <span>Empty slot</span>}
          </div>
        </div>
      )}
      {snap && (
        <div className="run-details">
          {announcement?.engine === engine && (
            <p className="clear-message" role="status">
              {announcement.text}
            </p>
          )}
          {!!stats && (stats.combo > 0 || stats.chain > 1) && (
            <div className="chain" role="status">
              {stats.combo > 0 && <span>Combo {stats.combo}</span>}
              {stats.chain > 1 && <span>Back-to-back ×{stats.chain}</span>}
            </div>
          )}
          <details>
            <summary>Run details</summary>
            <dl>
              <div>
                <dt>Seed</dt>
                <dd>{snap.config.seed}</dd>
              </div>
              <div>
                <dt>Pieces</dt>
                <dd data-testid="pieces">{stats?.pieces ?? 0}</dd>
              </div>
              <div>
                <dt>Moves / rotations</dt>
                <dd>
                  {stats?.moves ?? 0} / {stats?.rotations ?? 0}
                </dd>
              </div>
              <div>
                <dt>Hard drops / soft cells</dt>
                <dd>
                  {stats?.hardDrops ?? 0} / {stats?.softCells ?? 0}
                </dd>
              </div>
              <div>
                <dt>Key presses</dt>
                <dd>{stats?.keys ?? 0}</dd>
              </div>
              <div>
                <dt>Keys / piece</dt>
                <dd>
                  {stats?.pieces ? (stats.keys / stats.pieces).toFixed(2) : "—"}
                </dd>
              </div>
              <div>
                <dt>Lines / minute</dt>
                <dd>
                  {seconds
                    ? (((stats?.lines ?? 0) * 60) / seconds).toFixed(1)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt>Single / double / triple / quad</dt>
                <dd>{stats?.counts.join(" / ")}</dd>
              </div>
              <div>
                <dt>T-spins / minis</dt>
                <dd>
                  {stats?.spins} / {stats?.minis}
                </dd>
              </div>
              <div>
                <dt>Perfect clears</dt>
                <dd>{stats?.perfects}</dd>
              </div>
              <div>
                <dt>Best combo / chain</dt>
                <dd>
                  {stats?.bestCombo} / {stats?.bestChain}
                </dd>
              </div>
            </dl>
          </details>
        </div>
      )}
    </aside>
  );
});

const phases: Record<Snapshot["phase"], string> = {
  countdown: "Starting",
  playing: "Playing",
  paused: "Paused",
  "line-clear": "Playing",
  spawning: "Playing",
  "game-over": "Game over",
  completed: "Complete",
};

interface StageProps {
  engine: GameEngine | null;
  settings: Settings;
  runtime: Runtime;
  mode: Mode;
  replay?: boolean;
  replayControls?: ReactNode;
  start: () => void;
  pause: () => void;
  restart: () => void;
  menu: () => void;
  save: () => void;
  saved: boolean;
  fullscreen: () => void;
}

export const Stage = memo(function Stage(props: StageProps) {
  const {
    engine,
    settings,
    runtime,
    mode,
    replay,
    replayControls,
    start,
    pause,
    restart,
    menu,
    save,
    saved,
    fullscreen,
  } = props;
  useSyncExternalStore(engine?.subscribe ?? emptySubscribe, () => {
    const snapshot = engine?.getSnapshot();
    return snapshot?.phase === "countdown"
      ? snapshot.countdown
      : snapshot?.phase;
  });
  const snap = engine?.getSnapshot() ?? null;
  const surface = useRef<HTMLDivElement>(null);
  const previous = useRef<Snapshot["phase"]>(undefined);
  useEffect(() => {
    if (engine) {
      const frame = requestAnimationFrame(() =>
        surface.current?.focus({ preventScroll: true }),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [engine]);
  useEffect(() => {
    if (snap?.phase === "playing" && previous.current === "paused")
      surface.current?.focus({ preventScroll: true });
    previous.current = snap?.phase;
  }, [snap?.phase]);

  return (
    <section
      className="stage"
      aria-label="Playfield"
      ref={surface}
      tabIndex={-1}
      style={{ "--board-scale": settings.scale / 100 } as CSSProperties}
    >
      <header className="stage-bar">
        <span className="stage-name">
          <i aria-hidden="true" />
          {catalog[snap?.config.mode ?? mode].name}
        </span>
        <span className="stage-actions">
          <span
            className={
              "status-label " + (snap?.phase === "playing" ? "live" : "")
            }
            role="status"
          >
            <i aria-hidden="true" />
            {replay ? "Replay" : snap ? phases[snap.phase] : "Ready"}
          </span>
          {!replay && engine && snap && !terminal(snap.phase) && (
            <button
              className="icon-button square"
              aria-label={
                snap.phase === "paused" ? "Resume game" : "Pause game"
              }
              onClick={pause}
            >
              {snap.phase === "paused" ? "▶" : "Ⅱ"}
            </button>
          )}
          <button
            className="icon-button square expand"
            aria-label="Toggle fullscreen"
            onClick={fullscreen}
          >
            ⛶
          </button>
        </span>
      </header>
      <div className="play-area">
        <div className="board-surround">
          <div className="board-shell" data-phase={snap?.phase ?? "idle"}>
            <BoardView
              engine={engine}
              settings={settings}
              runtime={runtime}
              replay={replay}
            />
            {snap?.phase === "countdown" && (
              <div className="board-overlay countdown" aria-live="polite">
                <strong>{snap.countdown}</strong>
                <span>Get ready</span>
              </div>
            )}
            {!replay && snap?.phase === "paused" && (
              <div className="board-overlay" aria-label="Game paused">
                <p>Run paused</p>
                <h3>Take a break.</h3>
                <button className="primary" onClick={pause}>
                  Resume
                </button>
                <button className="on-board-button" onClick={restart}>
                  Restart
                </button>
                <button className="on-board-button" onClick={menu}>
                  Back to arcade
                </button>
              </div>
            )}
            {!replay && snap && terminal(snap.phase) && (
              <div className="board-overlay" aria-label="Run summary">
                <p>{catalog[snap.config.mode].name}</p>
                <h3>
                  {snap.phase === "completed" ? "Run complete" : "Game over"}
                </h3>
                <div className="finish-stats">
                  <span>
                    <b>{numberLabel(snap.stats.score)}</b>Score
                  </span>
                  <span>
                    <b>{snap.stats.lines}</b>Lines
                  </span>
                  <span>
                    <b>{timeLabel(snap.elapsed)}</b>Time
                  </span>
                </div>
                <button className="primary" onClick={restart}>
                  Play again
                </button>
                <button
                  className="on-board-button"
                  onClick={save}
                  disabled={saved}
                >
                  {saved ? "Replay saved" : "Save replay"}
                </button>
                <button className="on-board-button" onClick={menu}>
                  Back to arcade
                </button>
              </div>
            )}
            {!snap && (
              <button className="mobile-start primary" onClick={start}>
                <span className="play-mark" aria-hidden="true" />
                Start game
              </button>
            )}
          </div>
        </div>
      </div>
      {replayControls}
      {!!engine && !replay && settings.touch !== "off" && (
        <TouchPad settings={settings} runtime={runtime} snap={snap} />
      )}
    </section>
  );
});

function TouchPad({
  settings,
  runtime,
  snap,
}: {
  settings: Settings;
  runtime: Runtime;
  snap: Snapshot | null;
}) {
  if (!snap) return null;
  const classic = snap.config.rules === "classic";
  const actions: [Control, string, string][] = [
    ["left", "←", "Move left"],
    ["soft", "↓", "Soft drop"],
    ["right", "→", "Move right"],
    ["ccw", "↶", "Rotate counterclockwise"],
    ["cw", "↷", "Rotate clockwise"],
    ["drop", "⇊", "Hard drop"],
  ];
  if (snap.config.halfTurn) actions.push(["half", "½", "Rotate 180 degrees"]);
  if (snap.config.hold) actions.push(["hold", "H", "Hold piece"]);
  actions.push(["pause", "Ⅱ", "Pause or resume"]);
  function press(e: PointerEvent<HTMLButtonElement>, action: Control) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    runtime.down("pointer" + e.pointerId, action);
  }
  return (
    <div
      className={
        "touch-pad touch-" + settings.touch + " touch-" + settings.touchLayout
      }
      aria-label="Touch controls"
    >
      {actions
        .filter(([action]) => !classic || action !== "cw")
        .map(([action, symbol, label]) => (
          <button
            className={
              "secondary touch-key " + (action === "drop" ? "touch-drop" : "")
            }
            key={action}
            aria-label={label}
            onPointerDown={(event) => press(event, action)}
            onPointerUp={(e) => runtime.up("pointer" + e.pointerId)}
            onPointerCancel={(e) => runtime.up("pointer" + e.pointerId)}
            onLostPointerCapture={(e) => runtime.up("pointer" + e.pointerId)}
            onClick={(e) => {
              if (!e.detail) {
                runtime.down("virtual-" + action, action);
                runtime.up("virtual-" + action);
              }
            }}
          >
            <span aria-hidden="true">{symbol}</span>
          </button>
        ))}
    </div>
  );
}

export function ShortcutBar({
  settings,
  classic,
  help,
}: {
  settings: Settings;
  classic: boolean;
  help: () => void;
}) {
  const keys = settings.keys[classic ? "classic" : "modern"];
  const items: [string, Control[]][] = [
    ["Move", ["left", "right"]],
    ["Rotate", [classic ? "ccw" : "cw"]],
    ["Soft drop", ["soft"]],
    ["Hard drop", ["drop"]],
    ...(classic ? [] : [["Hold", ["hold"]] as [string, Control[]]]),
    ["Pause", ["pause"]],
  ];
  return (
    <div className="shortcut-bar">
      <button className="text-button shortcut-heading" onClick={help}>
        <span aria-hidden="true">⌨</span> Controls
      </button>
      <ul>
        {items.map(([label, controls]) => (
          <li key={label}>
            {controls.map(
              (control) =>
                keys[control][0] && (
                  <kbd key={control}>{keyLabel(keys[control][0])}</kbd>
                ),
            )}
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
