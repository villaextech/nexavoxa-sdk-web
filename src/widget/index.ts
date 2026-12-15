/**
 * The embeddable voice widget, built to `dist/widget.js`:
 *
 *   <script src="https://cdn.jsdelivr.net/npm/@nexavoxa/web@0/dist/widget.js" data-key="pk_..." async></script>
 *
 * It runs on other people's pages, so nothing here may throw into them.
 */
import { callFileLoader, callFileUrl, createRegistry } from "./registry";
import type { WidgetApi } from "./registry";

type WidgetWindow = Window & { NexaVoxaWidget?: WidgetApi };

function run(): void {
  const page = window as WidgetWindow;
  const script =
    document.currentScript instanceof HTMLScriptElement ? document.currentScript : null;
  // A second copy of this script (two tags, a tag manager, a single-page app that mounts the tag
  // again) hands its tag to the first, so a key never gets two buttons.
  if (typeof page.NexaVoxaWidget?.boot === "function") {
    page.NexaVoxaWidget.boot(script);
    return;
  }
  page.NexaVoxaWidget = createRegistry(callFileLoader(callFileUrl(script?.src ?? null)));
  page.NexaVoxaWidget.boot(script);
}

try {
  run();
} catch (error) {
  console.error("[NexaVoxa widget]", error);
}
