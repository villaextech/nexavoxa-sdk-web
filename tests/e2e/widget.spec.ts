import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { FAKE_CALL_FILE } from "./build-fake-call";
import {
  API,
  CALL_URL,
  KEY,
  OTHER_KEY,
  SITE,
  TURNSTILE_URL,
  WIDGET_URL,
  answer,
  openSite,
  refusal,
  serveScript,
  startedCall,
} from "./site";

const launcher = (page: Page) => page.getByRole("button", { name: "Talk to us" });
const panel = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });
const allowMicrophone = (page: Page) =>
  page.context().grantPermissions(["microphone"], { origin: SITE });

async function startCall(page: Page): Promise<void> {
  await allowMicrophone(page);
  await launcher(page).click();
  await button(page, "Start call").click();
  await expect(button(page, "End call")).toBeVisible();
}

/** Uncaught errors, as the page would see them. */
function pageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  return errors;
}

function consoleLines(page: Page, type: string): string[] {
  const lines: string[] = [];
  page.on("console", (message) => message.type() === type && lines.push(message.text()));
  return lines;
}

test("a whole call: start, transcript, mute, end", async ({ page }) => {
  const errors = pageErrors(page);
  const { sent } = await openSite(page, { tag: 'data-title="Maya from Shop"' });
  await launcher(page).click();
  await expect(page.getByRole("dialog", { name: "Maya from Shop" })).toBeVisible();
  const urls = () => sent.map((r) => r.url()).filter((url) => !url.startsWith("data:"));
  // Nothing heavy, and no microphone, until the visitor asks for a call.
  expect(urls()).toEqual([`${SITE}/contact?email=sara@example.com`, WIDGET_URL]);

  await allowMicrophone(page);
  await button(page, "Start call").click();
  await expect(panel(page)).toContainText("Connected");
  expect(urls().slice(2)).toEqual([CALL_URL, API]);
  const request = sent.at(-1)!;
  expect(request.method()).toBe("POST");
  expect(request.headers()["content-type"]).toBe("text/plain;charset=UTF-8");
  expect(request.postDataJSON()).toEqual({
    public_key: KEY,
    metadata: { source: "widget", page: `${SITE}/contact` }, // not the query: it can be personal
  });

  await page.evaluate(() => window.fakeRoom.agentState("speaking"));
  await expect(panel(page)).toContainText("Speaking");
  await page.evaluate(() => window.fakeRoom.say("agent", "a1", "Hello, how can I", false));
  await page.evaluate(() => window.fakeRoom.say("agent", "a1", "Hello, how can I help?"));
  await page.evaluate(() => window.fakeRoom.say("user", "u1", "Where is my order?"));
  const lines = panel(page).getByRole("listitem");
  await expect(lines).toHaveText(["Assistant: Hello, how can I help?", "You: Where is my order?"]);

  const micOn = () => page.evaluate(() => window.fakeRoom.published[0]!.mediaStreamTrack.enabled);
  await button(page, "Mute").click();
  await expect(panel(page)).toContainText("Your microphone is off");
  expect(await micOn()).toBe(false);
  await button(page, "Unmute").click();
  await expect(button(page, "Mute")).toBeVisible();
  expect(await micOn()).toBe(true);

  await button(page, "End call").click();
  await expect(panel(page)).toContainText("Call ended");
  await expect(button(page, "Call again")).toBeFocused();
  await expect(lines).toHaveCount(2); // still there to read
  expect(await page.evaluate(() => window.fakeRoom.published[0]!.mediaStreamTrack.readyState)).toBe(
    "ended",
  ); // the browser's recording light goes out
  expect(errors).toEqual([]);
});

test("a transcript is only ever text", async ({ page }) => {
  await openSite(page);
  await startCall(page);
  const nasty = `<img src=x onerror="window.hacked=1"><b>bold</b>`;
  await page.evaluate((text) => window.fakeRoom.say("agent", "a", text), nasty);
  await expect(panel(page).getByRole("listitem")).toContainText(nasty);
  await expect(panel(page).locator("img, b")).toHaveCount(0);
  expect(await page.evaluate(() => "hacked" in window)).toBe(false);
});

