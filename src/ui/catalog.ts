import type { Mode } from "../game/rules";

export const catalog: Record<
  Mode,
  { name: string; description: string; symbol: string; color: string }
> = {
  marathon: {
    name: "Marathon",
    description: "Clear 150 lines",
    symbol: "◈",
    color: "violet",
  },
  classic: {
    name: "Classic",
    description: "Retro rules, rising speed",
    symbol: "▦",
    color: "blue",
  },
  sprint: {
    name: "Sprint",
    description: "Race to 40 lines",
    symbol: "»",
    color: "green",
  },
  blitz: {
    name: "Blitz",
    description: "Score in 2 minutes",
    symbol: "ϟ",
    color: "orange",
  },
  zen: {
    name: "Zen",
    description: "Practice at your pace",
    symbol: "◎",
    color: "pink",
  },
  daily: {
    name: "Daily Challenge",
    description: "A new seed every day",
    symbol: "◷",
    color: "blue",
  },
  custom: {
    name: "Custom",
    description: "Make your own rules",
    symbol: "✣",
    color: "slate",
  },
};
