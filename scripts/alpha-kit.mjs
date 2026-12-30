import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const sdk = resolve("apps/web/public/sdk");
const manifest = JSON.parse(readFileSync(join(sdk, "manifest.json"), "utf8"));
const pkg = JSON.parse(readFileSync("packages/react/package.json", "utf8"));
assert.equal(manifest.version, pkg.version);
assert.equal(manifest.name, pkg.name);
assert.match(pkg.version, /^\d+\.\d+\.\d+-alpha\.\d+$/);
const sha256 = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const files = Object.keys(manifest.sha256);
for (const name of files) {
  assert.match(name, /^(?:[a-zA-Z0-9_.\[\]-]+\/)*[a-zA-Z0-9_.\[\]-]+$/);
  assert(!name.split("/").includes(".."));
  assert.equal(sha256(join(sdk, name)), manifest.sha256[name], name);
}
const folder = resolve("dist", pkg.version);
mkdirSync(folder, { recursive: true });
const standalone = "takeflow-react-" + pkg.version + ".tgz";
const models="takeflow-models-"+manifest.models.version+".tgz";
copyFileSync(join(sdk,"takeflow-models.tgz"),join(folder,models));
const kit = "takeflow-kit-" + pkg.version + ".tar.gz";
copyFileSync(join(sdk, "takeflow-react.tgz"), join(folder, standalone));
copyFileSync(join(sdk, "manifest.json"), join(folder, "manifest.json"));
execFileSync("tar", [
  "-czf",
  join(folder, kit),
  "-C",
  sdk,
  "manifest.json",
  ...files,
]);
const contents = execFileSync("tar", ["-tzf", join(folder, kit)], {
  encoding: "utf8",
})
  .trim()
  .split(/\r?\n/);
assert.deepEqual(contents.sort(), ["manifest.json", ...files].sort());
const sums =
  [standalone, models, kit, "manifest.json"]
    .map((name) => sha256(join(folder, name)) + "  " + name)
    .join("\n") + "\n";
writeFileSync(join(folder, "SHA256SUMS.txt"), sums);
console.log(folder, sums);
