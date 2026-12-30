import { createHash } from "node:crypto";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

// Only publish the allowlisted SDK artifacts and documentation, never a workspace directory.
const root = resolve("apps/web/public/sdk");
await build({
  entryPoints: ["apps/web/src/canvas/lib/api/storage-backend.ts"],
  tsconfig: "apps/web/tsconfig.json",
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "TakeFlowStorage",
  outfile: join(root, "storage-worker.js"),
});
const read = (name) => readFileSync(name, "utf8");
const copy = (source, target = source) => {
  const path = join(root, target);
  mkdirSync(dirname(path), { recursive: true });
  copyFileSync(source, path);
};
const staging = mkdtempSync(join(tmpdir(), "takeflow-sdk-"));
try {
  for (const name of ["react","models"]) {
    execFileSync(process.execPath,[process.env.npm_execpath,"--filter","@takeflow/"+name,"pack","--pack-destination",staging]);
    const {version}=JSON.parse(read("packages/"+name+"/package.json"));
    copy(join(staging,"takeflow-"+name+"-"+version+".tgz"),"takeflow-"+name+".tgz");
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}
copy("examples/vanilla-embed/demo.html", "demo.html");
for (const name of ["elements.js", "THIRD-PARTY.txt"])
  copy("packages/react/dist/" + name, name);
for (const name of [
  "LICENSE",
  "docs/architecture-upgrade.md",
  "docs/openapi/takeflow-host.yaml",
])
  copy(name);
const guides = readdirSync("docs/integration")
  .filter((name) => name.endsWith(".md"))
  .map((name) => "docs/integration/" + name);
const examples = [
  "react-basic/app.jsx",
  "custom-platform/app.jsx",
  "custom-platform/host.js",
  "nextjs-integration/app/[[...path]]/page.jsx",
  "vanilla-embed/app.jsx",
].map((name) => "examples/" + name);
for (const name of [...guides, ...examples]) copy(name);
writeFileSync(
  "apps/web/public/llms.txt",
  read("llms.txt")
    .replaceAll("](docs/", "](/sdk/docs/")
    .replaceAll("](examples/", "](/sdk/examples/") +
    "\n- [Full offline guide](/sdk/llms-full.txt)\n",
);
writeFileSync(
  join(root, "llms-full.txt"),
  [
    "# TakeFlow SDK offline integration kit",
    "Install the supplied takeflow-react.tgz locally. Never send credentials to the coding assistant.",
    ...guides,
    ...examples,
    "docs/openapi/takeflow-host.yaml",
    "docs/architecture-upgrade.md",
  ]
    .map((name, i) => (i < 2 ? name : "## " + name + "\n\n" + read(name)))
    .join("\n\n"),
);

const manifest = {
  name: "@takeflow/react",
  version: JSON.parse(read("packages/react/package.json")).version,
  channel:
    JSON.parse(read("packages/react/package.json"))
      .version.split("-")[1]
      ?.split(".")[0] ?? "latest",
  models: {name:"@takeflow/models",version:JSON.parse(read("packages/models/package.json")).version,guide:"docs/integration/video-specs.md"},
  guide: "docs/integration/AI-INTEGRATION.md",
  openapi: "docs/openapi/takeflow-host.yaml",
  sha256: Object.fromEntries(
    [
      "demo.html",
      "docs/architecture-upgrade.md",
      "takeflow-react.tgz",
      "takeflow-models.tgz",
      "elements.js",
      "llms-full.txt",
      "THIRD-PARTY.txt",
      "LICENSE",
      "docs/openapi/takeflow-host.yaml",
      ...guides,
      ...examples,
    ].map((name) => [
      name,
      createHash("sha256")
        .update(readFileSync(join(root, name)))
        .digest("hex"),
    ]),
  ),
};
writeFileSync(
  join(root, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
