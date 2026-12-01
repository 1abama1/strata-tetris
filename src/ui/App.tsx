import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GameEngine, terminal } from "../game/engine";
import { CONTROL_LABEL, keyLabel } from "../game/input";
import type { Control, Handling } from "../game/input";
import { configFor } from "../game/rules";
import type { GameConfig, Mode } from "../game/rules";
import { capture, ReplayPlayer } from "../game/replay";
import type { Replay } from "../game/replay";
import { ArcadeAudio } from "../browser/audio";
import {
  canRank,
  DataStore,
  dailySeed,
  practiceDefaults,
  randomSeed,
  ranked,
} from "../browser/data";
import type { Practice } from "../browser/data";
import { Runtime } from "../browser/runtime";
import { catalog } from "./catalog";
import { Dialog, PracticePanel, SettingsPanel } from "./Dialogs";
import { Records, ReplayLibrary } from "./Library";
import { ModeRail, RunStats, ShortcutBar, Stage } from "./Workspace";

type Page = "Play" | "Records" | "Replays";
type Modal =
  | "settings"
  | "help"
  | "credits"
  | "practice"
  | "restart"
  | "leave"
  | "new"
  | "remove";
type Run = {
  id: string;
  engine: GameEngine;
  handling: Handling;
  practiceGhost?: boolean;
};

