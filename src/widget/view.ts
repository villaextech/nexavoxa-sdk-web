import { contrast, pageIsDark, readableOn, textOn } from "./color";
import { LABELS, isRightToLeft } from "./labels";
import type { Labels } from "./labels";
import type { Settings } from "./options";
import { CSS } from "./styles";

const SVG = "http://www.w3.org/2000/svg";

// Drawn by hand, 24x24, as path data: no icon font, no request.
const ICONS = {
  voice: ["M4 10v4", "M8 6v12", "M12 3v18", "M16 7v10", "M20 10v4"],
  down: ["M6 9l6 6 6-6"],
  mic: ["M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z", "M5 11a7 7 0 0 0 14 0", "M12 18v3"],
  micOff: [
    "M9 9v2a3 3 0 0 0 4.6 2.5",
    "M15 10.5V6a3 3 0 0 0-5.7-1.3",
    "M5 11a7 7 0 0 0 11 5.7",
    "M19 11a7 7 0 0 1-.6 2.8",
    "M12 18v3",
    "M4 3l16 18",
  ],
  phone: [
    "M5 4h4l1.5 5-2.3 1.6a12 12 0 0 0 5.2 5.2L15 13.5l5 1.5v4a1.5 1.5 0 0 1-1.6 1.5A16 16 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z",
  ],
  sound: [
    "M4 9.5v5h3.5l4.5 4v-13l-4.5 4z",
    "M15.5 9a4.2 4.2 0 0 1 0 6",
    "M18.2 6.5a8 8 0 0 1 0 11",
  ],
} as const;

type IconName = keyof typeof ICONS;

/** What the panel shows. */
export type Phase = "idle" | "starting" | "live" | "over";

export interface ViewState {
  phase: Phase;
  open: boolean;
  /** One line under the title: what is happening now. */
  status: string;
  /** Why the call could not start, or was cut off. */
  problem: string | null;
  muted: boolean;
  speaking: boolean;
  soundBlocked: boolean;
  /** The call never started, so the button says "try again", not "call again". */
  failed: boolean;
}

export interface ViewActions {
  open(): void;
  close(): void;
  start(): void;
  end(): void;
  toggleMute(): void;
  startAudio(): void;
}

const MAX_LINES = 200;

/**
 * The widget's DOM. Everything is built with `createElement` and `textContent`: transcripts and
 * options are untrusted text and must never become markup. It also keeps the widget working on a
 * page that enforces Trusted Types.
 */
export class View {
  /** The element in the page. Its shadow root holds the widget. */
  readonly host: HTMLElement;
  /** Where Turnstile draws its check. In the page's own tree, which is what Turnstile supports. */
  readonly check: HTMLElement;
  /** Plays the agent. Inside the widget, so a page that replaces its body can't drop it. */
  readonly audio: HTMLAudioElement;

  readonly #labels: Labels;
  readonly #settings: Settings;
  readonly #root: HTMLElement;
  readonly #launcher: HTMLButtonElement;
  readonly #panel: HTMLElement;
  readonly #status: HTMLElement;
  readonly #announcer: HTMLElement;
  readonly #close: HTMLButtonElement;
  readonly #greeting: HTMLElement;
  readonly #hint: HTMLElement;
  readonly #problem: HTMLElement;
  readonly #log: HTMLOListElement;
  readonly #start: HTMLButtonElement;
  readonly #cancel: HTMLButtonElement;
  readonly #sound: HTMLButtonElement;
  readonly #mute: HTMLButtonElement;
  readonly #end: HTMLButtonElement;
  readonly #lines = new Map<string, { item: HTMLElement; text: HTMLElement }>();
  #state: ViewState | null = null;

