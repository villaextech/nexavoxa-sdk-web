import { DEFAULT_BASE_URL } from "../api";
import { languageFor } from "./labels";
import type { Language } from "./labels";

/** What `NexaVoxaWidget.create` takes. The script tag's `data-*` attributes give the same. */
export interface WidgetOptions {
  /** The agent's publishable key, `pk_...`. Required. */
  key: string;
  /** The button's and the accents' colour, `#rrggbb` or `#rgb`. */
  color?: string | undefined;
  /** The corner the button sits in: `right` (default) or `left`. */
  position?: string | undefined;
  /** Pixels between the button and the bottom of the page, 0 to 400. Default 20. */
  bottom?: string | number | undefined;
  /** `light`, `dark` or `auto` (default: whichever suits the page's background). */
  theme?: string | undefined;
  /** The panel's title: your agent's or your business's name. */
  title?: string | undefined;
  /** The words on the floating button. An empty string leaves only the icon. */
  buttonLabel?: string | undefined;
  /** What the panel says before the call. */
  greeting?: string | undefined;
  /** The language of the widget's own words: `en`, `es`, `ur` or `ar`. Default: the page's. */
  lang?: string | undefined;
  /** Your Cloudflare Turnstile widget's site key, when the key's Turnstile is on. */
  turnstileSiteKey?: string | undefined;
  /** The API's address. Default `https://api.nexavoxa.com`. */
  baseUrl?: string | undefined;
}

/** Options after checking: every value is safe to use. */
export interface Settings {
  key: string;
  color: string;
  position: "left" | "right";
  bottom: number;
  theme: "light" | "dark" | "auto";
  /** Null: the language's own words. */
  title: string | null;
  buttonLabel: string | null;
  greeting: string | null;
  lang: Language;
  turnstileSiteKey: string | null;
  baseUrl: string;
}

export const DEFAULT_COLOR = "#2563eb";
export const DEFAULT_BOTTOM = 20;

const KEY_RE = /^pk_[A-Za-z0-9_-]{8,61}$/;
const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const TURNSTILE_RE = /^[A-Za-z0-9_.-]{16,100}$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The widget can't run with these options. The message is for the website's owner. */
export class WidgetSetupError extends Error {}

/**
 * Checks the options. A bad look (colour, position, theme...) is reported with `warn` and replaced
 * by the default, so the button still shows. A bad key or API address throws: there is nothing
 * useful to show without them.
 */
export function readOptions(
  options: WidgetOptions,
  warn: (message: string) => void,
  pageLang: string | null = null,
): Settings {
  if (!options || typeof options !== "object") {
    throw new WidgetSetupError('Pass the options: { key: "pk_..." }.');
  }
  const bad = (name: string, expected: string) =>
    warn(`${name} is not valid, so it is ignored. Use ${expected}.`);

  let color = DEFAULT_COLOR;
  const rawColor = text(options.color);
  if (rawColor) {
    if (HEX_RE.test(rawColor)) color = longHex(rawColor);
    else bad("color", "a colour like #2563eb");
  }

  let position: Settings["position"] = "right";
  const rawPosition = text(options.position)
    ?.toLowerCase()
    .replace(/^bottom-/, "");
  if (rawPosition) {
    if (rawPosition === "left" || rawPosition === "right") position = rawPosition;
    else bad("position", "left or right");
  }

  let bottom = DEFAULT_BOTTOM;
  const rawBottom = text(options.bottom);
  if (rawBottom) {
    const value = Number(rawBottom.replace(/px$/i, ""));
    if (Number.isFinite(value) && value >= 0 && value <= 400) bottom = Math.round(value);
    else bad("bottom", "a number of pixels from 0 to 400");
  }

  let theme: Settings["theme"] = "auto";
  const rawTheme = text(options.theme)?.toLowerCase();
  if (rawTheme) {
    if (rawTheme === "light" || rawTheme === "dark" || rawTheme === "auto") theme = rawTheme;
    else bad("theme", "light, dark or auto");
  }

  const rawLang = text(options.lang);
  const asked = languageFor(rawLang);
  if (rawLang && !asked) bad("lang", "en, es, ur or ar");

  let turnstileSiteKey: string | null = null;
  const rawSiteKey = text(options.turnstileSiteKey);
  if (rawSiteKey) {
    if (TURNSTILE_RE.test(rawSiteKey)) turnstileSiteKey = rawSiteKey;
    else bad("turnstile-sitekey", "your Turnstile widget's site key, from Cloudflare");
  }

  return {
    key: checkedKey(options.key),
    color,
    position,
    bottom,
    theme,
    title: clip(options.title, 80) || null,
    // An empty label is a choice (only the icon); a missing one is not.
    buttonLabel: options.buttonLabel == null ? null : clip(options.buttonLabel, 40),
    greeting: clip(options.greeting, 400) || null,
    lang: asked ?? languageFor(pageLang) ?? "en",
    turnstileSiteKey,
    baseUrl: checkedBaseUrl(options.baseUrl),
  };
}

/** The options a script tag carries in its `data-*` attributes. */
export function optionsFromScript(script: HTMLScriptElement): WidgetOptions {
  const data = (name: string) => script.getAttribute(`data-${name}`) ?? undefined;
  return {
    key: data("key") ?? "",
    color: data("color"),
    position: data("position"),
    bottom: data("bottom"),
    theme: data("theme"),
    title: data("title"),
    buttonLabel: data("button-label"),
    greeting: data("greeting"),
    lang: data("lang"),
    turnstileSiteKey: data("turnstile-sitekey"),
    baseUrl: data("base-url"),
  };
}

function checkedKey(raw: unknown): string {
  const key = text(raw);
  if (!key) {
    throw new WidgetSetupError('No key: add data-key="pk_..." to the script tag.');
  }
  if (key.startsWith("nxa_")) {
    // Never repeat the key here: the console is public too.
    throw new WidgetSetupError(
      "This is a secret API key (nxa_...). Take it out of the page now and replace it: anybody " +
        "could have copied it. The widget needs the agent's publishable key (pk_...).",
    );
  }
  if (!KEY_RE.test(key)) {
    throw new WidgetSetupError("The key is not a publishable key (pk_...). Copy it again.");
  }
  return key;
}

function checkedBaseUrl(raw: unknown): string {
  const value = text(raw);
  if (!value) return DEFAULT_BASE_URL;
  let url: URL | null = null;
  try {
    url = new URL(value);
  } catch {
    // reported below
  }
  if (
    !url ||
    !(url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname)))
  ) {
    throw new WidgetSetupError("base-url must be an https address, like https://api.nexavoxa.com.");
  }
  // A pasted ".../v1" would double the path.
  return (url.origin + url.pathname).replace(/\/+$/, "").replace(/\/v1$/, "");
}

function text(raw: unknown): string | undefined {
  if (typeof raw !== "string" && typeof raw !== "number") return undefined;
  return String(raw).trim() || undefined;
}

function clip(raw: unknown, max: number): string {
  const value = (text(raw) ?? "").replace(/\s+/g, " ");
  return [...value].slice(0, max).join("");
}

function longHex(hex: string): string {
  const digits = hex.slice(1).toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join("") : digits}`;
}
