import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { CONTROLS, CONTROL_LABEL, defaultKeys, keyLabel } from "../game/input";
import type { Control } from "../game/input";
import { MODES, PRESETS } from "../game/rules";
import type { Mode } from "../game/rules";
import {
  defaultSettings,
  exportJson,
  parseSettings,
  THEME_LABELS,
  THEMES,
  validKey,
} from "../browser/data";
import type { DataStore, Practice, Settings } from "../browser/data";
import { objectOf } from "../game/replay";
import { catalog } from "./catalog";

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const reference = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = reference.current;
    if (!element) return;
    const trigger = document.activeElement;
    element.showModal();
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={reference}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="dialog-header">
        <h2 id="dialog-title">{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          ×
        </button>
      </header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}

export function Toggle({
  label,
  value,
  set,
}: {
  label: string;
  value: boolean;
  set: (value: boolean) => void;
}) {
  return (
    <label className="field toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  );
}

export function NumberField({
  label,
  value,
  set,
  min,
  max,
  range = false,
  unit = "",
}: {
  label: string;
  value: number;
  set: (value: number) => void;
  min: number;
  max: number;
  range?: boolean;
  unit?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="number-field">
        <input
          aria-label={label}
          type={range ? "range" : "number"}
          value={value}
          min={min}
          max={max}
          onChange={(e) => {
            const value = e.target.valueAsNumber;
            if (Number.isFinite(value))
              set(Math.max(min, Math.min(max, Math.round(value))));
          }}
        />
        {range && (
          <output>
            {value}
            {unit}
          </output>
        )}
      </span>
    </label>
  );
}

export function Choice<T extends string>({
  label,
  value,
  set,
  values,
  labels,
}: {
  label: string;
  value: T;
  set: (value: T) => void;
  values: readonly T[];
  labels?: Partial<Record<T, string>>;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value as T)}
      >
        {values.map((option) => (
          <option value={option} key={option}>
            {labels?.[option] ?? option}
          </option>
        ))}
      </select>
    </label>
  );
}

const settingsTabs = [
  "Gameplay",
  "Handling",
  "Graphics",
  "Audio",
  "Controls",
  "Data",
] as const;
type SettingsTab = (typeof settingsTabs)[number];