export function App() {
  const [store] = useState(() => new DataStore());
  const data = useSyncExternalStore(store.subscribe, store.get);
  const { settings } = data;
  const [audio] = useState(() => new ArcadeAudio(() => store.get().settings));
  const commandRef = useRef<(control: Control) => void>(() => {});
  const [runtime] = useState(
    () =>
      new Runtime(
        () => store.get().settings,
        (control) => commandRef.current(control),
      ),
  );
  const stopGame = useRef<(() => void) | undefined>(undefined);
  const stopReplay = useRef<(() => void) | undefined>(undefined);
  const [mode, setMode] = useState<Mode>(settings.defaultMode);
  const [page, setPage] = useState<Page>("Play");
  const [modal, setModal] = useState<Modal | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [player, setPlayer] = useState<ReplayPlayer | null>(null);
  const [replayPaused, setReplayPaused] = useState(false);
  const [replayDone, setReplayDone] = useState(false);
  const [speed, setSpeed] = useState(1);
  const removeId = useRef("");
  const queuedMode = useRef<Mode>("marathon");

  useEffect(() => {
    const disconnect = runtime.connect();
    return () => {
      disconnect();
      stopGame.current?.();
      stopReplay.current?.();
      audio.dispose();
    };
  }, [runtime, audio]);
  useEffect(() => {
    audio.refresh();
  }, [settings, audio]);
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);
  const paused = run?.engine.getSnapshot().phase === "paused";

  function retire() {
    stopGame.current?.();
    stopGame.current = undefined;
    detachPlayback();
  }

  function detachPlayback() {
    stopReplay.current?.();
    stopReplay.current = undefined;
    runtime.attach(null);
    audio.setPlaying(false);
  }

  function focusGame(scroll = false) {
    requestAnimationFrame(() => {
      const stage = document.querySelector<HTMLElement>(".stage");
      stage?.focus({ preventScroll: true });
      if (scroll && matchMedia("(max-width: 650px)").matches)
        stage?.scrollIntoView({ block: "start" });
    });
  }

  function begin(
    config: GameConfig,
    handling: Handling,
    practiceGhost?: boolean,
  ) {
    retire();
    const engine = new GameEngine(config);
    const id = randomSeed();
    const unsubscribe = engine.subscribeEvents((event) => {
      if (event.type === "game-over" || event.type === "completed")
        store.record(id, engine.getSnapshot());
      audio.cue(event);
    });
    stopGame.current = () => {
      unsubscribe();
      engine.dispose();
    };
    setRun({ id, engine, handling, practiceGhost });
    setPlayer(null);
    setSaved(false);
    setMessage("");
    setPage("Play");
    setModal(null);
    runtime.attach(engine, null, handling);
    audio.unlock();
    audio.setPlaying(config.countdown === 0);
    if (config.countdown)
      audio.cue({
        type: "countdown",
        value: Math.ceil(config.countdown / 1000),
      });
    focusGame(true);
  }

  function newRun(chosen: Mode, practice?: Practice) {
    if ((chosen === "zen" || chosen === "custom") && !practice) {
      setMode(chosen);
      setModal("practice");
      return;
    }
    const seed =
      chosen === "daily" ? dailySeed() : practice?.seed.trim() || randomSeed();
    const startOptions = {
      level: practice?.level ?? settings.level,
      progression: chosen === "zen" ? false : settings.progress,
      endless: settings.endless,
      countdown: settings.countdown ? 3000 : 0,
      hold: practice?.hold ?? settings.hold,
      halfTurn: practice?.halfTurn ?? settings.halfTurn,
      buffer: settings.buffer,
      initialHold: settings.ihs,
      initialRotate: settings.irs,
    };
    const config = configFor(chosen, seed, {
      ...startOptions,
      ...(practice && {
        rules: practice.rules,
        randomizer: practice.randomizer,
        gravity:
          practice.speed === "off"
            ? 0
            : practice.speed === "fixed"
              ? practice.gravity
              : null,
        lockDelay: practice.lockDelay,
        preset: practice.preset,
        preview: practice.preview,
        clearDelay: practice.clearDelay,
        spawnDelay: practice.spawnDelay,
      }),
    });
    const handling = practice
      ? { ...settings.handling, das: practice.das, arr: practice.arr }
      : settings.handling;
    begin(config, handling, practice?.ghost);
  }

  function suspend() {
    runtime.sync();
    run?.engine.pause();
    if (player && !player.done) {
      runtime.replayPaused = true;
      setReplayPaused(true);
    }
    runtime.clearInput();
    runtime.wake();
    audio.setPlaying(false);
  }

  function start(chosen = mode) {
    if (run && !terminal(run.engine.getSnapshot().phase) && settings.confirm) {
      queuedMode.current = chosen;
      suspend();
      setModal("new");
    } else newRun(chosen);
  }

  function restart(confirmed = false) {
    if (player) {
      watch(player.replay, speed);
      return;
    }
    if (!run) return;
    const phase = run.engine.getSnapshot().phase;
    if (settings.confirm && !confirmed && !terminal(phase)) {
      suspend();
      setModal("restart");
      return;
    }
    begin({ ...run.engine.config }, run.handling, run.practiceGhost);
  }

  function pause() {
    if (player) {
      if (player.done) return;
      runtime.sync();
      runtime.replayPaused = !runtime.replayPaused;
      setReplayPaused(runtime.replayPaused);
      runtime.wake();
      return;
    }
    if (!run || terminal(run.engine.getSnapshot().phase)) return;
    if (run.engine.getSnapshot().phase === "paused") {
      audio.unlock();
      run.engine.resume();
      focusGame();
    } else {
      runtime.sync();
      run.engine.pause();
    }
    runtime.wake();
  }

  function leave(force = false) {
    if (
      !force &&
      page === "Play" &&
      run &&
      !terminal(run.engine.getSnapshot().phase)
    ) {
      suspend();
      setModal("leave");
      return;
    }
    retire();
    setRun(null);
    setPlayer(null);
    setModal(null);
    setMessage("");
    setPage("Play");
  }

  function navigate(target: Page) {
    if (page === target && !player) return;
    if (player) {
      detachPlayback();
      setPlayer(null);
      if (run) runtime.attach(run.engine, null, run.handling);
    } else if (target !== "Play") suspend();
    setMessage("");
    setPage(target);
  }

  function open(which: Modal) {
    if (page === "Play" || player) suspend();
    setModal(which);
  }

  function close() {
    setModal(null);
  }

  function saveReplay() {
    if (!run) return;
    try {
      store.saveReplay(run.id, capture(run.engine));
      setSaved(true);
      setMessage(store.getError() || "Replay saved.");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to save this replay.",
      );
    }
  }

  function watch(replay: Replay, playbackSpeed = 1) {
    detachPlayback();
    const next = new ReplayPlayer(replay);
    const unsubscribe = next.engine.subscribeEvents((event) => {
      audio.cue(event);
      audio.setPlaying(false);
    });
    stopReplay.current = () => {
      unsubscribe();
      next.engine.dispose();
    };
    setPage("Replays");
    setPlayer(next);
    setMessage("");
    setReplayDone(false);
    setReplayPaused(false);
    setSpeed(playbackSpeed);
    runtime.speed = playbackSpeed;
    runtime.onReplayEnd = () => {
      setReplayDone(true);
      setMessage(
        next.verify()
          ? "Replay complete. Result verified."
          : "Replay result differs from the recorded result.",
      );
    };
    runtime.attach(next.engine, next);
    audio.unlock();
  }

  function addReplay(replay: Replay) {
    store.saveReplay(randomSeed(), replay);
  }

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen)
        await document.documentElement.requestFullscreen();
      else setMessage("Fullscreen is unavailable in this browser.");
    } catch {
      setMessage("Fullscreen is unavailable in this browser.");
    }
  }

  commandRef.current = (control) => {
    if (control === "pause") pause();
    if (control === "restart") restart();
    if (control === "menu") leave();
    if (control === "fullscreen") void fullscreen();
  };

  const engine =
    player?.engine ?? (page === "Play" ? run?.engine : null) ?? null;
  const activeMode = engine?.config.mode ?? mode;
  const themeSettings =
    !player && run?.practiceGhost !== undefined
      ? { ...settings, ghost: run.practiceGhost }
      : settings;
  const best = ranked(
    data.attempts,
    activeMode,
    activeMode === "daily" ? (engine?.config.seed ?? dailySeed()) : undefined,
  )[0];
  const headings = {
    Play: ["Play", "Choose a mode and build your stack."],
    Records: [
      "Records",
      "Your best runs and lifetime statistics on this device.",
    ],
    Replays: [
      player ? "Replay playback" : "Replays",
      player
        ? "Review your run at your own pace."
        : "Watch, export, and import saved runs.",
    ],
  };
  const helpRules =
    engine?.config.rules ?? (mode === "classic" ? "classic" : "modern");
  const helpKeys = settings.keys[helpRules];

  return (
    <div className="app">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="app-header">
        <div className="header-inner">
          <button
            className="brand"
            onClick={() => navigate("Play")}
            aria-label="Strata Tetris Arcade home"
          >
            <span className="brand-glyph" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>
              <strong>
                strata<span>.</span>
              </strong>
              <small>TETRIS ARCADE</small>
            </span>
          </button>
          <nav aria-label="Primary navigation">
            {(["Play", "Records", "Replays"] as const).map((link) => (
              <button
                key={link}
                aria-current={page === link ? "page" : undefined}
                onClick={() => navigate(link)}
              >
                {link}
              </button>
            ))}
          </nav>
          <div className="header-tools">
            <button
              className="icon-button sound-button"
              aria-label={settings.mute ? "Unmute sound" : "Mute sound"}
              title={settings.mute ? "Unmute sound" : "Mute sound"}
              aria-pressed={settings.mute}
              onClick={() => {
                store.write({
                  settings: { ...settings, mute: !settings.mute },
                });
                audio.unlock();
                focusGame();
              }}
            >
              <span aria-hidden="true">{settings.mute ? "♪̸" : "♪"}</span>
            </button>
            <button
              className="secondary settings-button"
              onClick={() => open("settings")}
            >
              <span aria-hidden="true">⚙</span>
              <span>Settings</span>
            </button>
          </div>
        </div>
      </header>
      <main id="content" className="main">
        <div className="page-title">
          <div>
            <h1>{headings[page][0]}</h1>
            <p>{headings[page][1]}</p>
          </div>
          {page === "Play" && (
            <button
              className="secondary help-button"
              onClick={() => open("help")}
            >
              <span aria-hidden="true">?</span>How to play
            </button>
          )}
          {player && (
            <button className="secondary" onClick={() => navigate("Replays")}>
              Replay library
            </button>
          )}
        </div>
        {(message || store.getError()) && (
          <div className="notice main-notice" role="status">
            {message || store.getError()}
          </div>
        )}
        {page === "Play" && (
          <>
            <div className="workbench">
              <ModeRail
                mode={mode}
                choose={setMode}
                start={() => start()}
                session={!!run && !terminal(run.engine.getSnapshot().phase)}
                endless={settings.endless}
              />
              <Stage
                engine={engine}
                settings={themeSettings}
                runtime={runtime}
                mode={mode}
                start={() => start()}
                pause={pause}
                restart={() => restart()}
                menu={() => leave()}
                save={saveReplay}
                saved={saved}
                fullscreen={() => void fullscreen()}
              />
              <RunStats
                engine={engine}
                settings={settings}
                mode={activeMode}
                best={canRank(activeMode) ? best : undefined}
                boardLabel="Current run statistics"
              />
            </div>
            <ShortcutBar
              settings={settings}
              classic={helpRules === "classic"}
              help={() => open("help")}
            />
          </>
        )}
        {page === "Records" && <Records data={data} playReplay={watch} />}
        {page === "Replays" &&
          (player ? (
            <div className="replay-layout">
              <Stage
                engine={engine}
                settings={settings}
                runtime={runtime}
                mode={activeMode}
                replay
                start={() => {}}
                pause={pause}
                restart={() => restart()}
                menu={() => navigate("Replays")}
                save={() => {}}
                saved={false}
                fullscreen={() => void fullscreen()}
                replayControls={
                  <div className="replay-controls">
                    <button
                      className="secondary"
                      onClick={pause}
                      disabled={replayDone}
                    >
                      {replayPaused ? "Resume replay" : "Pause replay"}
                    </button>
                    <button className="secondary" onClick={() => restart()}>
                      Restart replay
                    </button>
                    <label>
                      Speed{" "}
                      <select
                        aria-label="Speed"
                        value={speed}
                        onChange={(event) => {
                          runtime.sync();
                          runtime.speed = Number(event.target.value);
                          setSpeed(runtime.speed);
                        }}
                      >
                        {[0.25, 0.5, 1, 2, 4].map((factor) => (
                          <option value={factor} key={factor}>
                            {factor}×
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                }
              />
              <RunStats
                engine={engine}
                settings={settings}
                mode={activeMode}
                boardLabel="Replay statistics"
              />
            </div>
          ) : (
            <ReplayLibrary
              entries={data.replays}
              play={watch}
              add={addReplay}
              remove={(id) => {
                removeId.current = id;
                setModal("remove");
              }}
            />
          ))}
        <footer>
          <span>Strata Tetris Arcade</span>
          <button className="text-button" onClick={() => open("credits")}>
            Credits
          </button>
        </footer>
      </main>
      {modal === "settings" && (
        <Dialog title="Settings" close={close}>
          <SettingsPanel
            settings={settings}
            store={store}
            fullscreen={() => void fullscreen()}
          />
          {paused && (
            <p className="muted">
              Resume your run from the playfield when ready.
            </p>
          )}
        </Dialog>
      )}
      {modal === "help" && (
        <Dialog title="How to play" close={close}>
          <p>
            Guide falling pieces into complete rows. Each full row disappears
            and gives you room to stack again.
          </p>
          <ol className="help-steps">
            <li>
              <b>Move and rotate.</b> Use the ghost outline to see where the
              piece will land.
            </li>
            <li>
              <b>Drop.</b> Soft drop moves down gently. Hard drop sends the
              piece to the landing position.
            </li>
            <li>
              <b>Plan ahead.</b> Watch the next queue and use Hold once per
              piece in modern modes.
            </li>
            <li>
              <b>Manage height.</b> The run ends when the next piece cannot
              enter the field.
            </li>
          </ol>
          <div className="help-keys">
            {(
              [
                "left",
                "right",
                "cw",
                "ccw",
                "soft",
                "drop",
                "hold",
                "pause",
                "restart",
                "progression",
                "half",
                "menu",
                "fullscreen",
              ] as const
            )
              .filter((action) => helpKeys[action].length > 0)
              .map((action) => (
                <div key={action}>
                  <span>{CONTROL_LABEL[action]}</span>
                  <span>
                    {helpKeys[action].map((key) => (
                      <kbd key={key}>{keyLabel(key)}</kbd>
                    ))}
                  </span>
                </div>
              ))}
          </div>
          <p className="muted">
            On touch screens, use the buttons below the board. You can also
            enable swipes and taps in Settings.
          </p>
        </Dialog>
      )}
      {modal === "credits" && (
        <Dialog title="Credits" close={close}>
          <p>
            Strata Tetris Arcade is a falling-block game built with React,
            TypeScript, Canvas 2D, and Web Audio.
          </p>
          <p>
            Architecture and retro play research included Sam Tay’s MIT-licensed
            terminal game.{" "}
            <a
              href="https://github.com/samtay/tetris"
              target="_blank"
              rel="noreferrer"
            >
              samtay/tetris
            </a>
          </p>
        </Dialog>
      )}
      {modal === "practice" && (mode === "zen" || mode === "custom") && (
        <Dialog title={catalog[mode].name} close={close}>
          <PracticePanel
            mode={mode}
            initial={practiceDefaults(mode, settings)}
            start={(practice) => newRun(mode, practice)}
          />
        </Dialog>
      )}
      {(modal === "restart" ||
        modal === "leave" ||
        modal === "new" ||
        modal === "remove") && (
        <Dialog
          title={
            modal === "restart"
              ? "Restart this run?"
              : modal === "leave"
                ? "Leave this run?"
                : modal === "remove"
                  ? "Remove this replay?"
                  : "Start a new run?"
          }
          close={close}
        >
          <p>
            {modal === "remove"
              ? "The saved replay will be removed from this device."
              : "Your current progress will be discarded."}
          </p>
          <div className="dialog-actions">
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                if (modal === "restart") restart(true);
                else if (modal === "new") newRun(queuedMode.current);
                else if (modal === "remove") {
                  store.write({
                    replays: store
                      .get()
                      .replays.filter((item) => item.id !== removeId.current),
                  });
                  close();
                } else leave(true);
              }}
            >
              {modal === "restart"
                ? "Restart run"
                : modal === "leave"
                  ? "Leave run"
                  : modal === "remove"
                    ? "Remove replay"
                    : "New run"}
            </button>
          </div>
        </Dialog>
      )}
      {engine && (
        <span className="sr-only">Current mode {catalog[activeMode].name}</span>
      )}
    </div>
  );
}
