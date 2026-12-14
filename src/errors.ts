/**
 * Every error this library throws or emits is a {@link NexaVoxaError}. (A bad argument, such as a
 * missing `publicKey`, throws a standard `TypeError` or `RangeError` before anything is sent.)
 *
 * - The API refused to start the call: an {@link APIError}, or a subclass chosen by the HTTP
 *   status. Branch on `error.code` (stable, such as `captcha_failed`) and quote `error.requestId`
 *   to support.
 * - The browser would not show the page the API's answer: {@link OriginNotAllowedError}.
 * - No answer at all: {@link APIConnectionError}.
 * - The microphone was refused or is missing: {@link MicrophoneError}.
 * - The call could not join its room, or lost it: {@link CallConnectionError}.
 * - Not in a browser (server-side rendering, a test runner): {@link BrowserRequiredError}.
 */

/** One problem with one field, as the API lists them in `error.errors`. */
export interface FieldError {
  /** Dotted path of the field at fault (`metadata`), or null for the whole request. */
  field: string | null;
  /** What is wrong there, for people. */
  message: string;
  [key: string]: unknown;
}

/** The body of every API error: `{"error": {...}, "detail": "..."}`. */
export interface ErrorBody {
  error?: {
    code?: string;
    message?: string;
    status?: number;
    request_id?: string;
    errors?: FieldError[];
    [key: string]: unknown;
  };
  detail?: unknown;
  [key: string]: unknown;
}

export class NexaVoxaError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
  }
}

export interface APIErrorInit {
  status: number;
  body: unknown;
  headers: Headers;
  message?: string;
}

/** The API answered with an error status (4xx or 5xx), and the browser let the page read it. */
export class APIError extends NexaVoxaError {
  /** The HTTP status. */
  readonly status: number;
  /** The API's stable, machine-readable code, e.g. `captcha_failed`. Null without one. */
  readonly code: string | null;
  /** The request's id (from the body or the `X-Request-Id` header). Quote it to support. */
  readonly requestId: string | null;
  /** One entry per field at fault, when the API listed them. */
  readonly errors: FieldError[];
  /** The response body as received (parsed JSON when it was JSON, else the text). */
  readonly body: unknown;
  /** The response headers. */
  readonly headers: Headers;
  /**
   * The response's `Retry-After`, in seconds, or null without one. A 429 and a 503 carry it: wait
   * this long before trying again.
   */
  readonly retryAfter: number | null;

  constructor(init: APIErrorInit) {
    const detail = errorDetail(init.body);
    const requestId = stringOrNull(detail?.request_id) ?? init.headers.get("x-request-id");
    const code = stringOrNull(detail?.code);
    const suffix = requestId ? ` (request ${requestId})` : "";
    let message: string;
    if (typeof init.body === "string" && init.message === undefined) {
      // Not JSON: most likely a proxy's or load balancer's HTML page. A short plain-text excerpt.
      const excerpt = textExcerpt(init.body);
      message = `HTTP ${init.status}${excerpt ? `: ${excerpt}` : ""}${suffix}`;
    } else {
      const text =
        init.message ??
        stringOrNull(detail?.message) ??
        legacyDetail(init.body) ??
        `Request failed with status ${init.status}`;
      message = `${init.status}${code ? ` ${code}` : ""}: ${text}${suffix}`;
    }
    super(message);
    this.status = init.status;
    this.code = code;
    this.requestId = requestId;
    this.errors = Array.isArray(detail?.errors) ? (detail.errors as FieldError[]) : [];
    this.body = init.body;
    this.headers = init.headers;
    const retryAfterMs = parseRetryAfterMs(init.headers);
    this.retryAfter = retryAfterMs === null ? null : retryAfterMs / 1000;
  }

  /** The error's own message from the API, without the status, code and request id. */
  get apiMessage(): string | null {
    return stringOrNull(errorDetail(this.body)?.message) ?? legacyDetail(this.body);
  }

  /** @internal Builds the subclass that matches the status (and, for a 403, the code). */
  static from(init: APIErrorInit): APIError {
    const ErrorClass = errorClassFor(init.status, stringOrNull(errorDetail(init.body)?.code));
    return new ErrorClass(init);
  }
}

