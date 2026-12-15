// Packs the built package, installs the tarball into an empty folder outside the repo, and checks
// that both `require("@nexavoxa/web")` and `import "@nexavoxa/web"` load it in Node.js (as during
// server-side rendering), refuse to start a call there, and make one API request against a fake
// fetch (nothing goes over the network). Also type-checks strict TypeScript consumers with
// `moduleResolution: nodenext`, through the ESM and the CommonJS types.
//
// Run `npm run build` first. Usage: node scripts/smoke.mjs [--keep]
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keep = process.argv.includes("--keep");

// npm is a .cmd script on Windows, so it needs a shell there; node (whose path may hold spaces) does not.
function run(command, args, cwd) {
  const shell = command === "npm" && process.platform === "win32";
  const result = spawnSync(command, args, { cwd, encoding: "utf8", shell });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    throw new Error(`${command} ${args.join(" ")} failed (exit ${result.status})`);
  }
  return result.stdout;
}

if (!existsSync(join(root, "dist", "index.js")) || !existsSync(join(root, "dist", "index.cjs"))) {
  console.error("dist/ is missing: run `npm run build` first.");
  process.exit(1);
}

const dir = mkdtempSync(join(tmpdir(), "nexavoxa-web-smoke-"));
let failed = false;
try {
  const packed = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", dir], root));
  const tarball = join(dir, packed[0].filename);
  const files = packed[0].files.map((f) => f.path).sort();
  console.log(`packed ${packed[0].filename}: ${files.length} files (${files.join(", ")})`);
  for (const unwanted of files.filter(
    (f) => !/^(dist\/|README\.md$|CHANGELOG\.md$|LICENSE$|package\.json$)/.test(f),
  )) {
    throw new Error(`unexpected file in the package: ${unwanted}`);
  }
  // Websites load these from a CDN, by these names.
  for (const needed of ["widget.js", "widget-call.js", "widget-call.LICENSES.txt"]) {
    if (!files.includes(`dist/${needed}`)) throw new Error(`missing from the package: dist/${needed}`);
  }
  // It loads with every page view of every customer's website.
  const widget = gzipSync(readFileSync(join(root, "dist", "widget.js"))).length;
  console.log(`dist/widget.js: ${widget} bytes gzipped`);
  if (widget > 16_000) throw new Error("dist/widget.js is over 16,000 bytes gzipped");

  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "smoke", private: true }));
  run("npm", ["install", tarball, "--no-audit", "--no-fund", "--ignore-scripts"], dir);

  // One fake fetch for both consumers: checks the request is CORS-simple, then answers 201 for
  // pk_good and 429 for anything else.
  const fakeFetch = `async (url, init) => {
    const headers = new Headers(init && init.headers);
    if (url !== "https://api.example.test/v1/calls/web/browser") throw new Error("url " + url);
    if (headers.has("authorization")) throw new Error("an authorization header was sent");
    if (headers.get("content-type") !== "text/plain;charset=UTF-8") throw new Error("content-type");
    if (init.credentials !== "omit") throw new Error("credentials");
    const body = JSON.parse(init.body);
    if (body.public_key === "pk_good") {
      return new Response(JSON.stringify({
        id: "call_smoke", object: "call", direction: "web", status: "queued", agent_id: 7,
        url: "wss://livekit.example.test", token: "t", expires_at: "2030-01-01T00:00:00+00:00",
        room_name: "room-web-smoke", sandbox: false,
      }), { status: 201, headers: { "content-type": "application/json" } });
    }
    return new Response(JSON.stringify({ error: { code: "rate_limited", message: "Too many calls.", status: 429, request_id: "req_smoke" } }), {
      status: 429, headers: { "content-type": "application/json", "retry-after": "12" },
    });
  }`;
  const body = (label) => `
    if (typeof VERSION !== "string" || typeof Call !== "function") throw new Error("exports");
    const options = { baseURL: "https://api.example.test", fetch: ${fakeFetch} };
    const call = await createCall({ ...options, publicKey: "pk_good" });
    if (call.id !== "call_smoke" || call.token !== "t") throw new Error("createCall: " + JSON.stringify(call));
    const limited = await createCall({ ...options, publicKey: "pk_busy" }).catch((e) => e);
    if (!(limited instanceof RateLimitError) || limited.retryAfter !== 12 || limited.requestId !== "req_smoke") {
      throw new Error("error: " + limited);
    }
    const ssr = await startCall({ ...options, publicKey: "pk_good" }).catch((e) => e);
    if (!(ssr instanceof BrowserRequiredError)) throw new Error("startCall outside a browser: " + ssr);
    console.log("${label} ok: @nexavoxa/web " + VERSION);
  `;
  writeFileSync(
    join(dir, "cjs.cjs"),
    `const { BrowserRequiredError, Call, RateLimitError, VERSION, createCall, startCall } = require("@nexavoxa/web");
     (async () => { ${body("require (CJS)")} })().catch((e) => { console.error(e); process.exit(1); });`,
  );
  writeFileSync(
    join(dir, "esm.mjs"),
    `import { BrowserRequiredError, Call, RateLimitError, VERSION, createCall, startCall } from "@nexavoxa/web";
     ${body("import (ESM)")}`,
  );
  process.stdout.write(run(process.execPath, ["cjs.cjs"], dir));
  process.stdout.write(run(process.execPath, ["esm.mjs"], dir));

  // The published types, as a strict ESM TypeScript consumer sees them.
  writeFileSync(
    join(dir, "consumer.mts"),
    `import { APIError, startCall, type Call, type Transcript } from "@nexavoxa/web";
     export async function main(button: HTMLButtonElement): Promise<Call | null> {
       try {
         const call = await startCall({ publicKey: "pk_abc", metadata: { page: "/" } });
         call.on("transcript", (t: Transcript) => console.log(t.role, t.text, t.final));
         call.on("ended", ({ reason }) => console.log(reason));
         button.onclick = () => void call.end();
         return call;
       } catch (e) {
         if (e instanceof APIError) console.log(e.code, e.retryAfter);
         return null;
       }
     }`,
  );
  // The same through the `require` condition (index.d.cts).
  writeFileSync(
    join(dir, "consumer.cts"),
    `import { MicrophoneError, createCall, type WebCall } from "@nexavoxa/web";
     export async function one(): Promise<WebCall | string> {
       return createCall({ publicKey: "pk_abc" }).catch((e: unknown) =>
         e instanceof MicrophoneError ? e.reason : Promise.reject(e));
     }`,
  );
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        noEmit: true,
        strict: true,
        module: "nodenext",
        moduleResolution: "nodenext",
        target: "es2022",
        lib: ["es2022", "dom", "dom.iterable"],
        types: [],
      },
      files: ["consumer.mts", "consumer.cts"],
    }),
  );
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  run(process.execPath, [tsc, "-p", "tsconfig.json"], dir);
  console.log("types ok: strict nodenext TypeScript consumers compile (ESM .mts and CJS .cts)");
} catch (error) {
  failed = true;
  console.error(String(error && error.message ? error.message : error));
} finally {
  if (keep) console.log(`kept ${dir}`);
  else rmSync(dir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
