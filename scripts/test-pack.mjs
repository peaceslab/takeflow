import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import assert from "node:assert/strict";
const cwd = mkdtempSync(join(tmpdir(), "takeflow-consumer-"));
const win = process.platform === "win32";
const cli = join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
const npm = (args, dir = cwd) =>
  execFileSync(win ? process.execPath : "npm", win ? [cli, ...args] : args, {
    cwd: dir,

    encoding: "utf8",
  });
try {
  const [info] = JSON.parse(
    npm(
      ["pack", "--json", "--ignore-scripts", "--pack-destination", cwd],
      resolve("packages/react"),
    ),
  );
  console.log(info.filename, info.size, "bytes packed");
  for (const f of info.files)
    assert.match(
      f.path,
      /^(dist\/[\w.-]+\.(js|ts|css|txt)|LICENSE|package.json|README.md)$/,
    );
  writeFileSync(join(cwd, "package.json"), '{"private":true,"type":"module"}');
  if (process.argv[2])
    copyFileSync(resolve(process.argv[2]), join(cwd, info.filename));
  npm([
    "install",
    "--no-audit",
    "--no-fund",
    "--ignore-scripts",
    "./" + info.filename,
    "@types/react@19",
    "@types/react-dom@19",
    "react@19.2.8",
    "react-dom@19.2.8",
  ]);
  writeFileSync(
    join(cwd, "app.jsx"),
    readFileSync("examples/react-basic/app.jsx"),
  );
  writeFileSync(
    join(cwd, "consumer.tsx"),
    'import { TakeFlow, type TakeFlowConfig, createLocalAdapters } from "@takeflow/react";import {createLazyStorage} from "@takeflow/react/storage"; const legacy=createLocalAdapters("u","w"); const storage=createLazyStorage(async()=>legacy.storage!); const config: TakeFlowConfig = {adapters:createLocalAdapters("u","w",storage)}; export default function App(){return <TakeFlow config={config}/>}',
  );
  execFileSync(
    process.execPath,
    [
      resolve("packages/react/node_modules/typescript/bin/tsc"),
      "--strict",
      "--jsx",
      "react-jsx",
      "--module",
      "esnext",
      "--moduleResolution",
      "bundler",
      "--noEmit",
      "--target",
      "es2022",
      "consumer.tsx",
    ],
    { cwd, stdio: "inherit" },
  );
  const { outputFiles, metafile } = await build({
    absWorkingDir: cwd,
    entryPoints: ["app.jsx"],
    bundle: true,
    jsx: "automatic",
    metafile: true,
    write: false,
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(
    !Object.keys(metafile.inputs).some((x) => x.includes("packages/react/src")),
  );
  console.log(outputFiles[0].contents.length, "bytes minified with peers");
  const browser = await chromium.launch({
    channel: process.env.PW_CHANNEL || undefined,
  });
  try {
    const page = await browser.newPage();
    await page.route("http://localhost:3481/", (r) =>
      r.fulfill({ contentType: "text/html", body: '<div id="app"></div>' }),
    );
    await page.goto("http://localhost:3481/");
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.getByText("新建画布", { exact: false }).click({ timeout: 7000 });
    await page.getByText("添加节点", { exact: false }).click({ timeout: 7000 });
    await page.locator(".tf-node textarea").waitFor({ timeout: 7000 });
  } finally {
    await browser.close();
  }
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