/** 400: the request can't be used as sent. */
export class BadRequestError extends APIError {}
/** 401: not expected from a browser call; kept so every status has a class. */
export class AuthenticationError extends APIError {}
/** 402: the agent owner's balance is empty (`insufficient_balance`). Nothing was started. */
export class InsufficientBalanceError extends APIError {}
/** 403: the key is switched off (`forbidden`), or a Turnstile check failed (see the subclass). */
export class PermissionDeniedError extends APIError {}
/**
 * 403 `captcha_failed`: the key's Turnstile is on, and the token is missing, not valid, already
 * used, or was solved on a website the key does not allow. Get a fresh token and try again.
 */
export class CaptchaFailedError extends PermissionDeniedError {}
/** 404: no key with that `public_key`, or the key's agent is no longer available. */
export class NotFoundError extends APIError {}
/** 409: not expected from a browser call; kept so every status has a class. */
export class ConflictError extends APIError {}
/** 422: a field is not allowed here or has the wrong type; see `errors` and `apiMessage`. */
export class UnprocessableEntityError extends APIError {}
/**
 * 429: too many calls (`rate_limited`: per address, per key or the key's daily limit), or the key
 * already has as many calls running as it may (`concurrency_limit`). See `retryAfter`.
 */
export class RateLimitError extends APIError {}
/**
 * 5xx: the call could not be started (502 `upstream_error`), or web calls are busy (503
 * `unavailable`, with `retryAfter`). Try again later.
 */
export class InternalServerError extends APIError {}

/**
 * The API answered with success, but the answer cannot be used (it is not JSON, or has no `url`
 * or `token`): most likely something between the page and the API answered instead of it.
 */
export class APIResponseValidationError extends NexaVoxaError {
  /** The HTTP status. */
  readonly status: number;
  /** The request's id, from the `X-Request-Id` header, when the browser exposes it. */
  readonly requestId: string | null;
  /** The response body as received. */
  readonly body: unknown;
  /** The response headers. */
  readonly headers: Headers;

  constructor(init: { status: number; body: unknown; headers: Headers; message: string }) {
    const requestId = init.headers.get("x-request-id");
    const excerpt = typeof init.body === "string" ? textExcerpt(init.body) : "";
    super(
      `HTTP ${init.status}: ${init.message}${excerpt ? ` Got: ${excerpt}` : ""}` +
        (requestId ? ` (request ${requestId})` : ""),
    );
    this.status = init.status;
    this.requestId = requestId;
    this.body = init.body;
    this.headers = init.headers;
  }
}

/** The request never got an answer: the visitor is offline, or the connection dropped. */
export class APIConnectionError extends NexaVoxaError {
  constructor(message = "Connection error.", options?: { cause?: unknown }) {
    super(message, options);
  }
}

/**
 * The browser blocked the API's answer, so the page cannot see why the call was refused.
 *
 * The API leaves out the CORS headers when the page's origin is not in the key's
 * `allowed_origins`, so this is the usual cause: add the origin (as `https://www.example.com`,
 * with the port when it is not the default one) to the key. The API also answers without CORS
 * headers before it knows the key, so an unknown `public_key`, too many calls from this address
 * and a request over 4 KB look the same to the page, and so does a network failure that is not
 * the visitor being offline. The browser's console names the real cause.
 */
export class OriginNotAllowedError extends APIConnectionError {
  /**
   * The page's origin (`location.origin`), or null when it is not known. `"null"` means the page
   * has no origin: it was opened from a file, or runs in a sandboxed iframe.
   */
  readonly origin: string | null;

  constructor(origin: string | null, options?: { cause?: unknown }) {
    const likely =
      origin === "null"
        ? "This page has no origin (it was opened from a file, or runs in a sandboxed iframe), " +
          "and the API refuses a request without one: serve the page from a website in the key's " +
          "allowed_origins."
        : `Most likely this page's origin${origin ? ` (${origin})` : ""} is not in the key's ` +
          "allowed_origins: add it to the key.";
    super(
      `The browser blocked the API's answer. ${likely} An unknown public_key, too many calls ` +
        "from this address, or a network failure look the same to the page; the browser's " +
        "console shows which it is.",
      options,
    );
    this.origin = origin;
  }
}

