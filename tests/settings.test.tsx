// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { DataStore, defaultSettings, parseSettings } from "../src/browser/data";
import { SettingsPanel } from "../src/ui/Dialogs";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function Harness({ store }: { store: DataStore }) {
  const { settings } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <SettingsPanel settings={settings} store={store} fullscreen={() => {}} />
  );
}

describe("settings UI and storage", () => {
  it("validates damaged values, unknown themes, duplicate keys, and an unreadable save", () => {
    const values = parseSettings({
      handling: { arr: -1 },
      theme: "bad",
      keys: { modern: { left: ["KeyK"], right: ["KeyK"] } },
    });
    expect(values.theme).toBe("paper");
    expect(values.handling.arr).toBe(30);
    expect(values.keys.modern.right).toEqual([]);
    localStorage.setItem("strata.arcade.v1", "{");
    expect(new DataStore().get().settings).toEqual(defaultSettings());
  });

  it("binds physical keys, detects conflicts, and persists handling changes across stores", () => {
    const store = new DataStore();
    render(<Harness store={store} />);
    fireEvent.click(screen.getByRole("button", { name: "Controls" }));
    const bind = screen.getByRole("button", { name: "Add key for Move left" });
    fireEvent.click(bind);
    fireEvent.keyDown(bind, { code: "ArrowRight" });
    expect(screen.getByRole("status").textContent).toContain("Move right");
    fireEvent.keyDown(bind, { code: "KeyU" });
    expect(store.get().settings.keys.modern.left).toEqual([
      "ArrowLeft",
      "KeyU",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Handling" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "ARR (ms)" }), {
      target: { value: 0 },
    });
    expect(new DataStore().get().settings.handling.arr).toBe(0);
  });
});
