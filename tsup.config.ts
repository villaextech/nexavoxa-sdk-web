import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2022",
  platform: "browser",
  splitting: false,
  treeshake: true,
  // A dependency, installed next to this package: never bundled.
  external: ["livekit-client"],
});
