import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
execFileSync(process.execPath, ["node_modules/typescript/bin/tsc"], {
  stdio: "inherit",
});
// Inline the public, dependency-free entry to keep the React tarball standalone.
const entry = new URL(import.meta.resolve("@takeflow/models/capabilities"));
copyFileSync(entry, "dist/video-capabilities.js");
copyFileSync(new URL("capabilities.d.ts", entry), "dist/video-capabilities.d.ts");
copyFileSync("../../LICENSE", "LICENSE");
copyFileSync("src/styles.d.ts", "dist/styles.d.ts");
const read = (f) => readFileSync(f, "utf8");
const css = read("node_modules/@xyflow/react/dist/style.css").replaceAll(
  "dashdraw",
  "tf-dashdraw",
);
const styles = "@scope (.tf-sdk) {\n" + css + "\n}\n" + read("src/styles.css");
writeFileSync("dist/styles.css", styles);
writeFileSync("dist/styles.js", "export default " + JSON.stringify(styles));
const { metafile } = await build({
  entryPoints: ["dist/elements.js"],
  outfile: "dist/elements.js",
  allowOverwrite: true,
  metafile: true,
  bundle: true,
  minify: true,
  format: "iife",
  define: { "process.env.NODE_ENV": '"production"' },
});
console.log(metafile.outputs["dist/elements.js"].bytes, "bytes standalone");

const notices = new Map();
for (const path of Object.keys(metafile.inputs)) {
  if (!path.includes("node_modules/")) continue;
  let dir = dirname(resolve(path));
  while (dir !== dirname(dir)) {
    if (existsSync(dir + "/package.json")) {
      const pkg = JSON.parse(read(dir + "/package.json"));
      if (pkg.name) {
        const file = readdirSync(dir).find((n) =>
          /^licen[cs]e(\.md|\.txt)?$/i.test(n),
        );
        if (!file) throw Error("License missing " + dir);
        notices.set(pkg.name + " " + pkg.version, read(dir + "/" + file));
        break;
      }
    }
    dir = dirname(dir);
  }
}
writeFileSync(
  "dist/THIRD-PARTY.txt",
  [...notices]
    .sort()
    .map(([name, body]) => name + "\n" + body)
    .join("\n\n"),
);
