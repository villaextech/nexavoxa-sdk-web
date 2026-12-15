// Writes dist/widget-call.LICENSES.txt: the licences of the code bundled into widget-call.js
// (livekit-client and what it depends on). Their licences ask for a copy to go with the code.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modules = join(root, "node_modules");

const found = new Map();
function visit(name, from) {
  // The nearest node_modules first, as Node.js resolves it.
  const folder = [join(from, "node_modules", name), join(modules, name)].find((f) => existsSync(f));
  if (!folder || found.has(folder)) return;
  const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  found.set(folder, pkg);
  for (const dependency of Object.keys(pkg.dependencies ?? {})) {
    if (!dependency.startsWith("@types/")) visit(dependency, folder);
  }
}
visit("livekit-client", root);

const sections = [...found].map(([folder, pkg]) => {
  const files = readdirSync(folder).filter((file) => /^(licen[cs]e|notice)/i.test(file));
  const texts = files.map((file) => readFileSync(join(folder, file), "utf8").trim());
  return [`${pkg.name} ${pkg.version} (${pkg.license})`, ...texts].join("\n\n");
});
const out = join(root, "dist", "widget-call.LICENSES.txt");
writeFileSync(
  out,
  `widget-call.js contains the following software.\n\n${sections.join(`\n\n${"-".repeat(80)}\n\n`)}\n`,
);
console.log(`${out}: ${sections.length} packages`);