  constructor(settings: Settings, actions: ViewActions) {
    const labels = (this.#labels = LABELS[settings.lang]);
    this.#settings = settings;
    this.host = document.createElement("div");
    this.host.setAttribute("data-nexavoxa-widget", settings.key);
    const shadow = this.host.attachShadow({ mode: "open" });
    addStyles(shadow);

    const label = settings.buttonLabel ?? labels.button;
    this.#launcher = button("launcher", () => actions.open(), icon("voice"));
    if (label) this.#launcher.append(element("span", "", label));
    else this.#launcher.classList.add("bare");
    this.#launcher.setAttribute("aria-haspopup", "dialog");

    const title = element("div", "title", settings.title ?? labels.title);
    title.id = "title";
    title.dir = "auto";
    this.#status = element("div", "state");
    const orb = element("div", "orb");
    orb.setAttribute("aria-hidden", "true");
    orb.append(icon("voice"));
    const head = element("div", "head");
    head.append(title, this.#status);
    this.#close = button("icon", () => actions.close(), icon("down"));
    const header = element("header", "");
    header.append(orb, head, this.#close);

    this.#greeting = element("p", "", settings.greeting ?? labels.greeting);
    this.#greeting.dir = "auto";
    this.#hint = element("p", "hint", labels.micHint);
    this.#problem = element("p", "problem");
    this.#problem.setAttribute("role", "alert");
    this.check = document.createElement("div");
    this.check.slot = "check";
    const slot = document.createElement("slot");
    slot.name = "check";
    slot.className = "check";
    this.#log = document.createElement("ol");
    this.#log.className = "log";
    this.#log.tabIndex = 0;
    this.#log.setAttribute("aria-label", labels.transcript);
    const body = element("div", "body");
    body.append(this.#greeting, this.#hint, this.#problem, slot, this.#log);

    this.#start = button("btn main", () => actions.start(), icon("phone"), labels.start);
    this.#cancel = button("btn", () => actions.end(), null, labels.cancel);
    this.#sound = button("btn main", () => actions.startAudio(), icon("sound"), labels.sound);
    this.#mute = button("btn", () => actions.toggleMute(), icon("mic"), labels.mute);
    this.#end = button("btn end", () => actions.end(), icon("phone"), labels.end);
    const footer = element("footer", "");
    footer.append(this.#sound, this.#start, this.#cancel, this.#mute, this.#end);

    this.#panel = element("div", "panel");
    this.#panel.tabIndex = -1;
    this.#panel.setAttribute("role", "dialog");
    this.#panel.setAttribute("aria-labelledby", "title");
    this.#panel.append(header, body, footer);
    this.#panel.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing) return;
      // The page's own Escape (closing a menu behind the panel) is another thing.
      event.stopPropagation();
      actions.close();
    });

    // Outside the panel, so news of a call still reaches a screen reader while it is hidden.
    this.#announcer = element("div", "sr");
    this.#announcer.setAttribute("role", "status");

    this.audio = document.createElement("audio");
    this.audio.autoplay = true;
    this.audio.hidden = true;

    this.#root = element("div", `root ${settings.position}`);
    this.#root.lang = settings.lang;
    this.#root.dir = isRightToLeft(settings.lang) ? "rtl" : "ltr";
    this.#root.append(this.#launcher, this.#panel, this.#announcer, this.audio);
    shadow.append(this.#root);
    this.host.append(this.check);
    this.setBottom(settings.bottom);
    this.refreshTheme();
  }

  /** Whether the panel is drawn dark. */
  get dark(): boolean {
    return this.#root.classList.contains("dark");
  }

  /** The panel is too narrow for Turnstile's normal 300 pixels. */
  get narrow(): boolean {
    const width = this.#panel.clientWidth;
    return width > 0 && width < 334;
  }

  /** Whether the keyboard is somewhere in the widget. */
  get hasFocus(): boolean {
    return this.host.shadowRoot?.activeElement != null;
  }

  setBottom(pixels: number): void {
    this.#root.style.setProperty("--nv-bottom", `${pixels}px`);
  }

  /** Works the colours out again: a site can switch between light and dark at any time. */
  refreshTheme(): void {
    const { color, theme } = this.#settings;
    const dark = theme === "auto" ? pageIsDark(document) : theme === "dark";
    const surface = dark ? "#1b1e26" : "#ffffff";
    const onAccent = textOn(color);
    this.#root.classList.toggle("dark", dark);
    const set = (name: string, value: string) => this.#root.style.setProperty(name, value);
    set("--nv-accent", color);
    set("--nv-on-accent", onAccent);
    set("--nv-strong", readableOn(color, surface, 3));
    set("--nv-focus", readableOn(color, surface, 4.5));
    // An accent close to the panel's own colour gets an edge, so a button still looks like one.
    set("--nv-edge", contrast(color, surface) < 3 ? readableOn(color, surface, 3) : "transparent");
  }

  render(next: ViewState): void {
    const before = this.#state;
    const focused = this.hasFocus;
    const labels = this.#labels;
    this.#state = next;
    const { phase, open } = next;
    const inCall = phase === "starting" || phase === "live";

    this.#launcher.hidden = open;
    this.#panel.hidden = !open;
    this.#launcher.classList.toggle("live", inCall);
    const label = this.#settings.buttonLabel ?? labels.button;
    if (inCall) this.#launcher.setAttribute("aria-label", labels.openCall);
    else if (label) this.#launcher.removeAttribute("aria-label");
    else this.#launcher.setAttribute("aria-label", this.#settings.title ?? labels.button);
    this.#close.setAttribute("aria-label", inCall ? labels.hide : labels.close);
    this.#close.title = inCall ? labels.hide : labels.close;

    this.#status.textContent = next.status;
    this.#panel.classList.toggle("speaking", next.speaking);
    this.#greeting.hidden = phase !== "idle" || next.problem !== null;
    this.#hint.hidden = !(phase === "starting" || (phase === "idle" && next.problem === null));
    if (this.#problem.textContent !== (next.problem ?? "")) {
      this.#problem.textContent = next.problem ?? "";
    }
    this.#problem.hidden = next.problem === null;
    // Its room is kept from the start of the call, so the panel does not jump at the first words.
    this.#log.hidden = this.#lines.size === 0 && phase !== "live";

    this.#start.hidden = inCall;
    setLabel(
      this.#start,
      phase === "idle" ? labels.start : next.failed ? labels.retry : labels.again,
    );
    this.#cancel.hidden = phase !== "starting";
    this.#end.hidden = phase !== "live";
    this.#mute.hidden = phase !== "live";
    if (before?.muted !== next.muted) {
      this.#mute.classList.toggle("on", next.muted);
      setLabel(this.#mute, next.muted ? labels.unmute : labels.mute);
      this.#mute.firstElementChild?.replaceWith(icon(next.muted ? "micOff" : "mic"));
    }
    this.#sound.hidden = !(phase === "live" && next.soundBlocked);

    // Keep the keyboard in the widget when the button it was on goes away, and only then: a call
    // that ends must not take the visitor out of a form they are filling in.
    if (before && before.open !== open) {
      if (open) (inCall ? this.#close : this.#start).focus();
      else if (focused) this.#launcher.focus();
    } else if (open && focused && before && before.phase !== phase) {
      const main = {
        idle: this.#start,
        starting: this.#cancel,
        live: this.#end,
        over: this.#start,
      };
      main[phase].focus();
    }
    if (open && !before?.open) this.#log.scrollTop = this.#log.scrollHeight;
  }

  /** Tells a screen reader. Only for news: the agent's every change of state would be noise. */
  announce(text: string): void {
    this.#announcer.textContent = text;
  }

  /** Shows an utterance, or replaces its text when it is heard better. */
  line(id: string, role: "user" | "agent", text: string): void {
    const log = this.#log;
    // Follow the newest line, unless the visitor has scrolled back to read.
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    let line = this.#lines.get(id);
    if (!line) {
      const item = element("li", role);
      const who = role === "user" ? this.#labels.you : this.#labels.agent;
      const words = element("span", "");
      words.dir = "auto";
      item.append(element("span", "sr", `${who}: `), words);
      line = { item, text: words };
      this.#lines.set(id, line);
      log.append(item);
      const oldest = this.#lines.keys().next().value;
      if (this.#lines.size > MAX_LINES && oldest !== undefined) {
        this.#lines.get(oldest)?.item.remove();
        this.#lines.delete(oldest);
      }
      log.hidden = false;
    }
    line.text.textContent = text;
    // An utterance that turned out to be nothing takes no room.
    line.item.hidden = text === "";
    if (follow) log.scrollTop = log.scrollHeight;
  }

  clearLines(): void {
    this.#lines.clear();
    this.#log.replaceChildren();
  }
}

function addStyles(shadow: ShadowRoot): void {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
  } catch {
    // Safari before 16.4. A page with a strict style-src would block this one.
    const style = document.createElement("style");
    style.textContent = CSS;
    shadow.append(style);
  }
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(
  className: string,
  onClick: () => void,
  image: SVGElement | null,
  text?: string,
): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  if (image) node.append(image);
  if (text !== undefined) node.append(element("span", "", text));
  node.addEventListener("click", onClick);
  return node;
}

function setLabel(node: HTMLButtonElement, text: string): void {
  const label = node.querySelector("span");
  if (label && label.textContent !== text) label.textContent = text;
}

function icon(name: IconName): SVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  for (const d of ICONS[name]) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
