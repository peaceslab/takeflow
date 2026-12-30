import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const dist = "packages/react/dist/";
const read = (f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n");
const manifest = JSON.parse(read("packages/react/package.json"));
const snapshot = [
  "// @takeflow/react public API",
  JSON.stringify(manifest.exports),
  ...readdirSync(dist)
    .filter((f) => f.endsWith(".d.ts"))
    .sort()
    .map((f) => "// " + f + "\n" + read(dist + f)),
].join("\n");
const file = "tests/sdk.api.txt";
if (process.argv.includes("--update")) writeFileSync(file, snapshot);
else
  assert.equal(
    snapshot,
    read(file),
    "Public types changed. Review the API diff and migration guide before updating.",
  );
const modelsPkg = JSON.parse(read("packages/models/package.json"));
const modelsDist = "packages/models/dist/";
const modelsApi = [
  JSON.stringify(modelsPkg.exports),
  ...["index", "family", "limits", "resolve", "capabilities"].map(
    (name) => "// " + name + "\n" + read(modelsDist + name + ".d.ts"),
  ),
].join("\n");
if (process.argv.includes("--update"))
  writeFileSync("tests/models.api.txt", modelsApi);
else
  assert.equal(
    modelsApi,
    read("tests/models.api.txt"),
    "Review models API changes before updating the snapshot",
  );
const spec = require("yaml").parse(read("docs/openapi/takeflow-host.yaml"));
assert.equal(spec.openapi, "3.1.0");
for (const path of [
  "/models",
  "/tasks",
  "/assets",
  "/assets/resolve",
  "/projects",
  "/projects/{id}",
  "/subjects",
  "/prompts",
])
  assert(spec.paths[path]);
for (const file of readdirSync("packages/react/src"))
  assert.doesNotMatch(
    read("packages/react/src/" + file),
    /apps\/web|@canvas\/|from ["']next\//,
  );
console.log("Public API, boundaries and host paths checked");
