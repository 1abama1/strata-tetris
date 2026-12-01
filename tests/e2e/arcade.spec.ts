import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { GameEngine, terminal } from "../../src/game/engine";
import type { Action } from "../../src/game/engine";
import { configFor, pieceSource, seededRandom } from "../../src/game/rules";
import { placement } from "../player";

const date = new Date("2026-04-23T13:00:00.000Z");

async function controlled(page: Page) {
  await page.clock.install({ time: date });
  await page.clock.pauseAt(new Date(date.getTime() + 2000));
  await page.goto("./");
}

async function disableCountdown(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Countdown", exact: true })
    .uncheck();
  await page.getByRole("button", { name: "Close dialog" }).click();
}

async function start(page: Page, name = "Marathon") {
  await page
    .getByRole("button", { name: new RegExp("^" + name + " ") })
    .click();
  await page
    .getByRole("button", { name: "Start game", exact: true })
    .first()
    .click();
  await page.clock.runFor(32);
}

const codes: Partial<Record<Action, string>> = {
  left: "ArrowLeft",
  right: "ArrowRight",
  cw: "ArrowUp",
  ccw: "KeyZ",
  drop: "Space",
};
async function playPlacement(page: Page, engine: GameEngine) {
  const actions = placement(engine);
  if (!actions.length) return;
  const keys = actions.map((action) => codes[action]!);
  await page.evaluate((commands) => {
    for (const code of commands) {
      for (const type of ["keydown", "keyup"]) {
        document.dispatchEvent(
          new KeyboardEvent(type, { code, bubbles: true, cancelable: true }),
        );
      }
    }
  }, keys);
  for (const action of actions) engine.dispatch(action);
}

async function findSeed(page: Page) {
  const details = page.getByText("Run details");
  await details.click();
  return (await details.locator("..").locator("dd").first().innerText()).trim();
}

test("starts Modern and Classic, handles keys, pauses, and restarts with one clock", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await controlled(page);
  await expect(
    page.getByRole("heading", { name: "Play", exact: true }),
  ).toBeVisible();
  await start(page);
  await expect(page.getByText("Get ready")).toBeVisible();
  await page.clock.runFor(3050);
  await expect(page.locator(".board-shell")).toHaveAttribute(
    "data-phase",
    "playing",
  );
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("KeyC");
  await expect(page.getByTestId("hold")).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.keyboard.press("Space");
  await expect(page.getByTestId("score")).not.toHaveText("000000");
  await expect(page.getByTestId("hold")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
  await page.keyboard.press("KeyP");
  await expect(
    page.getByRole("heading", { name: "Take a break." }),
  ).toBeVisible();
  const frozen = await page.getByTestId("timer").innerText();
  await page.clock.runFor(1500);
  await expect(page.getByTestId("timer")).toHaveText(frozen);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.clock.runFor(500);
  await expect(page.getByTestId("timer")).not.toHaveText(frozen);
  await page.keyboard.press("KeyR");
  await page.getByRole("button", { name: "Restart run", exact: true }).click();
  await expect(page.getByTestId("score")).toHaveText("000000");
  await page.clock.runFor(4032);
  const timer = await page.getByTestId("timer").innerText();
  expect(timer).toMatch(/^00:01\.[0-2]\d$/);
  await page.keyboard.press("KeyQ");
  await page.getByRole("button", { name: "Leave run", exact: true }).click();
  await start(page, "Classic");
  await page.clock.runFor(3050);
  await expect(page.getByTestId("hold")).toHaveCount(0);
  await page.getByText("Run details").click();
  await page.locator(".stage").focus();
  await page.keyboard.press("KeyH");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("pieces")).toHaveText("0");
  await page.clock.runFor(1000);
  await expect(page.getByTestId("pieces")).toHaveText("1");
  await expect(page.getByTestId("score")).toHaveText("000000");
  expect(errors).toEqual([]);
});

