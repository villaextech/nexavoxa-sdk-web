/** Runs the website owner's own Cloudflare Turnstile widget, once per call. */

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string | undefined | null;
  remove(id: string): void;
}

/** No token: the script did not load, or the check failed. */
export class TurnstileError extends Error {}

let loading: Promise<TurnstileApi> | null = null;

function api(): TurnstileApi | undefined {
  return (window as Window & { turnstile?: TurnstileApi }).turnstile;
}

/** Cloudflare's script, loaded once (or the page's own copy, when it already has one). */
function load(): Promise<TurnstileApi> {
  const present = api();
  if (present) return Promise.resolve(present);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    const fail = () => {
      loading = null; // so the next try loads it again
      script.remove();
      reject(
        new TurnstileError(
          "Cloudflare Turnstile did not load. A strict Content-Security-Policy must allow " +
            "https://challenges.cloudflare.com in script-src and frame-src.",
        ),
      );
    };
    script.onload = () => {
      const loaded = api();
      if (loaded) resolve(loaded);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Shows the check in `container` (usually nothing to see) and resolves with a fresh token, which
 * works once. Rejects with a {@link TurnstileError}, or when `signal` aborts.
 */
export async function turnstileToken(
  container: HTMLElement,
  options: { siteKey: string; lang: string; theme: "light" | "dark"; compact: boolean },
  signal: AbortSignal,
): Promise<string> {
  const turnstile = await load();
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    let id: string | null = null;
    const done = (settle: () => void) => {
      signal.removeEventListener("abort", cancelled);
      // After Turnstile's own callback has returned.
      setTimeout(() => {
        try {
          if (id) turnstile.remove(id);
        } catch {
          // already gone
        }
        container.replaceChildren();
      }, 0);
      settle();
    };
    const cancelled = () => done(() => reject(signal.reason));
    const failed = (code?: unknown) => {
      const detail = typeof code === "string" || typeof code === "number" ? ` (${code})` : "";
      done(() => reject(new TurnstileError(`Turnstile could not check this visitor${detail}.`)));
      return true; // handled: no second report from Turnstile itself
    };
    signal.addEventListener("abort", cancelled);
    try {
      id =
        turnstile.render(container, {
          sitekey: options.siteKey,
          // Turnstile has no Urdu: the visitor's own language is the next best.
          language: options.lang === "ur" ? "auto" : options.lang,
          theme: options.theme,
          size: options.compact ? "compact" : "normal",
          appearance: "interaction-only",
          retry: "never",
          callback: (token: string) => done(() => resolve(token)),
          "error-callback": failed,
          "timeout-callback": failed,
          "unsupported-callback": failed,
        }) ?? null;
      if (id === null) failed("bad site key");
    } catch (error) {
      failed(error instanceof Error ? error.message : undefined);
    }
  });
}