test("the microphone refused: a plain sentence, and no call is made", async ({ page }) => {
  const { sent } = await openSite(page);
  await launcher(page).click();
  await button(page, "Start call").click(); // no permission given
  await expect(panel(page).getByRole("alert")).toContainText("Your microphone is blocked");
  await expect(button(page, "Try again")).toBeFocused();
  expect(sent.some((r) => r.url() === API)).toBe(false);
});

const REFUSALS: Array<{ name: string; api: ReturnType<typeof answer>; says: string }> = [
  {
    name: "this website is not allowed (the browser hides the answer)",
    api: answer(403, refusal(403, "forbidden", "This website isn't allowed."), { cors: false }),
    says: "Calls aren't available on this website right now.",
  },
  {
    name: "the key is switched off",
    api: answer(403, refusal(403, "forbidden", "This key is switched off.")),
    says: "Calls are switched off right now.",
  },
  {
    name: "the key is unknown",
    api: answer(404, refusal(404, "not_found", "No web call key.")),
    says: "Calls aren't available on this website right now.",
  },
  {
    name: "the owner's balance is empty",
    api: answer(402, refusal(402, "insufficient_balance", "Top up your balance.")),
    says: "Calls aren't available right now. Please try again later.",
  },
  {
    name: "every line is in use",
    api: answer(429, refusal(429, "concurrency_limit", "In use."), { retryAfter: 30 }),
    says: "All lines are busy. Please try again in 1 minute.",
  },
  {
    name: "today's calls are used up",
    api: answer(429, refusal(429, "rate_limited", "No more today."), { retryAfter: 10_000 }),
    says: "There have been too many calls. Please try again in 3 hours.",
  },
  {
    name: "the API is busy",
    api: answer(503, refusal(503, "unavailable", "Busy."), { retryAfter: 60 }),
    says: "All lines are busy. Please try again in 1 minute.",
  },
  {
    name: "the call could not be started",
    api: answer(502, refusal(502, "upstream_error", "Try again.")),
    says: "The call couldn't start. Please try again.",
  },
];
for (const { name, api, says } of REFUSALS) {
  test(`refused: ${name}`, async ({ page }) => {
    const warnings = consoleLines(page, "warning");
    await openSite(page, { api });
    await allowMicrophone(page);
    await launcher(page).click();
    await button(page, "Start call").click();
    await expect(panel(page).getByRole("alert")).toHaveText(says);
    // The reason, for the website's owner.
    expect(warnings.join("\n")).toContain("[NexaVoxa widget] The call could not start.");
  });
}

test("the second file does not load, then does", async ({ page }) => {
  await openSite(page, { callFile: "missing" });
  await allowMicrophone(page);
  await launcher(page).click();
  await button(page, "Start call").click();
  await expect(panel(page).getByRole("alert")).toContainText("The call couldn't load.");
  await serveScript(page, `${CALL_URL}*`, FAKE_CALL_FILE);
  await button(page, "Try again").click();
  await expect(button(page, "End call")).toBeVisible();
});

test("calls that end by themselves", async ({ page }) => {
  await openSite(page);
  await startCall(page);
  await page.evaluate(() => window.fakeRoom.drop(5)); // the agent hung up
  await expect(panel(page)).toContainText("Call ended");
  await expect(panel(page).getByRole("alert")).toBeHidden();
  await button(page, "Call again").click();
  await expect(button(page, "End call")).toBeVisible();
  await page.evaluate(() => window.fakeRoom.drop(14)); // the connection went
  await expect(panel(page).getByRole("alert")).toContainText("The connection was lost.");
});

test("hiding the panel keeps the call, and the button says so", async ({ page }) => {
  await openSite(page);
  await startCall(page);
  await button(page, "Hide. The call goes on.").click();
  await expect(panel(page)).toBeHidden();
  const live = page.getByRole("button", { name: "Call in progress. Open it." });
  await expect(live).toBeFocused();
  await live.click();
  await expect(button(page, "End call")).toBeVisible();
});

test("the browser blocks the sound: a button turns it on", async ({ page }) => {
  await openSite(page);
  await startCall(page);
  await page.evaluate(() => window.fakeRoom.blockAudio());
  await button(page, "Turn on the sound").click();
  await expect(button(page, "Turn on the sound")).toBeHidden();
});