test("persists theme, volume, custom handling and remapped controls through export/import and reload", async ({
  page,
}) => {
  await controlled(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Handling" }).click();
  await page.getByLabel("DAS (ms)").fill("100");
  await page.getByLabel("ARR (ms)").fill("0");
  await page.getByRole("button", { name: "Graphics" }).click();
  await page.getByLabel("Theme", { exact: true }).selectOption("mono");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mono");
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await page
    .getByText("Master volume", { exact: true })
    .locator("..")
    .getByRole("slider")
    .fill("25");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Controls", exact: true })
    .click();
  await page.getByRole("button", { name: "Add key for Move left" }).click();
  await page.keyboard.press("KeyB");
  await expect(
    page.getByRole("button", { name: "Remove B from Move left" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Data", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export settings" }).click();
  const file = await (await download).path();
  await page.getByRole("button", { name: "Reset settings" }).click();
  await page.getByRole("button", { name: "Reset settings" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "paper");
  await page.getByLabel("Import settings").setInputFiles(file!);
  await expect(page.getByText("Settings imported.")).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mono");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Handling" }).click();
  await expect(page.getByLabel("ARR (ms)")).toHaveValue("0");
  await expect(page.getByLabel("DAS (ms)")).toHaveValue("100");
  await page.getByRole("button", { name: "Audio", exact: true }).click();
  await expect(
    page
      .getByText("Master volume", { exact: true })
      .locator("..")
      .getByRole("slider"),
  ).toHaveValue("25");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await start(page);
  await page.clock.runFor(3050);
  await page.getByText("Run details").click();
  await page.locator(".stage").focus();
  await page.keyboard.down("KeyB");
  await page.clock.runFor(115);
  await page.keyboard.up("KeyB");
  await expect(
    page.getByText("Moves / rotations").locator("..").locator("dd"),
  ).toHaveText(/^[34] \/ 0$/);
});

test("saves a real top-out once, verifies playback, and exports and imports the replay", async ({
  page,
}) => {
  await controlled(page);
  await disableCountdown(page);
  await start(page);
  for (let i = 0; i < 24; i++) await page.keyboard.press("Space");
  await expect(
    page.getByRole("heading", { name: "Game over", exact: true }),
  ).toBeVisible();
  const score = await page.getByTestId("score").innerText();
  await page.getByRole("button", { name: "Save replay" }).click();
  await expect(
    page.getByRole("button", { name: "Replay saved" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await expect(page.getByRole("row")).toHaveCount(2);
  await expect(page.getByText("Personal best", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Statistics", exact: true }).click();
  await expect(
    page.getByText("Runs played").locator("..").locator("dd"),
  ).toHaveText("1");
  await page.getByRole("button", { name: "Replays", exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await (await download).path();
  await page.getByLabel("Import replay").setInputFiles(file!);
  await expect(page.getByText("Replay imported.")).toBeVisible();
  await page
    .getByRole("button", { name: "Watch", exact: true })
    .first()
    .click();
  await page.getByLabel("Speed", { exact: true }).selectOption("4");
  await page.clock.runFor(180);
  await expect(
    page.getByText("Replay complete. Result verified."),
  ).toBeVisible();
  await expect(page.getByTestId("score")).toHaveText(score);
  await page.getByRole("button", { name: "Restart replay" }).click();
  await page.getByRole("button", { name: "Pause replay" }).click();
  await expect(
    page.getByRole("button", { name: "Resume replay" }),
  ).toBeVisible();
});

test("completes Sprint by clearing lines with actual moves and stores a timed best", async ({
  page,
}) => {
  await controlled(page);
  await disableCountdown(page);
  await start(page, "Sprint");
  const seed = await findSeed(page);
  const engine = new GameEngine(configFor("sprint", seed, { countdown: 0 }));
  engine.update(32);
  for (let i = 0; i < 150 && !terminal(engine.getSnapshot().phase); i++) {
    await playPlacement(page, engine);
    if (engine.getSnapshot().phase === "line-clear") {
      await page.clock.runFor(145);
      engine.update(145);
    }
  }
  expect(engine.getSnapshot().stats.lines).toBeGreaterThanOrEqual(40);
  await expect(
    page.getByRole("heading", { name: "Run complete" }),
  ).toBeVisible();
  await expect(page.getByTestId("lines")).toHaveText(/4[0-3] \/ 40/);
  await page.getByRole("button", { name: "Records", exact: true }).click();
  await page.getByLabel("Mode", { exact: true }).selectOption("sprint");
  await expect(page.getByRole("row")).toHaveCount(2);
});

test("runs Blitz to the exact deadline and saves a completed result", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await controlled(page);
  await page.evaluate(() => {
    // Keep each step below Runtime's 100 ms limit without running every 60 Hz
    // callback during two minutes of virtual time in slower browser workers.
    window.requestAnimationFrame = (callback) =>
      window.setTimeout(() => callback(performance.now()), 50);
    window.cancelAnimationFrame = (frame) => window.clearTimeout(frame);
  });
  await disableCountdown(page);
  await start(page, "Blitz");
  const seed = await findSeed(page);
  const engine = new GameEngine(configFor("blitz", seed, { countdown: 0 }));
  engine.update(33);
  const sequence: { delay: number; keys: string[] }[] = [];
  for (let i = 0; i < 102 && !terminal(engine.getSnapshot().phase); i++) {
    const moves = placement(engine);
    sequence.push({
      delay: 1 + i * 1200,
      keys: moves.map((move) => codes[move]!),
    });
    for (const move of moves) engine.dispatch(move);
    engine.update(1200);
  }
  expect(engine.getSnapshot().phase).toBe("completed");
  await page.evaluate((placements) => {
    for (const { delay, keys } of placements)
      window.setTimeout(() => {
        for (const code of keys)
          for (const type of ["keydown", "keyup"])
            document.dispatchEvent(
              new KeyboardEvent(type, {
                code,
                bubbles: true,
                cancelable: true,
              }),
            );
      }, delay);
  }, sequence);
  await page.clock.runFor(120_150);
  await expect(
    page.getByRole("heading", { name: "Run complete" }),
  ).toBeVisible();
  await expect(page.getByTestId("timer")).toHaveText("00:00.00");
  await expect(page.getByTestId("score")).not.toHaveText("000000");
});

test("starts seeded Custom practice, clears a real well, and derives Daily from UTC", async ({
  page,
}) => {
  await controlled(page);
  await disableCountdown(page);
  const seed = Array.from({ length: 50 }, (_, index) => String(index)).find(
    (candidate) => pieceSource("seven", seededRandom(candidate))() === "I",
  )!;
  await start(page, "Custom");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Seed", { exact: true }).fill(seed);
  await dialog.getByLabel("Starting board").selectOption("well");
  await dialog.getByLabel("Gravity", { exact: true }).selectOption("off");
  await dialog.getByRole("button", { name: "Start Custom" }).click();
  await page.clock.runFor(32);
  await page.keyboard.press("ArrowUp");
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await expect(page.getByTestId("lines")).toHaveText("4");
  await expect(page.getByText("Perfect clear · Quad clear")).toBeVisible();
  await page.keyboard.press("KeyQ");
  await page.getByRole("button", { name: "Leave run", exact: true }).click();
  await start(page, "Daily Challenge");
  await expect(page.getByTestId("lines")).toHaveText("0 / 60");
  expect(await findSeed(page)).toBe("strata-2026-04-23");
  await page.keyboard.press("KeyQ");
  await page.getByRole("button", { name: "Leave run", exact: true }).click();
  await start(page, "Zen");
  await expect(dialog.getByLabel("Gravity", { exact: true })).toHaveValue(
    "off",
  );
  await dialog.getByRole("button", { name: "Start Zen" }).click();
  await page.clock.runFor(1100);
  await page.keyboard.press("Space");
  await expect(page.getByTestId("score")).not.toHaveText("000000");
});

test("plays using touch, resizes the canvas, and pauses on a hidden document", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await controlled(page);
    await disableCountdown(page);
    await page
      .getByRole("region", { name: "Playfield" })
      .getByRole("button", { name: "Start game" })
      .tap();
    await page.clock.runFor(30);
    const canvas = page.getByRole("img", { name: "Falling block playfield" });
    const portrait = (await canvas.boundingBox())!.width;
    await page.getByRole("button", { name: "Move left", exact: true }).tap();
    await page.getByRole("button", { name: "Hard drop", exact: true }).tap();
    await expect(page.getByTestId("score")).not.toHaveText("000000");
    await page.setViewportSize({ width: 844, height: 390 });
    await page.clock.runFor(50);
    expect((await canvas.boundingBox())!.width).not.toEqual(portrait);
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page.getByRole("heading", { name: "Take a break." }),
    ).toBeVisible();
    await page.clock.runFor(1200);
    const paused = await page.getByTestId("timer").innerText();
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByRole("button", { name: "Resume", exact: true }).tap();
    await page.clock.runFor(220);
    await expect(page.getByTestId("timer")).not.toHaveText(paused);
  } finally {
    await context.close();
  }
});

test("opens the production build from its offline cache", async ({
  context,
  page,
}) => {
  await page.goto("./");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener(
          "controllerchange",
          () => resolve(),
          { once: true },
        );
      });
  });
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Play", exact: true }),
  ).toBeVisible();
});
