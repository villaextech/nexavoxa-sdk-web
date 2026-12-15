import type { AgentState, Call, StartCallOptions } from "../call";
import { LABELS } from "./labels";
import type { Labels } from "./labels";
import type { Settings } from "./options";
import { endProblem, startProblem } from "./problems";
import type { Problem } from "./problems";
import { TurnstileError, turnstileToken } from "./turnstile";
import { View } from "./view";
import type { ViewState } from "./view";

/** What `widget-call.js` exports. */
export interface CallFile {
  startCall(options: StartCallOptions): Promise<Call>;
}

/** What a widget needs from the page it shares with other widgets. */
export interface WidgetContext {
  loadCall(): Promise<CallFile>;
  /** Another widget is in a call: two agents at once would talk over each other. */
  otherInCall(widget: Widget): boolean;
  opened(widget: Widget): void;
  destroyed(widget: Widget): void;
  warn(message: string): void;
}

const AGENT_STATES: Record<AgentState, keyof Labels> = {
  initializing: "connected",
  idle: "listening",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
};

/** One button and its panel. */
export class Widget {
  readonly settings: Settings;
  readonly view: View;
  readonly #context: WidgetContext;
  readonly #labels: Labels;
  #state: ViewState = {
    phase: "idle",
    open: false,
    status: "",
    problem: null,
    failed: false,
    muted: false,
    speaking: false,
    soundBlocked: false,
  };
  /** The call being started or in progress. Aborting it means the visitor no longer wants it. */
  #attempt: AbortController | null = null;
  #call: Call | null = null;
  #destroyed = false;

  constructor(settings: Settings, context: WidgetContext) {
    this.settings = settings;
    this.#context = context;
    this.#labels = LABELS[settings.lang];
    this.view = new View(settings, {
      open: () => this.open(),
      close: () => this.close(),
      start: () => void this.begin(),
      end: () => void this.end(),
      toggleMute: () => void this.#toggleMute(),
      startAudio: () => void this.#startAudio(),
    });
    this.view.render(this.#state);
  }

  get inCall(): boolean {
    return this.#state.phase === "starting" || this.#state.phase === "live";
  }

  open(): void {
    if (this.#destroyed || this.#state.open) return;
    this.view.refreshTheme();
    this.#set({ open: true });
    this.#context.opened(this);
  }

  /** Hides the panel. A call goes on: the button shows that it does. */
  close(): void {
    if (this.#state.open) this.#set({ open: false });
  }

  /**
   * Starts a call for the page's own code. The microphone is only ever asked for after a click:
   * without one this opens the panel, and the visitor presses Start there.
   */
  async start(): Promise<void> {
    if (this.#destroyed) return;
    this.open();
    const clicked = (navigator as { userActivation?: { isActive: boolean } }).userActivation
      ?.isActive;
    if (!clicked) {
      this.#context.warn(
        "start() was not called from a click, so the panel was opened instead: the visitor starts the call.",
      );
      return;
    }
    await this.begin();
  }

  /** Starts a call. The visitor has clicked. */
  async begin(): Promise<void> {
    if (this.#destroyed || this.inCall) return;
    const labels = this.#labels;
    if (this.#context.otherInCall(this)) {
      this.#set({ problem: labels.otherCall });
      return;
    }
    const attempt = (this.#attempt = new AbortController());
    const { signal } = attempt;
    this.view.clearLines();
    this.#set({
      phase: "starting",
      status: labels.preparing,
      problem: null,
      failed: false,
      muted: false,
      speaking: false,
      soundBlocked: false,
    });

    try {
      const loading = this.#context.loadCall();
      loading.catch(() => {}); // reported below, when it is waited for
      const token = await this.#checkVisitor(signal);
      const file = await loading.catch((cause: unknown) => {
        throw new LoadError(String(cause));
      });
      signal.throwIfAborted();
      this.#set({ status: labels.connecting });
      const call = await file.startCall({
        publicKey: this.settings.key,
        baseURL: this.settings.baseUrl,
        turnstileToken: token,
        metadata: { source: "widget", page: pageAddress() },
        audioElement: this.view.audio,
        // The visitor may cancel while the browser asks for the microphone: then no call is made,
        // and nothing is charged.
        fetch: (input, init) =>
          signal.aborted ? Promise.reject(signal.reason) : globalThis.fetch(input, init),
      });
      if (signal.aborted) {
        void call.end();
        return;
      }
      this.#follow(call);
    } catch (error) {
      if (signal.aborted) return;
      const problem = this.#problemFor(error);
      if (problem.owner) this.#context.warn(`The call could not start. ${problem.owner}`);
      this.#over(problem.message, true);
    }
  }

  /** Hangs up, or cancels a call that is still being started. */
  async end(): Promise<void> {
    const call = this.#call;
    if (this.#state.phase === "starting") {
      this.#attempt?.abort();
      this.#call = null;
      this.#set({ phase: "idle", status: "" });
    }
    await call?.end();
  }

  destroy(): void {
    if (this.#destroyed) return;
    void this.end();
    this.#destroyed = true;
    this.view.host.remove();
    this.#context.destroyed(this);
  }

  /** Puts the widget in the page, or back in it when the page replaced its body. */
  attach(): void {
    if (this.#destroyed || this.view.host.isConnected || !document.body) return;
    document.body.append(this.view.host);
    this.view.refreshTheme();
    // Taking an <audio> out of the page pauses it.
    if (this.#call) void this.view.audio.play().catch(() => {});
  }

  async #checkVisitor(signal: AbortSignal): Promise<string | undefined> {
    const siteKey = this.settings.turnstileSiteKey;
    if (!siteKey) return undefined;
    this.#set({ status: this.#labels.checking });
    return turnstileToken(
      this.view.check,
      {
        siteKey,
        lang: this.settings.lang,
        theme: this.view.dark ? "dark" : "light",
        compact: this.view.narrow,
      },
      signal,
    );
  }

  #problemFor(error: unknown): Problem {
    const labels = this.#labels;
    if (error instanceof TurnstileError) return { message: labels.captcha, owner: error.message };
    if (error instanceof LoadError) {
      return {
        message: labels.loadFailed,
        owner:
          `widget-call.js did not load (${error.message}). A strict Content-Security-Policy must ` +
          "allow the widget's own address in script-src.",
      };
    }
    return startProblem(error, labels, this.settings.lang, this.settings.turnstileSiteKey !== null);
  }

  #follow(call: Call): void {
    const labels = this.#labels;
    this.#call = call;
    const on: Call["on"] = (event, listener) =>
      call.on(event, ((...args: Parameters<typeof listener>) => {
        // After a cancel the call still says goodbye: the panel has moved on.
        if (this.#call === call) listener(...args);
      }) as typeof listener);

    const status = () => {
      if (call.status !== "connected") return labels.connecting;
      if (call.muted) return labels.muted;
      return labels[call.agentState ? AGENT_STATES[call.agentState] : "connected"];
    };
    on("connected", () => {
      this.#set({ phase: "live", status: status() });
      this.view.announce(labels.connected);
    });
    on("agentState", () => this.#set({ status: status() }));
    on("agentSpeaking", (speaking) => this.#set({ speaking }));
    on("muted", () => this.#set({ muted: true, status: status() }));
    on("unmuted", () => this.#set({ muted: false, status: status() }));
    on("transcript", (t) => this.view.line(t.id, t.role, t.text));
    on("audioBlocked", () => this.#set({ soundBlocked: true }));
    on("ended", ({ reason, error }) => {
      if (error) this.#context.warn(`The call ended early (${reason}). ${error.message}`);
      this.#over(endProblem(reason, labels), false);
    });
  }

  #over(problem: string | null, failed: boolean): void {
    this.#call = null;
    this.#attempt = null;
    const status = failed ? "" : this.#labels.ended;
    this.#set({
      phase: "over",
      status,
      problem,
      failed,
      muted: false,
      speaking: false,
      soundBlocked: false,
    });
    if (status) this.view.announce(status);
  }

  async #toggleMute(): Promise<void> {
    const call = this.#call;
    if (!call) return;
    await (call.muted ? call.unmute() : call.mute());
  }

  async #startAudio(): Promise<void> {
    try {
      await this.#call?.startAudio();
      this.#set({ soundBlocked: false });
    } catch {
      // Still blocked: the button stays.
    }
  }

  #set(change: Partial<ViewState>): void {
    this.#state = { ...this.#state, ...change };
    this.view.render(this.#state);
  }
}

class LoadError extends Error {}

/** The page the call came from, without its query: that can hold a visitor's details. */
function pageAddress(): string {
  return (location.origin + location.pathname).slice(0, 300);
}
