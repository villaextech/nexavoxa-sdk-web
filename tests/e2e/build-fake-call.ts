import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "esbuild";

/** `widget-call.js` as it ships, but with tests/e2e/fake-livekit.ts in place of livekit-client. */
export const FAKE_CALL_FILE = join(
  process.cwd(),
  "node_modules",
  ".cache",
  "nexavoxa-web",
  "fake-widget-call.js",
);

export default async function setup(): Promise<void> {
  mkdirSync(dirname(FAKE_CALL_FILE), { recursive: true });
  await build({
    entryPoints: ["src/widget/call-file.ts"],
    outfile: FAKE_CALL_FILE,
    bundle: true,
    format: "esm",
    target: "es2022",
    alias: { "livekit-client": "./tests/e2e/fake-livekit.ts" },
  });
}
