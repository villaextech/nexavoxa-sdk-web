import { describe, expect, it, vi } from "vitest";
import { contrast, isDarkColor, readableOn, textOn } from "../../src/widget/color";
import { LABELS, languageFor, whenText } from "../../src/widget/labels";
import { optionsFromScript, readOptions, WidgetSetupError } from "../../src/widget/options";
import type { WidgetOptions } from "../../src/widget/options";

const KEY = "pk_test_key_0123456789";
const read = (options: Partial<WidgetOptions> = {}, pageLang: string | null = null) => {
  const warn = vi.fn<(message: string) => void>();
  return { settings: readOptions({ key: KEY, ...options }, warn, pageLang), warn };
};

describe("options", () => {
  it("only needs a key", () => {
    const { settings, warn } = read();
    expect(settings).toEqual({
      key: KEY,
      color: "#2563eb",
      position: "right",
      bottom: 20,
      theme: "auto",
      title: null,
      buttonLabel: null,
      greeting: null,
      lang: "en",
      turnstileSiteKey: null,
      baseUrl: "https://api.nexavoxa.com",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("takes every attribute from the script tag", () => {
    const script = document.createElement("script");
    const attributes = {
      key: ` ${KEY} `,
      color: "#0F0",
      position: "bottom-left",
      bottom: "90px",
      theme: "Dark",
      title: "Maya",
      "button-label": "",
      greeting: "Hi,\n  there",
      lang: "es-MX",
      "turnstile-sitekey": "0x4AAAAAAA_site_key",
      "base-url": "https://api-staging.nexavoxa.com/v1/",
    };
    for (const [name, value] of Object.entries(attributes)) {
      script.setAttribute(`data-${name}`, value);
    }
    const { settings, warn } = read(optionsFromScript(script));
    expect(settings).toEqual({
      key: KEY,
      color: "#00ff00",
      position: "left",
      bottom: 90,
      theme: "dark",
      title: "Maya",
      buttonLabel: "", // only the icon
      greeting: "Hi, there",
      lang: "es",
      turnstileSiteKey: "0x4AAAAAAA_site_key",
      baseUrl: "https://api-staging.nexavoxa.com",
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["color", "red;}*{display:none"],
    ["color", "#12345"],
    ["position", "middle"],
    ["bottom", "-5"],
    ["bottom", "1e9"],
    ["bottom", "calc(1px)"],
    ["theme", "neon"],
    ["lang", "xx"],
    ["lang", "constructor"],
    ["turnstileSiteKey", "no"],
  ] as const)("a bad %s (%s) is the default, with a warning", (name, value) => {
    const { settings, warn } = read({ [name]: value });
    expect(settings).toEqual(read().settings);
    expect(warn).toHaveBeenCalledOnce();
  });

  it("long text is cut, not refused", () => {
    const { settings } = read({ title: "😀".repeat(200), greeting: "a".repeat(999) });
    expect([...settings.title!]).toHaveLength(80);
    expect(settings.title).toBe("😀".repeat(80)); // no half of an emoji at the end
    expect(settings.greeting).toHaveLength(400);
  });

  it("speaks the page's language when it knows it, unless told otherwise", () => {
    expect(read({}, "ur-PK").settings.lang).toBe("ur");
    expect(read({}, "fr").settings.lang).toBe("en");
    expect(read({ lang: "ar" }, "ur").settings.lang).toBe("ar");
  });

  it.each([
    ["", "No key"],
    ["pk_", "not a publishable key"],
    ['pk_0123456789"onload=', "not a publishable key"],
    ["nxa_live_abcdefghijklmnop", "secret API key"],
  ])("refuses the key %s", (key, says) => {
    const fail = () => read({ key });
    expect(fail).toThrow(WidgetSetupError);
    expect(fail).toThrow(says);
  });

  it("never repeats a secret key", () => {
    expect(() => read({ key: "nxa_live_abcdefghijklmnop" })).not.toThrow(/abcdefgh/);
  });

  it.each([
    ["http://api.example.com", false],
    ["javascript:alert(1)", false],
    ["api.nexavoxa.com", false],
    ["http://localhost:8003", true],
    ["http://localhost:8003/v1", true],
  ])("base URL %s", (baseUrl, ok) => {
    if (ok) expect(read({ baseUrl }).settings.baseUrl).toBe("http://localhost:8003");
    else expect(() => read({ baseUrl })).toThrow(WidgetSetupError);
  });
});

describe("colours", () => {
  it("text can be read on any accent, and the accent stands out on both panels", () => {
    for (let r = 0; r <= 255; r += 51) {
      for (let g = 0; g <= 255; g += 51) {
        for (let b = 0; b <= 255; b += 51) {
          const accent = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
          expect(contrast(textOn(accent), accent)).toBeGreaterThanOrEqual(4.5);
          for (const surface of ["#ffffff", "#1b1e26"]) {
            expect(contrast(readableOn(accent, surface, 3), surface)).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });

  it.each([
    ["rgb(255, 255, 255)", false],
    ["rgb(17, 24, 39)", true],
    ["rgba(0, 0, 0, 0)", null],
    ["rgba(0, 0, 0, 0.9)", true],
    ["oklch(0.21 0.03 264)", true],
    ["oklch(98% 0 0)", false],
    ["lab(5% 0 0)", true],
    ["color(srgb 0.05 0.05 0.05)", true],
    ["color(srgb 1 1 1)", false],
    ["nonsense", null],
  ])("the page colour %s is dark: %s", (css, dark) => {
    expect(isDarkColor(css)).toBe(dark);
  });
});

describe("labels", () => {
  it("every language has every text, and keeps the {when}", () => {
    for (const [lang, labels] of Object.entries(LABELS)) {
      expect(Object.keys(labels).sort(), lang).toEqual(Object.keys(LABELS.en).sort());
      for (const [name, text] of Object.entries(labels)) {
        expect(text.trim(), `${lang}.${name}`).not.toBe("");
        expect(text.includes("{when}"), `${lang}.${name}`).toBe(
          LABELS.en[name as keyof typeof LABELS.en].includes("{when}"),
        );
      }
    }
  });

  it("reads a language tag", () => {
    expect(languageFor("AR_eg")).toBe("ar");
    expect(languageFor("")).toBeNull();
    expect(languageFor("toString")).toBeNull();
  });

  it("says when to try again, rounded up", () => {
    expect(whenText("en", null)).toBe("in 1 minute");
    expect(whenText("en", 61)).toBe("in 2 minutes");
    expect(whenText("en", 10_000)).toBe("in 3 hours");
    expect(whenText("es", 300)).toBe("dentro de 5 minutos");
  });
});