export function SettingsPanel({
  settings,
  store,
  fullscreen,
}: {
  settings: Settings;
  store: DataStore;
  fullscreen: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>("Gameplay");
  const [notice, setNotice] = useState("");
  const [rule, setRule] = useState<"classic" | "modern">("modern");
  const [binding, setBinding] = useState<Control | null>(null);
  const reset = useRef<"statistics" | "records" | "settings" | null>(null);
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    store.write({ settings: { ...store.get().settings, [key]: value } });
    setNotice("");
  };
  const handling = <K extends keyof Settings["handling"]>(
    key: K,
    value: Settings["handling"][K],
  ) => set("handling", { ...store.get().settings.handling, [key]: value });
  const toggle = (
    label: string,
    key: {
      [K in keyof Settings]: Settings[K] extends boolean ? K : never;
    }[keyof Settings],
  ) => (
    <Toggle
      label={label}
      value={settings[key]}
      set={(value) => set(key, value)}
    />
  );
  const pct = (
    label: string,
    key:
      "ghostOpacity" | "scale" | "intensity" | "master" | "music" | "effects",
  ) => (
    <NumberField
      label={label}
      value={settings[key]}
      set={(value) => set(key, value)}
      min={key === "scale" ? 70 : 0}
      max={key === "scale" ? 110 : 100}
      unit="%"
      range
    />
  );

  function updateKeys(action: Control, keys: string[]) {
    set("keys", {
      ...settings.keys,
      [rule]: { ...settings.keys[rule], [action]: keys },
    });
  }

  async function importSettings(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      if (file.size > 32_000) throw new Error();
      const data = objectOf(JSON.parse(await file.text()) as unknown);
      if (data.version !== 1 || !Object.keys(objectOf(data.settings)).length)
        throw new Error();
      store.write({ settings: parseSettings(data.settings) });
      setNotice("Settings imported.");
    } catch {
      setNotice("Choose a valid Strata settings file (up to 32 KB).");
    }
  }

  function clear(kind: NonNullable<typeof reset.current>) {
    if (reset.current !== kind) {
      reset.current = kind;
      setNotice("Press the same button again to confirm.");
      return;
    }
    reset.current = null;
    if (kind === "settings") store.write({ settings: defaultSettings() });
    else if (kind === "records") store.write({ attempts: [] });
    else store.clearStatistics();
    setNotice("Done.");
  }

  return (
    <>
      <div className="tab-strip" aria-label="Settings sections">
        {settingsTabs.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              setTab(name);
              setBinding(null);
              setNotice("");
              reset.current = null;
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="settings-fields">
        {tab === "Gameplay" && (
          <>
            <Choice
              label="Default mode"
              value={settings.defaultMode}
              set={(v) => set("defaultMode", v)}
              values={MODES}
              labels={Object.fromEntries(
                MODES.map((mode) => [mode, catalog[mode].name]),
              )}
            />
            <NumberField
              label="Starting level"
              min={0}
              max={15}
              value={settings.level}
              set={(value) => set("level", value)}
            />
            {toggle("Level progression", "progress")}
            {toggle("Endless Marathon", "endless")}
            {toggle("Ghost piece", "ghost")}
            {pct("Ghost opacity", "ghostOpacity")}
            <NumberField
              label="Practice previews"
              min={0}
              max={8}
              value={settings.preview}
              set={(value) => set("preview", value)}
            />
            {toggle("Practice hold", "hold")}
            {toggle("180° rotation", "halfTurn")}
            {toggle("Countdown", "countdown")}
            {toggle("Auto-pause on focus loss", "autoPause")}
            {toggle("Confirm restart", "confirm")}
          </>
        )}
        {tab === "Handling" && (
          <>
            <NumberField
              label="DAS (ms)"
              min={0}
              max={500}
              value={settings.handling.das}
              set={(value) => handling("das", value)}
            />
            <NumberField
              label="ARR (ms)"
              min={0}
              max={250}
              value={settings.handling.arr}
              set={(value) => handling("arr", value)}
            />
            <NumberField
              label="Soft drop (ms)"
              min={0}
              max={250}
              value={settings.handling.softInterval}
              set={(value) => handling("softInterval", value)}
            />
            <Toggle
              label="Carry DAS across pieces"
              value={settings.handling.carry}
              set={(value) => handling("carry", value)}
            />
            <Toggle
              label="Reset DAS on direction change"
              value={settings.handling.resetDirection}
              set={(v) => handling("resetDirection", v)}
            />
            <Choice
              label="Opposite directions"
              value={settings.handling.opposite}
              values={["last", "neutral"]}
              labels={{ last: "Last pressed wins", neutral: "Neither moves" }}
              set={(v) => handling("opposite", v)}
            />
            {toggle("Input buffer", "buffer")}
            {toggle("Initial rotation", "irs")}
            {toggle("Initial hold", "ihs")}
            <p className="muted">
              ARR and soft drop set to zero move directly to the wall or landing
              surface.
            </p>
          </>
        )}
        {tab === "Graphics" && (
          <>
            <Choice
              label="Theme"
              value={settings.theme}
              values={THEMES}
              labels={THEME_LABELS}
              set={(v) => set("theme", v)}
            />
            {toggle("Grid", "grid")}
            {toggle("Cell borders", "borders")}
            <Choice
              label="Ghost style"
              value={settings.ghostStyle}
              values={["outline", "filled"]}
              set={(v) => set("ghostStyle", v)}
            />
            {toggle("Particles", "particles")}
            {toggle("Hard drop effect", "dropEffect")}
            {toggle("Line clear effect", "lineEffect")}
            {toggle("Screen shake", "shake")}
            {toggle("Reduced motion", "reduced")}
            {pct("Animation intensity", "intensity")}
            {pct("Board scale", "scale")}
            <button className="secondary" onClick={fullscreen}>
              Toggle fullscreen
            </button>
          </>
        )}
        {tab === "Audio" && (
          <>
            {pct("Master volume", "master")}
            {pct("Effects volume", "effects")}
            {pct("Music volume", "music")}
            {toggle("Mute", "mute")}
            {toggle("Movement sounds", "movementAudio")}
            {toggle("Rotation sounds", "rotationAudio")}
          </>
        )}
        {tab === "Controls" && (
          <>
            <Choice
              label="Touch controls"
              value={settings.touch}
              values={["auto", "on", "off"]}
              set={(v) => set("touch", v)}
            />
            <Choice
              label="Touch layout"
              value={settings.touchLayout}
              values={["standard", "mirror"]}
              set={(v) => set("touchLayout", v)}
            />
            {toggle("Board gestures", "gestures")}
            <Choice
              label="Keyboard rules"
              value={rule}
              values={["modern", "classic"]}
              set={(v) => {
                setRule(v);
                setBinding(null);
              }}
            />
            {CONTROLS.map((action) => (
              <div className="field key-field" key={action}>
                <span>{CONTROL_LABEL[action]}</span>
                <div className="key-actions">
                  {settings.keys[rule][action].map((code) => (
                    <button
                      className="key-chip"
                      key={code}
                      aria-label={
                        "Remove " +
                        keyLabel(code) +
                        " from " +
                        CONTROL_LABEL[action]
                      }
                      onClick={() =>
                        updateKeys(
                          action,
                          settings.keys[rule][action].filter(
                            (key) => key !== code,
                          ),
                        )
                      }
                    >
                      {keyLabel(code)} ×
                    </button>
                  ))}
                  {settings.keys[rule][action].length < 3 && (
                    <button
                      className="secondary compact"
                      aria-label={"Add key for " + CONTROL_LABEL[action]}
                      onClick={(event) => {
                        event.currentTarget.focus();
                        setBinding(action);
                        setNotice("");
                      }}
                      onBlur={() =>
                        setBinding((current) =>
                          current === action ? null : current,
                        )
                      }
                      onKeyDown={(e) => {
                        if (binding !== action || e.code === "Tab") return;
                        e.preventDefault();
                        if (e.code === "Backspace") {
                          setBinding(null);
                          return;
                        }
                        if (!validKey(e.code)) {
                          setNotice(
                            "Choose a letter, number or a supported control key.",
                          );
                          return;
                        }
                        const conflict = CONTROLS.find((other) =>
                          settings.keys[rule][other].includes(e.code),
                        );
                        if (conflict) {
                          setNotice(
                            keyLabel(e.code) +
                              " is assigned to " +
                              CONTROL_LABEL[conflict] +
                              ".",
                          );
                          return;
                        }
                        updateKeys(action, [
                          ...settings.keys[rule][action],
                          e.code,
                        ]);
                        setBinding(null);
                      }}
                    >
                      {binding === action ? "Press a key" : "+ Key"}
                    </button>
                  )}
                  <button
                    className="text-button"
                    aria-label={"Reset " + CONTROL_LABEL[action]}
                    onClick={() => {
                      const keymap = { ...settings.keys[rule] };
                      const keys = defaultKeys(rule)[action];
                      for (const other of CONTROLS)
                        if (other !== action)
                          keymap[other] = keymap[other].filter(
                            (code) => !keys.includes(code),
                          );
                      set("keys", {
                        ...settings.keys,
                        [rule]: { ...keymap, [action]: keys },
                      });
                    }}
                  >
                    Reset
                  </button>
                </div>
              </div>
            ))}
            <button
              className="secondary"
              onClick={() =>
                set("keys", {
                  classic: defaultKeys("classic"),
                  modern: defaultKeys("modern"),
                })
              }
            >
              Reset all keybindings
            </button>
          </>
        )}
        {tab === "Data" && (
          <div className="data-buttons">
            <button
              className="secondary"
              onClick={() =>
                exportJson("strata-settings.json", { version: 1, settings })
              }
            >
              Export settings
            </button>
            <label className="secondary file-button">
              Import settings
              <input
                type="file"
                accept=".json,application/json"
                onChange={importSettings}
              />
            </label>
            <button
              className="secondary"
              onClick={() =>
                exportJson("strata-statistics.json", {
                  version: 1,
                  lifetime: store.get().lifetime,
                  attempts: store.get().attempts,
                })
              }
            >
              Export statistics
            </button>
            <button className="secondary" onClick={() => clear("statistics")}>
              Clear statistics
            </button>
            <button className="secondary" onClick={() => clear("records")}>
              Clear records
            </button>
            <button className="secondary" onClick={() => clear("settings")}>
              Reset settings
            </button>
          </div>
        )}
        {(notice || store.getError()) && (
          <p className="notice" role="status">
            {notice || store.getError()}
          </p>
        )}
      </div>
    </>
  );
}

