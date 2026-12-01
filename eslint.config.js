import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "public/sw.js",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["scripts/benchmark.mjs"],
    languageOptions: {
      globals: {
        CanvasRenderingContext2D: "readonly",
        PerformanceObserver: "readonly",
        console: "readonly",
        document: "readonly",
        KeyboardEvent: "readonly",
        requestAnimationFrame: "readonly",
        window: "readonly",
      },
    },
  },
);