test("the keyboard alone is enough", async ({ page }) => {
  await openSite(page);
  await allowMicrophone(page);
  await expect(launcher(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(launcher(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "Start call")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await expect(launcher(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(button(page, "End call")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "Call again")).toBeFocused();
});

test("a call that ends leaves the visitor in the form they are filling in", async ({ page }) => {
  await openSite(page, { body: "<input aria-label='Name'>" });
  await startCall(page);
  await page.getByLabel("Name").focus();
  await page.evaluate(() => window.fakeRoom.drop(5));
  await expect(panel(page)).toContainText("Call ended");
  await expect(page.getByLabel("Name")).toBeFocused();
});

test("the page's CSS does not reach the widget, nor the widget's the page", async ({ page }) => {
  const head = `<style>
    * { color: red !important; font-size: 40px !important; }
    div, button, p { display: none !important; }
    .panel, .launcher { visibility: hidden !important; }
  </style>`;
  await openSite(page, { head, body: '<section class="btn">Mine</section>' });
  await launcher(page).click();
  await expect(button(page, "Start call")).toBeVisible();
  await expect(button(page, "Start call")).toHaveCSS("font-size", "15px");
  await expect(button(page, "Start call")).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(page.locator("section.btn")).toHaveCSS("border-radius", "0px");
});

test("the same tag twice is one button", async ({ page }) => {
  const tag = `<script src="${WIDGET_URL}" data-key="${KEY}" async></script>`;
  await openSite(page, { tag: tag + tag });
  await expect(launcher(page)).toBeVisible();
  // A single-page app mounts the tag again.
  await page.evaluate(
    ([src, key]) =>
      new Promise((resolve) => {
        const script = document.createElement("script");
        script.src = src!;
        script.dataset.key = key;
        script.onload = resolve;
        document.head.append(script);
      }),
    [WIDGET_URL, KEY],
  );
  await expect(page.locator("[data-nexavoxa-widget]")).toHaveCount(1);
});

test("two keys are two buttons that don't overlap, and one call at a time", async ({ page }) => {
  const tag = (key: string, label: string) =>
    `<script src="${WIDGET_URL}" data-key="${key}" data-button-label="${label}"></script>`;
  await openSite(page, { tag: tag(KEY, "Sales") + tag(OTHER_KEY, "Support") });
  const sales = page.getByRole("button", { name: "Sales" });
  const support = page.getByRole("button", { name: "Support" });
  const [low, high] = [(await sales.boundingBox())!, (await support.boundingBox())!];
  expect(high.y + high.height).toBeLessThanOrEqual(low.y);

  await allowMicrophone(page);
  await sales.click();
  await button(page, "Start call").click();
  await expect(button(page, "End call")).toBeVisible();
  // The open panel covers the other button: the page opens it.
  await page.evaluate((key) => window.NexaVoxaWidget.get(key)!.open(), OTHER_KEY);
  await expect(panel(page)).toHaveCount(1); // the first one hid: they would cover each other
  await button(page, "Start call").click();
  await expect(panel(page).getByRole("alert")).toContainText("already in another call");
});

test("a page that replaces its body keeps the widget, its call and its sound", async ({ page }) => {
  await openSite(page);
  await startCall(page);
  await page.evaluate(() => window.fakeRoom.agentVoice());
  const playing = () =>
    page.evaluate(() => {
      const host = document.querySelector("[data-nexavoxa-widget]");
      const audio = host?.shadowRoot?.querySelector("audio");
      return !!audio && !audio.paused;
    });
  await expect.poll(playing).toBe(true);
  // What Turbo does on every visit.
  await page.evaluate(() => {
    const next = document.createElement("body");
    next.innerHTML = "<h1>Another page</h1>";
    document.body.replaceWith(next);
  });
  await expect(page.getByRole("heading", { name: "Another page" })).toBeVisible();
  await expect(button(page, "End call")).toBeVisible();
  await expect.poll(playing).toBe(true);
  // And what a framework does when it starts over.
  await page.evaluate(() => document.body.replaceChildren());
  await button(page, "End call").click();
  await expect(panel(page)).toContainText("Call ended");
});

test("bad options never break the page", async ({ page }) => {
  const errors = pageErrors(page);
  const warnings = consoleLines(page, "warning");
  await openSite(page, {
    tag: `<script src="${WIDGET_URL}" data-key="${KEY}" data-color="red;}" data-position="middle"
      data-bottom="-5" data-theme="neon" data-lang="xx" data-turnstile-sitekey="no"></script>
      <script>window.after = true;</script>`,
  });
  await expect(launcher(page)).toBeVisible();
  expect(await page.evaluate(() => "after" in window)).toBe(true);
  expect(warnings.filter((text) => text.includes("is not valid"))).toHaveLength(6);
  expect(errors).toEqual([]);
});

for (const [what, attributes, says] of [
  ["no key", 'data-key=""', "No key"],
  ["a secret key", 'data-key="nxa_live_secret"', "secret API key"],
  ["a bad API address", `data-key="${KEY}" data-base-url="javascript:alert(1)"`, "base-url"],
] as const) {
  test(`${what}: no button, and the console says why`, async ({ page }) => {
    const errors = pageErrors(page);
    const said = consoleLines(page, "error");
    await openSite(page, { tag: `<script src="${WIDGET_URL}" ${attributes}></script>` });
    await expect(page.getByRole("heading", { name: "Shop" })).toBeVisible();
    await expect(page.locator("[data-nexavoxa-widget]")).toHaveCount(0);
    expect(said.join("\n")).toContain(says);
    expect(said.join("\n")).not.toContain("nxa_live_secret");
    expect(errors).toEqual([]);
  });
}

test("the page's own code: open, start, close, end, destroy", async ({ page }) => {
  await openSite(page, { body: '<a href="#" id="call">Call us</a>' });
  await expect(launcher(page)).toBeVisible();
  await allowMicrophone(page);
  // Not from a click: the panel opens, and nothing asks for the microphone.
  await page.evaluate(() => {
    // Playwright's evaluate counts as a click in Chromium; a page's own timer does not.
    Object.defineProperty(navigator, "userActivation", {
      configurable: true,
      value: { isActive: false },
    });
    return window.NexaVoxaWidget.start();
  });
  await expect(button(page, "Start call")).toBeVisible();
  await page.evaluate(() => {
    delete (navigator as unknown as { userActivation?: unknown }).userActivation;
    window.NexaVoxaWidget.close();
  });
  await expect(panel(page)).toBeHidden();

  await page.evaluate(() => {
    document.getElementById("call")!.onclick = (event) => {
      event.preventDefault();
      void window.NexaVoxaWidget.start();
    };
  });
  await page.getByRole("link", { name: "Call us" }).click();
  await expect(button(page, "End call")).toBeVisible();
  await page.evaluate(() => window.NexaVoxaWidget.end());
  await expect(panel(page)).toContainText("Call ended");

  await page.evaluate(() => window.NexaVoxaWidget.destroy());
  await expect(page.locator("[data-nexavoxa-widget]")).toHaveCount(0);
  await page.evaluate((key) => {
    window.NexaVoxaWidget.create({ key, buttonLabel: "Again" });
  }, KEY);
  await expect(page.getByRole("button", { name: "Again" })).toBeVisible();
});

test("cancelling while the browser asks for the microphone makes no call", async ({ page }) => {
  const { sent } = await openSite(page);
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (constraints) =>
      new Promise((resolve) => {
        (window as unknown as { allow: () => void }).allow = () => resolve(real(constraints));
      });
  });
  await allowMicrophone(page);
  await launcher(page).click();
  await button(page, "Start call").click();
  await page.waitForFunction(() => "allow" in window);
  await expect(panel(page)).toContainText("Connecting…");
  await button(page, "Cancel").click();
  await expect(button(page, "Start call")).toBeFocused();
  await page.evaluate(() => (window as unknown as { allow: () => void }).allow());
  await page.waitForTimeout(200);
  expect(sent.some((r) => r.url() === API)).toBe(false);
  await expect(button(page, "Start call")).toBeVisible();
});

test("Turnstile: the visitor's token goes with the call, and each call gets a new one", async ({
  page,
}) => {
  const tokens: string[] = [];
  const { sent } = await openSite(page, {
    tag: 'data-turnstile-sitekey="0x4AAAAAAA_site_key"',
    turnstile: `window.rendered = [];
      window.turnstile = {
        render(element, options) {
          window.rendered.push(options.sitekey);
          element.textContent = "checking";
          setTimeout(() => options.callback("token-" + window.rendered.length), 10);
          return "w" + window.rendered.length;
        },
        remove() {},
      };`,
    api: async (route) => {
      tokens.push(route.request().postDataJSON().turnstile_token);
      await answer(201, startedCall())(route);
    },
  });
  await launcher(page).click();
  expect(sent.some((r) => r.url().startsWith(TURNSTILE_URL))).toBe(false);
  await page.keyboard.press("Escape");
  await startCall(page);
  await button(page, "End call").click();
  await button(page, "Call again").click();
  await expect(button(page, "End call")).toBeVisible();
  expect(tokens).toEqual(["token-1", "token-2"]);
  expect(await page.evaluate(() => (window as unknown as { rendered: string[] }).rendered)).toEqual(
    ["0x4AAAAAAA_site_key", "0x4AAAAAAA_site_key"],
  );
});

test("Turnstile fails, or its site key is missing from the tag", async ({ page }) => {
  const warnings = consoleLines(page, "warning");
  const { sent } = await openSite(page, {
    tag:
      `<script src="${WIDGET_URL}" data-key="${KEY}" data-turnstile-sitekey="0x4AAAAAAA_site_key"></script>` +
      `<script src="${WIDGET_URL}" data-key="${OTHER_KEY}" data-button-label="Bare"></script>`,
    turnstile: `window.turnstile = {
      render(element, options) { setTimeout(() => options["error-callback"]("110200"), 10); return "w"; },
      remove() {},
    };`,
    api: answer(403, refusal(403, "captcha_failed", "Check failed.")),
  });
  await allowMicrophone(page);
  await launcher(page).click();
  await button(page, "Start call").click();
  await expect(panel(page).getByRole("alert")).toContainText("you're a person");
  expect(sent.some((r) => r.url() === API)).toBe(false);
  expect(warnings.join("\n")).toContain("110200");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Bare" }).click();
  await button(page, "Start call").click();
  await expect(panel(page).getByRole("alert")).toContainText("you're a person");
  expect(warnings.join("\n")).toContain("data-turnstile-sitekey");
});

test("a strict Content-Security-Policy, with the real livekit-client", async ({ page }) => {
  // What the README tells a strict site to allow. Keep the two the same.
  const csp = [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net",
    // Really *.livekit.cloud; a name that can't exist here, so no test reaches a real server.
    "connect-src https://api.nexavoxa.com https://*.livekit.test wss://*.livekit.test",
    "img-src data:", // the test page's own icon
  ].join("; ");
  const blocked: string[] = [];
  page.on("console", (m) => /Content Security Policy/i.test(m.text()) && blocked.push(m.text()));
  const errors = pageErrors(page);
  const failures = consoleLines(page, "error");
  const { sent } = await openSite(page, {
    csp,
    callFile: "real",
    api: answer(201, { ...startedCall(), url: "wss://demo.livekit.test" }),
  });
  await allowMicrophone(page);
  await launcher(page).click();
  await expect(button(page, "Start call")).toHaveCSS("border-radius", "12px"); // styled
  await button(page, "Start call").click();
  // Nobody answers at the other end, and the visitor is told.
  await expect(panel(page).getByRole("alert")).toContainText("The connection was lost.", {
    timeout: 30_000,
  });
  expect(sent.some((r) => r.url() === API)).toBe(true);
  // It got as far as looking for the server, so the policy let the call out.
  expect(failures.join("\n")).toMatch(/wss:\/\/demo\.livekit\.test.*ERR_NAME_NOT_RESOLVED/);
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
});

for (const size of [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 640, height: 320 },
]) {
  test(`the panel fits a ${size.width}x${size.height} screen`, async ({ page }) => {
    await page.setViewportSize(size);
    await openSite(page);
    await startCall(page);
    await page.evaluate(() => {
      for (let i = 0; i < 30; i++) {
        window.fakeRoom.say(i % 2 ? "user" : "agent", `l${i}`, `Line ${i}. `.repeat(8));
      }
    });
    await expect(panel(page).getByRole("listitem")).toHaveCount(30);
    const box = (await panel(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height);
    await button(page, "End call").click();
    await expect(panel(page)).toContainText("Call ended");
    // No sideways scroll on the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });
}

test("Urdu reads from the right, and motion can be turned off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openSite(page, { tag: 'data-lang="ur"' });
  await page.getByRole("button", { name: "ہم سے بات کریں" }).click();
  const start = panel(page).getByRole("button", { name: "کال شروع کریں" });
  await expect(start).toBeVisible();
  await expect(start).toHaveCSS("direction", "rtl");
  await expect(panel(page)).toHaveCSS("animation-name", "none");
});
