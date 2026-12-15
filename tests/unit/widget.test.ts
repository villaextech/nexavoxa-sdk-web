import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APIConnectionError,
  APIError,
  MicrophoneError,
  OriginNotAllowedError,
  VERSION,
} from "../../src/index";
import type { EndReason } from "../../src/index";
import { LABELS } from "../../src/widget/labels";
import { endProblem, startProblem } from "../../src/widget/problems";
import { callFileLoader, callFileUrl, createRegistry } from "../../src/widget/registry";
import type { WidgetApi } from "../../src/widget/registry";
import type { CallFile } from "../../src/widget/widget";
import { errorBody } from "./helpers";

const en = LABELS.en;
const KEY = "pk_test_key_0123456789";
const OTHER = "pk_other_key_0123456789";
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("what the visitor reads", () => {
  const api = (status: number, code: string, retryAfter?: number) =>
    APIError.from({
      status,
      body: errorBody(status, code, "The API's own words."),
      headers: new Headers(retryAfter ? { "retry-after": String(retryAfter) } : {}),
    });
  const problem = (error: unknown, hasTurnstile = false) =>
    startProblem(error, en, "en", hasTurnstile);

  // Built by the SDK's own classes: the widget goes by their names, across two bundles.
  it.each([
    [new MicrophoneError("denied", "x"), en.micDenied],
    [new MicrophoneError("not_found", "x"), en.micMissing],
    [new MicrophoneError("in_use", "x"), en.micInUse],
    [new MicrophoneError("insecure_context", "x"), en.micInsecure],
    [new MicrophoneError("unavailable", "x"), en.micFailed],
    [new OriginNotAllowedError("https://shop.test"), en.notAllowed],
    [new APIConnectionError(), en.offline],
    [api(402, "insufficient_balance"), en.unavailable],
    [api(403, "forbidden"), en.switchedOff],
    [api(403, "captcha_failed"), en.captcha],
    [api(404, "not_found"), en.notAllowed],
    [
      api(429, "rate_limited", 90),
      "There have been too many calls. Please try again in 2 minutes.",
    ],
    [api(429, "concurrency_limit", 30), "All lines are busy. Please try again in 1 minute."],
    [api(502, "upstream_error"), en.failed],
    [api(503, "unavailable", 60), "All lines are busy. Please try again in 1 minute."],
    [api(413, "payload_too_large"), en.failed],
    [api(422, "validation_error"), en.failed],
    [new TypeError("boom"), en.failed],
    [null, en.failed],
  ])("%s", (error, message) => {
    expect(problem(error).message).toBe(message);
    expect(problem(error).message).not.toContain("own words");
  });

  it("the owner gets the reason, when there is something to fix", () => {
    expect(problem(api(402, "insufficient_balance")).owner).toContain("The API's own words.");
    expect(problem(new OriginNotAllowedError("https://shop.test")).owner).toContain("shop.test");
    expect(problem(new MicrophoneError("denied", "x")).owner).toBeNull();
    expect(problem(api(403, "captcha_failed")).owner).toContain("data-turnstile-sitekey");
    expect(problem(api(403, "captcha_failed"), true).owner).toContain("own words");
  });

  it.each<[EndReason, string | null]>([
    ["agent_ended", null],
    ["you_ended", null],
    ["network", en.lost],
    ["token_expired", en.expired],
    ["microphone", en.micFailed],
    ["removed", en.dropped],
    ["error", en.dropped],
  ])("a call that ended with %s", (reason, message) => {
    expect(endProblem(reason, en)).toBe(message);
  });
});

describe("the second file", () => {
  const exact = `https://cdn.jsdelivr.net/npm/@nexavoxa/web@${VERSION}/dist/widget-call.js`;
  it.each([
    ["https://cdn.jsdelivr.net/npm/@nexavoxa/web@0/dist/widget.js", exact],
    ["https://cdn.jsdelivr.net/npm/@nexavoxa/web/dist/widget.js?v=1#x", exact],
    [
      "https://unpkg.com/@nexavoxa/web@latest/dist/widget.js",
      `https://unpkg.com/@nexavoxa/web@${VERSION}/dist/widget-call.js`,
    ],
    ["https://shop.test/js/widget.js?v=3", "https://shop.test/js/widget-call.js"],
    [null, exact],
  ])("of %s", (script, url) => {
    expect(callFileUrl(script)).toBe(url);
  });

  it("is loaded once, and again under another address after a failure", async () => {
    const file = {} as CallFile;
    const load = vi
      .fn<(url: string) => Promise<CallFile>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(file);
    const get = callFileLoader("https://shop.test/widget-call.js", load);
    await expect(get()).rejects.toThrow("offline");
    expect(await Promise.all([get(), get()])).toEqual([file, file]);
    // Browsers keep a failed module under its address for the life of the page.
    expect(load.mock.calls).toEqual([
      ["https://shop.test/widget-call.js"],
      ["https://shop.test/widget-call.js?retry=1"],
    ]);
  });
});

