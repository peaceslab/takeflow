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
const read = (name) => readFileSync(name, "utf8");
const copy = (source, target = source) => {
  const path = join(root, target);
  mkdirSync(dirname(path), { recursive: true });
  copyFileSync(source, path);
};
const staging = mkdtempSync(join(tmpdir(), "takeflow-sdk-"));
try {
  execFileSync(process.execPath, [
    process.env.npm_execpath,
    "--filter",
    "@takeflow/react",
    "pack",
    "--pack-destination",
    staging,
  ]);
  const { version } = JSON.parse(read("packages/react/package.json"));
  copy(
    join(staging, "takeflow-react-" + version + ".tgz"),
    "takeflow-react.tgz",
  );
} finally {
  rmSync(staging, { recursive: true, force: true });
}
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