export function PracticePanel({
  mode,
  initial,
  start,
}: {
  mode: "zen" | "custom";
  initial: Practice;
  start: (config: Practice) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const put = <K extends keyof Practice>(key: K, value: Practice[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const field = (
    label: string,
    key:
      | "level"
      | "gravity"
      | "lockDelay"
      | "preview"
      | "das"
      | "arr"
      | "clearDelay"
      | "spawnDelay",
    min: number,
    max: number,
  ) => (
    <NumberField
      label={label}
      value={draft[key]}
      set={(v) => put(key, v)}
      min={min}
      max={max}
    />
  );
  return (
    <form
      className="settings-fields"
      onSubmit={(event) => {
        event.preventDefault();
        start(draft);
      }}
    >
      {mode === "custom" && (
        <Choice
          label="Ruleset"
          value={draft.rules}
          values={["modern", "classic"]}
          set={(v) => put("rules", v)}
        />
      )}
      <Choice
        label="Randomizer"
        value={draft.randomizer}
        values={["seven", "deck", "random"]}
        labels={{
          seven: "7-piece bag",
          deck: "28-piece bag",
          random: "Pure random",
        }}
        set={(v) => put("randomizer", v)}
      />
      <label className="field">
        Seed{" "}
        <input
          type="text"
          maxLength={64}
          value={draft.seed}
          placeholder="Random seed"
          onChange={(e) => put("seed", e.target.value)}
        />
      </label>
      {field("Initial level", "level", draft.rules === "classic" ? 0 : 1, 15)}
      <Choice
        label="Gravity"
        value={draft.speed}
        values={["curve", "fixed", "off"]}
        set={(v) => put("speed", v)}
      />
      {draft.speed === "fixed" &&
        field("Gravity interval (ms)", "gravity", 5, 5000)}
      <Choice
        label="Starting board"
        value={draft.preset}
        values={PRESETS}
        set={(v) => put("preset", v)}
      />
      {draft.rules !== "classic" &&
        field("Lock delay (ms)", "lockDelay", 0, 2000)}
      {field("Preview pieces", "preview", 0, 8)}
      {draft.rules !== "classic" && (
        <>
          <Toggle label="Hold" value={draft.hold} set={(v) => put("hold", v)} />
          <Toggle
            label="180° rotation"
            value={draft.halfTurn}
            set={(v) => put("halfTurn", v)}
          />
        </>
      )}
      <Toggle
        label="Ghost piece"
        value={draft.ghost}
        set={(v) => put("ghost", v)}
      />
      {mode === "custom" && (
        <>
          {field("DAS (ms)", "das", 0, 500)}
          {field("ARR (ms)", "arr", 0, 250)}
          {field("Line clear delay (ms)", "clearDelay", 0, 1000)}
          {field("Spawn delay (ms)", "spawnDelay", 0, 1000)}
        </>
      )}
      <button className="primary" type="submit">
        Start {catalog[mode as Mode].name}
      </button>
    </form>
  );
}