describe("on the page", () => {
  let registry: WidgetApi;
  const loadCall = vi.fn<() => Promise<CallFile>>();
  const hosts = () => [...document.querySelectorAll<HTMLElement>("[data-nexavoxa-widget]")];
  const root = (index = 0) => hosts()[index]!.shadowRoot!;
  const bottoms = () =>
    hosts().map((host) =>
      host.shadowRoot!.querySelector<HTMLElement>(".root")!.style.getPropertyValue("--nv-bottom"),
    );
  const tag = (attributes: Record<string, string>) => {
    const script = document.createElement("script");
    for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
    return script;
  };

  beforeEach(() => {
    loadCall.mockReset().mockRejectedValue(new Error("not in this test"));
    for (const method of ["warn", "error", "info"] as const) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
    registry = createRegistry(loadCall);
  });
  afterEach(() => {
    while (hosts().length > 0) registry.destroy();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it("the same tag, or the same key, is one widget", () => {
    const script = tag({ "data-key": KEY });
    registry.boot(script);
    registry.boot(script);
    registry.boot(tag({ "data-key": KEY }));
    expect(hosts()).toHaveLength(1);
    expect(registry.create({ key: KEY })).toBe(registry.get(KEY));
    expect(registry.get(OTHER)).toBeNull();
  });

  it("a tag without a key waits for create()", () => {
    registry.boot(tag({}));
    expect(hosts()).toHaveLength(0);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("a bad tag is reported, and throws nothing into the page", () => {
    registry.boot(tag({ "data-key": "nxa_live_abcdefghijklmnop" }));
    expect(hosts()).toHaveLength(0);
    expect(vi.mocked(console.error).mock.calls[0]![0]).toContain("secret API key");
  });

  it("with no widget on the page, the API does nothing but say so", async () => {
    registry.open();
    await registry.start();
    registry.destroy();
    expect(console.warn).toHaveBeenCalledTimes(3);
  });

  it("widgets in one corner stand on top of each other, and close up again", () => {
    registry.create({ key: KEY });
    registry.create({ key: OTHER });
    registry.create({ key: `${OTHER}b`, position: "left" });
    expect(bottoms()).toEqual(["20px", "88px", "20px"]);
    registry.get(KEY)!.destroy();
    expect(bottoms()).toEqual(["20px", "20px"]);
  });

  it("goes back into a page that empties or replaces its body, but not for ever", async () => {
    registry.create({ key: KEY });
    const [host] = hosts();
    document.body.replaceChildren();
    await tick();
    expect(hosts()).toEqual([host]);
    document.body.replaceWith(document.createElement("body"));
    await tick();
    expect(hosts()).toEqual([host]);
    for (let i = 0; i < 30; i++) {
      document.body.replaceChildren();
      await tick();
    }
    expect(hosts()).toHaveLength(0);
    expect(registry.get(KEY)).toBeNull();
  });

  it("destroy() is for good", async () => {
    const widget = registry.create({ key: KEY });
    widget.destroy();
    widget.destroy();
    widget.open();
    await widget.start();
    document.body.replaceChildren();
    await tick();
    expect(hosts()).toHaveLength(0);
    expect(registry.create({ key: KEY })).not.toBe(widget);
  });

  it("opening it loads nothing, and neither does start() without a click", async () => {
    const widget = registry.create({ key: KEY, title: "<b>Maya</b>" });
    await widget.start(); // jsdom has no user activation
    const panel = root().querySelector<HTMLElement>("[role=dialog]")!;
    expect(panel.hidden).toBe(false);
    expect(root().getElementById("title")!.textContent).toBe("<b>Maya</b>");
    expect(panel.querySelector("b")).toBeNull();
    expect(loadCall).not.toHaveBeenCalled();
  });

  it("Escape closes the panel, gives the focus back, and stays in the widget", () => {
    const widget = registry.create({ key: KEY });
    const onKey = vi.fn();
    document.addEventListener("keydown", onKey);
    root().querySelector<HTMLElement>(".launcher")!.click();
    const start = root().activeElement!;
    expect(start.textContent).toBe(en.start);
    const escape = { key: "Escape", bubbles: true, composed: true };
    start.dispatchEvent(new KeyboardEvent("keydown", { ...escape, isComposing: true }));
    expect(root().querySelector<HTMLElement>(".panel")!.hidden).toBe(false);
    onKey.mockClear();
    start.dispatchEvent(new KeyboardEvent("keydown", escape));
    document.removeEventListener("keydown", onKey);
    expect(root().querySelector<HTMLElement>(".panel")!.hidden).toBe(true);
    expect(root().activeElement).toBe(root().querySelector(".launcher"));
    expect(onKey).not.toHaveBeenCalled();
    widget.destroy();
  });

  it("the icon alone still has a name", () => {
    registry.create({ key: KEY, buttonLabel: "", title: "Maya" });
    const launcher = root().querySelector(".launcher")!;
    expect(launcher.textContent).toBe("");
    expect(launcher.getAttribute("aria-label")).toBe("Maya");
  });

  it("a click on Start that fails says why, in the panel and in the console", async () => {
    registry.create({ key: KEY });
    root().querySelector<HTMLElement>(".launcher")!.click();
    root().querySelector<HTMLElement>(".btn.main:not([hidden])")!.click();
    await tick();
    expect(root().querySelector("[role=alert]")!.textContent).toBe(en.loadFailed);
    expect(vi.mocked(console.warn).mock.calls[0]![0]).toContain("widget-call.js did not load");
  });
});
