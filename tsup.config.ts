import { defineConfig } from "tsup";
import pkg from "./node_modules/livekit-client/package.json" with { type: "json" };

// `npm run build` empties dist/ first: these builds run side by side, so none of them may.
export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    target: "es2022",
    platform: "browser",
    splitting: false,
    treeshake: true,
    // A dependency, installed next to this package: never bundled.
    external: ["livekit-client"],
  },
  // The embeddable widget, for a <script> tag: no bundler, so nothing may be left out.
  {
    entry: { widget: "src/widget/index.ts" },
    format: ["iife"],
    target: "es2022",
    platform: "browser",
    minify: true,
    outExtension: () => ({ js: ".js" }),
    banner: { js: "/* NexaVoxa voice widget. MIT. github.com/villaextech/nexavoxa-sdk-web */" },
  },
  // What widget.js loads when a visitor starts a call, with livekit-client inside.
  {
    entry: { "widget-call": "src/widget/call-file.ts" },
    format: ["esm"],
    target: "es2022",
    platform: "browser",
    minify: true,
    splitting: false,
    noExternal: [/.*/],
    outExtension: () => ({ js: ".js" }),
    banner: {
      js: `/* NexaVoxa voice widget, with livekit-client ${pkg.version}. Licences: widget-call.LICENSES.txt */`,
    },
  },
]);
