import {
  APIConnectionError,
  APIError,
  APIResponseValidationError,
  OriginNotAllowedError,
} from "./errors";

/** The production API. */
export const DEFAULT_BASE_URL = "https://api.nexavoxa.com";

/** The API refuses a body over 4 KB (and, in a browser, the page cannot see why). */
export const MAX_BODY_BYTES = 4 * 1024;

const BROWSER_CALL_PATH = "/v1/calls/web/browser";

/** What {@link createCall} sends. */
export interface CreateCallOptions {
  /** The agent's publishable key, `pk_...`, made with `POST /v1/agents/{agent_id}/web-keys`. */
  publicKey: string;
  /**
   * A token from your own Cloudflare Turnstile widget. Needed only when the key's
   * `captcha_enabled` is on; each token works once.
   */
  turnstileToken?: string | undefined;
  /** Stored on the call and echoed in webhooks; never sent to the agent. The body takes 4 KB. */
  metadata?: Record<string, unknown> | undefined;
  /** The API's address. Default `https://api.nexavoxa.com`. */
  baseURL?: string | undefined;
  /** A `fetch` to use instead of the browser's own (for tests, or to add logging). */
  fetch?: typeof fetch | undefined;
}

/** The call the API started: `201` from `POST /v1/calls/web/browser`. */
export interface WebCall {
  /** The call's id, `call_...`. Look it up later with `GET /v1/calls/{id}` from your server. */
  id: string;
  object: "call";
  direction: "web";
  /** `queued`: the agent is on its way to the room. */
  status: string;
  /** The agent that takes the call. */
  agent_id: number;
  /** The LiveKit server to join. */
  url: string;
  /** The join token: good for five minutes, to join this one room and publish a microphone. */
  token: string;
  /** When the token stops working for joining (ISO 8601). */
  expires_at: string;
  room_name: string;
  /** Always false for a browser call: a publishable key has no sandbox mode. */
  sandbox: boolean;
  [key: string]: unknown;
}

/**
 * Asks the API to start a call, and returns the room to join. Nothing more: {@link startCall}
 * does this and then joins the room, with the microphone and the agent's audio.
 *
 * The body goes as `text/plain` JSON with no custom headers and no credentials, which a browser
 * sends without a CORS preflight. The call is real and billed to the agent's owner as soon as
 * this returns, whether or not anybody joins.
 */
export async function createCall(options: CreateCallOptions): Promise<WebCall> {
  const request = prepareRequest(options);
  return sendRequest(request, options.fetch);
}

/** @internal A checked request, ready to send. */
export interface PreparedRequest {
  url: string;
  body: string;
}

/** @internal Checks the options and builds the request. Throws `TypeError` or `RangeError`. */
export function prepareRequest(options: CreateCallOptions): PreparedRequest {
  const body = requestBody(options);
  return { url: `${baseURLOf(options.baseURL)}${BROWSER_CALL_PATH}`, body };
}

/** @internal Sends a prepared request and reads the answer. */
export async function sendRequest(
  request: PreparedRequest,
  fetchOption: typeof fetch | undefined,
): Promise<WebCall> {
  const fetchImpl = fetchOption ?? ((input, init) => globalThis.fetch(input, init));

  let response: Response;
  try {
    response = await fetchImpl(request.url, {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8" },
      body: request.body,
      credentials: "omit",
      mode: "cors",
    });
  } catch (cause) {
    throw requestFailure(cause);
  }

  let text: string;
  try {
    text = await response.text();
  } catch (cause) {
    throw new APIConnectionError(
      `The connection dropped while reading the answer: ${describe(cause)}`,
      { cause },
    );
  }
  const parsed = parseJSON(text);

  if (!response.ok) {
    throw APIError.from({
      status: response.status,
      body: parsed === undefined ? text : parsed,
      headers: response.headers,
    });
  }
  if (!isWebCall(parsed)) {
    throw new APIResponseValidationError({
      status: response.status,
      body: parsed === undefined ? text : parsed,
      headers: response.headers,
      message:
        parsed === undefined
          ? "The answer is not JSON."
          : "The answer has no call id, url or token to join with.",
    });
  }
  return parsed;
}

function requestBody(options: CreateCallOptions): string {
  if (!options || typeof options !== "object") {
    throw new TypeError('Pass the options: { publicKey: "pk_..." }.');
  }
  const { publicKey, turnstileToken, metadata } = options;
  if (typeof publicKey !== "string" || publicKey.trim() === "") {
    throw new TypeError("publicKey is required: the agent's publishable key, pk_...");
  }
  if (publicKey.startsWith("nxa_")) {
    // A secret key in a web page can be read by anyone: refuse before it is sent anywhere.
    throw new TypeError(
      "publicKey is a secret API key (nxa_...). Never put one in a web page: use the agent's " +
        "publishable key (pk_...), made with POST /v1/agents/{agent_id}/web-keys.",
    );
  }
  if (turnstileToken !== undefined && typeof turnstileToken !== "string") {
    throw new TypeError("turnstileToken must be a string (the token your Turnstile widget gave).");
  }
  if (
    metadata !== undefined &&
    (metadata === null || typeof metadata !== "object" || Array.isArray(metadata))
  ) {
    throw new TypeError("metadata must be an object.");
  }

  const payload: Record<string, unknown> = { public_key: publicKey };
  if (turnstileToken !== undefined) payload.turnstile_token = turnstileToken;
  if (metadata !== undefined) payload.metadata = metadata;
  const text = JSON.stringify(payload);
  const size = new TextEncoder().encode(text).length;
  if (size > MAX_BODY_BYTES) {
    // Checked here so the page's author hears why, in words about metadata, before anything is sent.
    throw new RangeError(
      `The request is ${size} bytes; the API takes at most ${MAX_BODY_BYTES}. Send less metadata.`,
    );
  }
  return text;
}

function baseURLOf(baseURL: string | undefined): string {
  const raw = baseURL ?? DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TypeError(`baseURL is not a URL: ${String(raw)}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new TypeError(`baseURL must be http or https: ${raw}`);
  }
  return raw.replace(/\/+$/, "");
}

/** What a failed `fetch` means. In a browser, a CORS refusal is a bare `TypeError`. */
function requestFailure(cause: unknown): APIConnectionError {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  if (nav && nav.onLine === false) {
    return new APIConnectionError("The browser is offline: the call could not be started.", {
      cause,
    });
  }
  if (cause instanceof TypeError) {
    const origin = typeof location === "undefined" ? null : location.origin || null;
    return new OriginNotAllowedError(origin, { cause });
  }
  return new APIConnectionError(`Connection error: ${describe(cause)}`, { cause });
}

function parseJSON(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isWebCall(value: unknown): value is WebCall {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const call = value as Record<string, unknown>;
  return (
    typeof call.id === "string" &&
    typeof call.url === "string" &&
    call.url !== "" &&
    typeof call.token === "string" &&
    call.token !== ""
  );
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
