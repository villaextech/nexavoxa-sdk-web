import { join } from "node:path";
import type { Page, Request, Route } from "@playwright/test";
import { VERSION } from "../../src/version";
import type { WidgetApi } from "../../src/widget/registry";
import { FAKE_CALL_FILE } from "./build-fake-call";
import type { Room } from "./fake-livekit";

declare global {
  interface Window {
    fakeRoom: Room;
    NexaVoxaWidget: WidgetApi;
  }
}

export const KEY = "pk_test_key_0123456789";
export const OTHER_KEY = "pk_other_key_0123456789";
export const SITE = "https://www.shop.test";
export const API = "https://api.nexavoxa.com/v1/calls/web/browser";
const CDN = "https://cdn.jsdelivr.net/npm/@nexavoxa/web";
export const WIDGET_URL = `${CDN}@0/dist/widget.js`;
/** Whatever range the page asked for, the second file comes at the first one's exact version. */
export const CALL_URL = `${CDN}@${VERSION}/dist/widget-call.js`;
export const TURNSTILE_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js";

export interface SiteOptions {
  head?: string;
  body?: string;
  /** Extra attributes on the script tag, or the whole tags when it starts with `<`. */
  tag?: string;
  csp?: string;
  /** Answers the API's route. Default: a 201. */
  api?: (route: Route) => Promise<void>;
  /** `real`: the shipped file, with the real livekit-client. */
  callFile?: "fake" | "real" | "missing";
  /** Stands in for Cloudflare's script. */
  turnstile?: string;
}

/** A customer's website with the widget on it. Everything else on the network is refused. */
export async function openSite(
  page: Page,
  options: SiteOptions = {},
): Promise<{ sent: Request[] }> {
  const sent: Request[] = [];
  page.on("request", (request) => sent.push(request));
  const attributes = options.tag ?? "";
  const tag = attributes.startsWith("<")
    ? attributes
    : `<script src="${WIDGET_URL}" data-key="${KEY}" ${attributes} async></script>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Shop</title>
    <link rel="icon" href="data:,">${options.head ?? ""}</head>
    <body>${options.body ?? "<h1>Shop</h1><p>Welcome.</p>"}${tag}</body></html>`;

  await page.route("**/*", (route) => route.abort());
  await page.route(`${SITE}/**`, (route) =>
    route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: html,
      headers: options.csp ? { "content-security-policy": options.csp } : {},
    }),
  );
  await serveScript(page, WIDGET_URL, join(process.cwd(), "dist", "widget.js"));
  if (options.callFile !== "missing") {
    const real = join(process.cwd(), "dist", "widget-call.js");
    await serveScript(page, `${CALL_URL}*`, options.callFile === "real" ? real : FAKE_CALL_FILE);
  }
  if (options.turnstile) {
    const body = options.turnstile;
    await page.route(`${TURNSTILE_URL}*`, (route) =>
      route.fulfill({ contentType: "application/javascript", body }),
    );
  }
  await page.route(API, options.api ?? answer(201, startedCall()));
  await page.goto(`${SITE}/contact?email=sara@example.com`);
  return { sent };
}

export async function serveScript(page: Page, url: string, path: string): Promise<void> {
  await page.route(url, (route) =>
    route.fulfill({
      path,
      contentType: "application/javascript; charset=utf-8",
      headers: { "access-control-allow-origin": "*" },
    }),
  );
}

export function startedCall(): Record<string, unknown> {
  return {
    id: "call_test",
    object: "call",
    direction: "web",
    status: "queued",
    agent_id: 7,
    url: "wss://livekit.example.test",
    token: "join-token",
    expires_at: new Date(Date.now() + 300_000).toISOString(),
    room_name: "room-web-test",
    sandbox: false,
  };
}

/** The API's answer. `cors: false` leaves the browser to hide it, as for a website not listed. */
export function answer(
  status: number,
  body: unknown,
  { retryAfter, cors = true }: { retryAfter?: number; cors?: boolean } = {},
): (route: Route) => Promise<void> {
  const headers: Record<string, string> = {
    // Playwright adds a header that allows the page when there is none, so "none" is another site.
    "access-control-allow-origin": cors ? SITE : "https://somebody-else.test",
    "access-control-expose-headers": "Retry-After",
  };
  if (retryAfter) headers["retry-after"] = String(retryAfter);
  return (route) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers });
}

export function refusal(status: number, code: string, message: string) {
  return { error: { code, message, status, request_id: "req_test" }, detail: message };
}
