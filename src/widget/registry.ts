import { VERSION } from "../version";
import { WidgetSetupError, optionsFromScript, readOptions } from "./options";
import type { WidgetOptions } from "./options";
import { Widget } from "./widget";
import type { CallFile, WidgetContext } from "./widget";

/** One widget on the page, as the page's own code sees it. */
export interface WidgetHandle {
  /** Opens the panel. */
  open(): void;
  /** Hides the panel. A call goes on. */
  close(): void;
  /** Starts a call. Call it from a click; without one it only opens the panel. */
  start(): Promise<void>;
  /** Hangs up. */
  end(): Promise<void>;
  /** Hangs up and takes the widget off the page. */
  destroy(): void;
}

/** `window.NexaVoxaWidget`. Its own methods act on the first widget on the page. */
export interface WidgetApi extends WidgetHandle {
  readonly version: string;
  /** Adds a widget. A key that already has one on the page gets that one back. */
  create(options: WidgetOptions): WidgetHandle;
  /** The widget for a key, or null. */
  get(key: string): WidgetHandle | null;
  /** @internal For the next copy of this script on the same page. */
  boot(script: HTMLScriptElement | null): void;
}

const CDN_HOSTS = new Set(["cdn.jsdelivr.net", "unpkg.com"]);
/** A widget's button is 56 pixels high. */
const STACK_STEP = 68;

/**
 * The address of `widget-call.js`: next to this script. On a CDN, at this script's exact version,
 * whatever range the page asked for: a browser can hold `@0/dist/widget.js` for days after a
 * release, and the two files must match.
 */
export function callFileUrl(scriptUrl: string | null): string {
  let url: URL;
  try {
    url = new URL(scriptUrl ?? "");
  } catch {
    url = new URL("https://cdn.jsdelivr.net/npm/@nexavoxa/web/dist/widget.js");
  }
  url.search = "";
  url.hash = "";
  url.pathname = url.pathname.replace(/[^/]*$/, "widget-call.js");
  if (CDN_HOSTS.has(url.hostname)) {
    url.pathname = url.pathname.replace(/(\/@nexavoxa\/web)(@[^/]*)?\//, `$1@${VERSION}/`);
  }
  return url.href;
}

/** Loads the second file once. A failed try is not kept: browsers would repeat the failure. */
export function callFileLoader(
  url: string,
  load: (url: string) => Promise<CallFile> = (address) => import(/* @vite-ignore */ address),
): () => Promise<CallFile> {
  let loaded: Promise<CallFile> | null = null;
  let failures = 0;
  return () => {
    loaded ??= load(failures ? `${url}?retry=${failures}` : url).catch((error: unknown) => {
      loaded = null;
      failures++;
      throw error;
    });
    return loaded;
  };
}

export function createRegistry(loadCall: () => Promise<CallFile>): WidgetApi {
  const widgets: Widget[] = [];
  const handles = new Map<Widget, WidgetHandle>();
  const booted = new WeakSet<HTMLScriptElement>();
  const warn = (message: string) => console.warn(`[NexaVoxa widget] ${message}`);

  const context: WidgetContext = {
    loadCall,
    warn,
    otherInCall: (widget) => widgets.some((other) => other !== widget && other.inCall),
    // Two open panels would cover each other.
    opened: (widget) => widgets.forEach((other) => other !== widget && other.close()),
    destroyed: (widget) => {
      widgets.splice(widgets.indexOf(widget), 1);
      handles.delete(widget);
      stack();
      if (widgets.length === 0) watcher.disconnect();
    },
  };

  /** Widgets that share a corner stand on top of each other. */
  function stack(): void {
    const taken = { left: [] as number[], right: [] as number[] };
    for (const { settings, view } of widgets) {
      const column = taken[settings.position];
      let { bottom } = settings;
      for (
        let clash;
        (clash = column.find((b) => Math.abs(b - bottom) < STACK_STEP)) !== undefined;
      ) {
        bottom = clash + STACK_STEP;
      }
      column.push(bottom);
      view.setBottom(bottom);
    }
  }

  /**
   * Single-page apps and Turbo replace `<body>`, or empty it: the widget goes back in, and a call
   * in progress carries on. A page that keeps taking it out wins, so the two never fight for ever.
   */
  let returns: number[] = [];
  const watcher = new MutationObserver(() => attachAll());
  function attachAll(): void {
    if (!document.body) return;
    const missing = widgets.filter((widget) => !widget.view.host.isConnected);
    if (missing.length > 0) {
      const now = Date.now();
      returns = returns.filter((at) => now - at < 10_000);
      if (returns.length >= 20) {
        warn("The page keeps removing the widget, so it is gone. Call destroy() to remove it.");
        [...widgets].forEach((widget) => widget.destroy());
        return;
      }
      returns.push(now);
      missing.forEach((widget) => widget.attach());
    }
    watch();
  }
  function watch(): void {
    watcher.disconnect();
    watcher.observe(document.documentElement, { childList: true });
    if (document.body) watcher.observe(document.body, { childList: true });
  }

  function create(options: WidgetOptions): WidgetHandle {
    const settings = readOptions(options, warn, document.documentElement.lang);
    const existing = widgets.find((widget) => widget.settings.key === settings.key);
    if (existing) return handles.get(existing) as WidgetHandle;
    const widget = new Widget(settings, context);
    const handle: WidgetHandle = Object.freeze({
      open: () => widget.open(),
      close: () => widget.close(),
      start: () => widget.start(),
      end: () => widget.end(),
      destroy: () => widget.destroy(),
    });
    widgets.push(widget);
    handles.set(widget, handle);
    stack();
    watch();
    attachAll();
    return handle;
  }

  function boot(script: HTMLScriptElement | null): void {
    const tag =
      script ?? document.querySelector<HTMLScriptElement>("script[data-key][src*='widget']");
    if (!tag || booted.has(tag)) return;
    booted.add(tag);
    if (!tag.hasAttribute("data-key")) {
      console.info(
        "[NexaVoxa widget] The script tag has no data-key. Call NexaVoxaWidget.create({ key }) to show the widget.",
      );
      return;
    }
    try {
      create(optionsFromScript(tag));
    } catch (error) {
      // The page must go on whatever is wrong with the tag.
      const message = error instanceof WidgetSetupError ? error.message : String(error);
      console.error(`[NexaVoxa widget] Not shown. ${message}`);
    }
  }

  const first = (): WidgetHandle | null => {
    const widget = widgets[0];
    if (!widget) warn("There is no widget on this page.");
    return widget ? (handles.get(widget) as WidgetHandle) : null;
  };

  return {
    version: VERSION,
    create,
    get: (key) => {
      const widget = widgets.find((w) => w.settings.key === key);
      return widget ? (handles.get(widget) as WidgetHandle) : null;
    },
    open: () => first()?.open(),
    close: () => first()?.close(),
    start: async () => first()?.start(),
    end: async () => first()?.end(),
    destroy: () => first()?.destroy(),
    boot,
  };
}
