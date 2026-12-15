/** Colours the widget works out, so its text can be read whatever accent or page it gets. */

type Rgb = [number, number, number];

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
}

function luminance(color: Rgb): number {
  const [r, g, b] = color.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two `#rrggbb` colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Black or white: whichever reads better on `accent` (one of them always passes 4.5:1). */
export function textOn(accent: string): string {
  return contrast(accent, "#ffffff") >= contrast(accent, "#000000") ? "#ffffff" : "#000000";
}

/** `accent`, moved towards black or white until it stands out from `surface` by `ratio`. */
export function readableOn(accent: string, surface: string, ratio: number): string {
  const towards = luminance(rgb(surface)) > 0.18 ? BLACK : WHITE;
  const from = rgb(accent);
  for (let step = 0; step <= 20; step++) {
    const mixed = hex(from.map((c, i) => c + ((towards[i] as number) - c) * (step / 20)) as Rgb);
    if (contrast(mixed, surface) >= ratio) return mixed;
  }
  return hex(towards);
}

/**
 * Whether a computed CSS colour is dark: true, false, or null when it says nothing (transparent,
 * or a form not read here). Browsers keep `oklch()` and friends as they were written.
 */
export function isDarkColor(css: string): boolean | null {
  const match = /^([a-z]+)\((.*)\)$/i.exec(css.trim());
  if (!match) return null;
  const name = (match[1] as string).toLowerCase();
  const parts = (match[2] as string).split(/[\s,/]+/).filter(Boolean);
  const number = (part: string | undefined, percentOf: number) =>
    part === undefined
      ? NaN
      : part.endsWith("%")
        ? (parseFloat(part) / 100) * percentOf
        : parseFloat(part);
  const space = name === "color" ? parts.shift() : undefined;
  const alpha = parts.length > 3 ? number(parts[3], 1) : 1;
  if (!(alpha >= 0.5)) return null;
  if (name === "oklch" || name === "oklab") {
    const lightness = number(parts[0], 1);
    return Number.isNaN(lightness) ? null : lightness < 0.6;
  }
  if (name === "lab" || name === "lch") {
    const lightness = number(parts[0], 100);
    return Number.isNaN(lightness) ? null : lightness < 50;
  }
  const scale = name === "rgb" || name === "rgba" ? 1 : space ? 255 : NaN;
  const channels = parts.slice(0, 3).map((p) => number(p, 255 / (scale || 1)) * scale) as Rgb;
  if (channels.length < 3 || channels.some(Number.isNaN)) return null;
  return luminance(channels) < 0.18;
}

/** Whether the page around the widget is dark: its background, else its `color-scheme`. */
export function pageIsDark(doc: Document): boolean {
  const view = doc.defaultView;
  if (!view) return false;
  for (const element of [doc.body, doc.documentElement]) {
    if (!element) continue;
    const dark = isDarkColor(view.getComputedStyle(element).backgroundColor);
    if (dark !== null) return dark;
  }
  const scheme = view.getComputedStyle(doc.documentElement).getPropertyValue("color-scheme");
  if (!/dark/.test(scheme)) return false;
  // "light dark": the browser paints the page by the visitor's own setting.
  return (
    !/light/.test(scheme) || view.matchMedia?.("(prefers-color-scheme: dark)").matches === true
  );
}
