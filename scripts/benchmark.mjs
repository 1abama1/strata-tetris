import { chromium } from "@playwright/test";

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  await page.goto("http://127.0.0.1:4173/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Countdown", exact: true })
    .uncheck();
  await page
    .getByRole("checkbox", { name: "Confirm restart", exact: true })
    .uncheck();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Start game", exact: true }).click();
  const protocol = await page.context().newCDPSession(page);
  await protocol.send("Performance.enable");
  const taskDuration = async () =>
    (await protocol.send("Performance.getMetrics")).metrics.find(
      (entry) => entry.name === "TaskDuration",
    )?.value ?? 0;
  await protocol.send("HeapProfiler.collectGarbage");
  const beforeHeap = await protocol.send("Runtime.getHeapUsage");
  const beforeTasks = await taskDuration();

  const performance = await page.evaluate(async () => {
    const frames = [];
    const input = [];
    const tasks = [];
    let canvasPaints = 0;
    const observer =
      typeof PerformanceObserver === "function" &&
      PerformanceObserver.supportedEntryTypes.includes("longtask")
        ? new PerformanceObserver((list) =>
            tasks.push(...list.getEntries().map((entry) => entry.duration)),
          )
        : null;
    observer?.observe({ type: "longtask" });
    const ctx = CanvasRenderingContext2D.prototype;
    const fill = ctx.fillRect;
    let inputAt = null;
    ctx.fillRect = function (...args) {
      fill.apply(this, args);
      if (args[2] === this.canvas.width && args[3] === this.canvas.height)
        canvasPaints++;
      if (inputAt !== null) {
        input.push(window.performance.now() - inputAt);
        inputAt = null;
      }
    };
    await new Promise((resolve) => {
      let last;
      function sample(now) {
        if (last !== undefined) frames.push(now - last);
        last = now;
        if (frames.length > 0 && frames.length % 6 === 0) {
          const code = frames.length % 12 === 0 ? "ArrowLeft" : "ArrowRight";
          inputAt = window.performance.now();
          for (const type of ["keydown", "keyup"]) {
            document.dispatchEvent(
              new KeyboardEvent(type, {
                code,
                bubbles: true,
                cancelable: true,
              }),
            );
          }
          inputAt = null;
        }
        if (frames.length < 180) requestAnimationFrame(sample);
        else resolve();
      }
      requestAnimationFrame(sample);
    });
    ctx.fillRect = fill;
    observer?.disconnect();
    const percentile = (values, ratio) =>
      [...values].sort((a, b) => a - b)[
        Math.floor((values.length - 1) * ratio)
      ] ?? 0;
    return {
      frames: frames.length,
      averageFps:
        (1000 * frames.length) /
        frames.reduce((sum, duration) => sum + duration, 0),
      frameMedianMs: percentile(frames, 0.5),
      frameP95Ms: percentile(frames, 0.95),
      inputSamples: input.length,
      canvasPaints,
      inputToCanvasMedianMs: percentile(input, 0.5),
      inputToCanvasP95Ms: percentile(input, 0.95),
      longTasks: tasks.length,
      longTaskMs: tasks.reduce((sum, ms) => sum + ms, 0),
    };
  });
  const mainThreadTaskMs = ((await taskDuration()) - beforeTasks) * 1000;

  for (let index = 0; index < 25; index++) {
    await page.keyboard.press("KeyR");
    await page.locator(".stage").focus();
    await page.keyboard.press("Space");
  }
  await protocol.send("HeapProfiler.collectGarbage");
  const afterHeap = await protocol.send("Runtime.getHeapUsage");
  console.log(
    JSON.stringify(
      {
        chromium: browser.version(),
        ...performance,
        mainThreadTaskMs,
        beforeHeapMiB: beforeHeap.usedSize / 2 ** 20,
        afterHeapMiB: afterHeap.usedSize / 2 ** 20,
        restarts: 25,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