/** Why the microphone could not be used. */
export type MicrophoneErrorReason =
  /** The visitor (or the browser's settings, or a permissions policy) refused the microphone. */
  | "denied"
  /** There is no microphone. */
  | "not_found"
  /** The microphone exists but could not be started: another app may be holding it. */
  | "in_use"
  /** The page is not a secure context (https, or http on localhost), so there is no microphone. */
  | "insecure_context"
  /** Anything else, including a failure to send the microphone into the call. */
  | "unavailable";

/**
 * The microphone could not be used. Before the call starts, `startCall` rejects with this and no
 * call is started (nothing is charged). During a call, it comes as an `error` event, then
 * `ended` with the reason `microphone`.
 */
export class MicrophoneError extends NexaVoxaError {
  /** Why: `denied`, `not_found`, `in_use`, `insecure_context` or `unavailable`. */
  readonly reason: MicrophoneErrorReason;

  constructor(reason: MicrophoneErrorReason, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.reason = reason;
  }
}

/**
 * The call could not join its room, or lost the connection to it. It comes as an `error` event,
 * then `ended`. The underlying livekit-client error is in `cause`.
 */
export class CallConnectionError extends NexaVoxaError {}

/**
 * `startCall` needs a browser: there is no `window` or `document` here (server-side rendering, a
 * worker, Node.js). Start the call from a click handler in the page.
 */
export class BrowserRequiredError extends NexaVoxaError {}

// Names on the prototypes, written out: a minifier in someone's bundle renames classes, and
// `error.name` should still say what the error is.
const NAMED: Array<[{ prototype: Error }, string]> = [
  [NexaVoxaError, "NexaVoxaError"],
  [APIError, "APIError"],
  [BadRequestError, "BadRequestError"],
  [AuthenticationError, "AuthenticationError"],
  [InsufficientBalanceError, "InsufficientBalanceError"],
  [PermissionDeniedError, "PermissionDeniedError"],
  [CaptchaFailedError, "CaptchaFailedError"],
  [NotFoundError, "NotFoundError"],
  [ConflictError, "ConflictError"],
  [UnprocessableEntityError, "UnprocessableEntityError"],
  [RateLimitError, "RateLimitError"],
  [InternalServerError, "InternalServerError"],
  [APIResponseValidationError, "APIResponseValidationError"],
  [APIConnectionError, "APIConnectionError"],
  [OriginNotAllowedError, "OriginNotAllowedError"],
  [MicrophoneError, "MicrophoneError"],
  [CallConnectionError, "CallConnectionError"],
  [BrowserRequiredError, "BrowserRequiredError"],
];
for (const [ErrorClass, name] of NAMED) {
  Object.defineProperty(ErrorClass.prototype, "name", {
    value: name,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function errorClassFor(status: number, code: string | null): typeof APIError {
  switch (status) {
    case 400:
      return BadRequestError;
    case 401:
      return AuthenticationError;
    case 402:
      return InsufficientBalanceError;
    case 403:
      return code === "captcha_failed" ? CaptchaFailedError : PermissionDeniedError;
    case 404:
      return NotFoundError;
    case 409:
      return ConflictError;
    case 422:
      return UnprocessableEntityError;
    case 429:
      return RateLimitError;
    default:
      return status >= 500 ? InternalServerError : APIError;
  }
}

function errorDetail(body: unknown): NonNullable<ErrorBody["error"]> | null {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const inner = (body as ErrorBody).error;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) return inner;
  }
  return null;
}

function legacyDetail(body: unknown): string | null {
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const detail = (body as ErrorBody).detail;
    if (typeof detail === "string" && detail) return detail;
  }
  return null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

const EXCERPT_LENGTH = 200;

/** At most 200 characters of a text or HTML body, with the markup taken out. */
export function textExcerpt(text: string): string {
  const plain = text
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > EXCERPT_LENGTH ? plain.slice(0, EXCERPT_LENGTH) : plain;
}

/**
 * `Retry-After` in milliseconds (whole or decimal seconds, or an HTTP date), or null when it is
 * absent or unreadable.
 */
export function parseRetryAfterMs(headers: Headers): number | null {
  const value = headers.get("retry-after")?.trim();
  if (!value) return null;
  let ms: number;
  if (/^[0-9]+(\.[0-9]+)?$/.test(value)) {
    ms = Number(value) * 1000;
  } else {
    const at = Date.parse(value);
    if (Number.isNaN(at)) return null;
    ms = at - Date.now();
  }
  if (!Number.isFinite(ms)) return null;
  return Math.max(ms, 0);
}
