import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
const cwd = mkdtempSync(join(tmpdir(), "takeflow-models-"));
try {
  const args = [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-fund",
    "--no-audit",
    resolve(process.cwd(), "apps/web/public/sdk/takeflow-models.tgz"),
  ];
  if (process.platform === "win32")
    execFileSync(
      process.execPath,
      [
        join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js"),
        ...args,
      ],
      { cwd },
    );
  else execFileSync("npm", args, { cwd });
  const source = `import {resolveVideoSpec,videoConstraintError,rulesFor} from "@takeflow/models";
 import {videoCapabilities} from "@takeflow/models/capabilities";
 const spec=resolveVideoSpec({channel:"token75",id:"sd-2.0-720-900"});
 if(rulesFor(spec,"720p").durations[0]!==15||!videoConstraintError(spec,{duration:5})||videoCapabilities("sd-2.5-novideo").modes.some(m=>m.supportsVideoReference))throw Error("Unexpected constraints");`;
  writeFileSync(join(cwd, "host.mts"), source);
  execFileSync(
    process.execPath,
    [
      resolve("packages/models/node_modules/typescript/bin/tsc"),
      "--strict",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "host.mts",
    ],
    { cwd },
  );
  execFileSync(process.execPath, ["host.mjs"], { cwd });
  console.log(
    "Standalone @takeflow/models tarball passed offline install, typecheck and runtime checks",
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
