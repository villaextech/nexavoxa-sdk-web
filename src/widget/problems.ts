import type { EndReason } from "../call";
import { whenText } from "./labels";
import type { Labels, Language } from "./labels";

/** A failure: what the visitor reads, and what the website's owner finds in the console. */
export interface Problem {
  message: string;
  /** Null when the owner can do nothing about it. */
  owner: string | null;
}

/** What the API's errors carry. Read by shape: the classes live in the other file's bundle. */
interface ErrorShape {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  reason?: unknown;
  retryAfter?: unknown;
}

const MICROPHONE: Record<string, keyof Labels> = {
  denied: "micDenied",
  not_found: "micMissing",
  in_use: "micInUse",
  insecure_context: "micInsecure",
};

/** Why a call could not start, in plain words. The visitor never reads the API's own message. */
export function startProblem(
  error: unknown,
  labels: Labels,
  lang: Language,
  hasTurnstile: boolean,
): Problem {
  const { name, message, code, reason, retryAfter } = (error ?? {}) as ErrorShape;
  const detail = typeof message === "string" ? message : String(error);
  const when = () => whenText(lang, typeof retryAfter === "number" ? retryAfter : null);
  switch (name) {
    case "MicrophoneError":
      return {
        message: labels[MICROPHONE[String(reason)] ?? "micFailed"],
        // A refused or missing microphone is the visitor's to fix, and needs no line.
        owner: reason === "insecure_context" || reason === "unavailable" ? detail : null,
      };
    case "OriginNotAllowedError":
      return { message: labels.notAllowed, owner: detail };
    case "APIConnectionError":
      return { message: labels.offline, owner: null };
    case "RateLimitError":
      return {
        message: (code === "concurrency_limit" ? labels.busy : labels.tooMany).replace(
          "{when}",
          when(),
        ),
        owner: detail,
      };
    case "InsufficientBalanceError":
      return { message: labels.unavailable, owner: detail };
    case "CaptchaFailedError":
      return {
        message: labels.captcha,
        owner: hasTurnstile
          ? detail
          : "The key's Turnstile is on, and the widget has no site key to run it with: add " +
            'data-turnstile-sitekey="..." to the script tag.',
      };
    case "PermissionDeniedError":
      return { message: labels.switchedOff, owner: detail };
    case "NotFoundError":
      return { message: labels.notAllowed, owner: detail };
    case "InternalServerError":
      return code === "unavailable"
        ? { message: labels.busy.replace("{when}", when()), owner: detail }
        : { message: labels.failed, owner: detail };
    default:
      return { message: labels.failed, owner: detail };
  }
}

/** Why a call that had started is over, or null when it simply ended. */
export function endProblem(reason: EndReason, labels: Labels): string | null {
  switch (reason) {
    case "agent_ended":
    case "you_ended":
      return null;
    case "network":
      return labels.lost;
    case "token_expired":
      return labels.expired;
    case "microphone":
      return labels.micFailed;
    default:
      return labels.dropped;
  }
}
