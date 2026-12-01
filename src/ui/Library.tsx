import { useState } from "react";
import type { ChangeEvent } from "react";
import {
  canRank,
  dailySeed,
  exportJson,
  numberLabel,
  ranked,
  timeLabel,
} from "../browser/data";
import type { Data } from "../browser/data";
import { MAX_REPLAY_BYTES, parseReplay, ReplayPlayer } from "../game/replay";
import type { Replay } from "../game/replay";
import { MODES } from "../game/rules";
import type { Mode } from "../game/rules";
import { catalog } from "./catalog";
import { Choice } from "./Dialogs";

export function Records({
  data,
  playReplay,
}: {
  data: Data;
  playReplay: (replay: Replay) => void;
}) {
  const [mode, setMode] = useState<Mode>("marathon");
  const [tab, setTab] = useState<"top" | "history" | "stats">("top");
  const dailyOptions = [
    ...new Set([
      dailySeed(),
      ...data.attempts
        .filter((item) => item.mode === "daily")
        .map((item) => item.seed),
    ]),
  ];
  const [date, setDate] = useState(dailyOptions[0]);
  const high = ranked(data.attempts, mode, mode === "daily" ? date : undefined);
  const recent = data.attempts.filter(
    (item) => item.mode === mode && (mode !== "daily" || item.seed === date),
  );
  const entries =
    tab === "history" || !canRank(mode) ? recent : high.slice(0, 10);
  const lifetime = data.lifetime;
  const metrics = [
    ["Runs played", lifetime.games],
    ["Runs completed", lifetime.completed],
    ["Play time", timeLabel(lifetime.elapsed)],
    ["Lines cleared", lifetime.lines],
    ["Pieces placed", lifetime.pieces],
    ["Four-line clears", lifetime.quads],
    ["T-spins", lifetime.spins],
    ["Perfect clears", lifetime.perfects],
    ["Highest score", numberLabel(lifetime.highest)],
    ["Best Sprint", lifetime.sprint ? timeLabel(lifetime.sprint) : "—"],
    ["Best Blitz", numberLabel(lifetime.blitz)],
    [
      "Avg. score",
      lifetime.games
        ? numberLabel(Math.round(lifetime.score / lifetime.games))
        : "—",
    ],
    [
      "Avg. pieces / sec",
      lifetime.elapsed
        ? ((lifetime.pieces * 1000) / lifetime.elapsed).toFixed(2)
        : "—",
    ],
    [
      "Avg. keys / piece",
      lifetime.pieces ? (lifetime.keys / lifetime.pieces).toFixed(2) : "—",
    ],
  ];
  return (
    <section className="library panel">
      <div className="tab-strip" aria-label="Record sections">
        <button aria-pressed={tab === "top"} onClick={() => setTab("top")}>
          Top 10
        </button>
        <button
          aria-pressed={tab === "history"}
          onClick={() => setTab("history")}
        >
          Run history
        </button>
        <button aria-pressed={tab === "stats"} onClick={() => setTab("stats")}>
          Statistics
        </button>
      </div>
      {tab === "stats" ? (
        <dl className="library-metrics">
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <>
          <div className="library-filters">
            <Choice
              label="Mode"
              value={mode}
              set={setMode}
              values={MODES}
              labels={Object.fromEntries(
                MODES.map((id) => [id, catalog[id].name]),
              )}
            />
            {mode === "daily" && (
              <Choice
                label="UTC date"
                value={date}
                set={setDate}
                values={dailyOptions}
                labels={Object.fromEntries(
                  dailyOptions.map((seed) => [
                    seed,
                    seed.replace("strata-", ""),
                  ]),
                )}
              />
            )}
          </div>
          {!entries.length ? (
            <div className="library-empty">
              <h2>No runs yet</h2>
              <p>Finish a run in {catalog[mode].name} to see it here.</p>
            </div>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Score</th>
                    <th scope="col">Time</th>
                    <th scope="col">Lines</th>
                    <th scope="col">Result</th>
                    <th scope="col">Seed</th>
                    <th scope="col">Replay</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((item, index) => {
                    const saved = data.replays.find(
                      (entry) => entry.id === item.id,
                    );
                    return (
                      <tr key={item.id}>
                        <td>{new Date(item.date).toLocaleDateString()}</td>
                        <td>{numberLabel(item.score)}</td>
                        <td>{timeLabel(item.elapsed)}</td>
                        <td>{item.lines}</td>
                        <td>
                          {tab === "top" && canRank(mode) && index === 0
                            ? "Personal best"
                            : item.complete
                              ? "Complete"
                              : "Game over"}
                          {item.paused ? " · Paused" : ""}
                          <small>
                            Lv. {item.level} · Rules v{item.rules}
                            {item.endless ? " · Endless" : ""}
                          </small>
                        </td>
                        <td className="mono-text">{item.seed}</td>
                        <td>
                          {saved ? (
                            <button
                              className="secondary compact"
                              onClick={() => playReplay(saved.replay)}
                            >
                              Watch
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function ReplayLibrary({
  entries,
  play,
  add,
  remove,
}: {
  entries: Data["replays"];
  play: (replay: Replay) => void;
  add: (replay: Replay) => void;
  remove: (id: string) => void;
}) {
  const [message, setMessage] = useState("");
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      if (file.size > MAX_REPLAY_BYTES)
        throw new Error("This replay exceeds the 1 MB limit.");
      const replay = parseReplay(await file.text());
      const verifier = new ReplayPlayer(replay);
      verifier.advance(replay.duration);
      if (!verifier.verify())
        throw new Error(
          "The replay result does not match its recorded commands.",
        );
      add(replay);
      setMessage("Replay imported.");
    } catch (error) {
      setMessage(
        error instanceof SyntaxError
          ? "The file is not valid JSON."
          : error instanceof Error
            ? error.message
            : "Unable to read this replay.",
      );
    }
  }
  return (
    <section className="library panel">
      <div className="library-filters">
        <span>
          {entries.length} saved {entries.length === 1 ? "run" : "runs"}
        </span>
        <label className="secondary file-button">
          Import replay
          <input
            type="file"
            accept=".json,application/json"
            onChange={upload}
          />
        </label>
      </div>
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {!entries.length ? (
        <div className="library-empty">
          <h2>No saved replays</h2>
          <p>
            Save a replay from the end-of-run screen, or import a Strata replay
            file.
          </p>
        </div>
      ) : (
        <ul className="replay-list">
          {entries.map(({ id, date, replay }) => (
            <li key={id}>
              <div>
                <strong>{catalog[replay.config.mode].name}</strong>
                <span>
                  {new Date(date).toLocaleDateString()} ·{" "}
                  {timeLabel(replay.summary.elapsed)} ·{" "}
                  {numberLabel(replay.summary.score)} pts
                </span>
                <small className="mono-text">{replay.config.seed}</small>
              </div>
              <div className="row-actions">
                <button
                  className="primary compact"
                  onClick={() => play(replay)}
                >
                  Watch
                </button>
                <button
                  className="secondary compact"
                  onClick={() =>
                    exportJson("strata-replay-" + id + ".json", replay)
                  }
                >
                  Export
                </button>
                <button className="text-button" onClick={() => remove(id)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
