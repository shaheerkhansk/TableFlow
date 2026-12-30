import type { CSSProperties } from "react";

/** Theme attribute plus the brand color, with button text that stays readable on it. */
export function themeProps(theme?: string, color?: string) {
  const hex = /^#[0-9a-fA-F]{6}$/.test(color ?? "") ? color! : "#0071e3";
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const ink = (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "#111111" : "#ffffff";
  return { "data-theme": theme || "classic", style: { "--blue": hex, "--on-accent": ink } as CSSProperties };
}
