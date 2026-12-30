import { createRequire } from "node:module";
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("./", import.meta.url));
export async function bundle(name) {
  const dir = root + name;
  mkdirSync(dir + "/dist", { recursive: true });
  copyFileSync(dir + "/index.html", dir + "/dist/index.html");
  if (name === "vanilla-embed")
    copyFileSync(
      createRequire(dir + "/package.json").resolve(
        "@takeflow/react/elements.js",
      ),
      dir + "/dist/elements.js",
    );
  await build({
    entryPoints: [dir + "/app.jsx"],
    jsx: "automatic",
    bundle: true,
    format: "esm",
    outfile: dir + "/dist/app.js",
    define: {
      "process.env.NODE_ENV":
        name === "react-basic" ? '"development"' : '"production"',
    },
    minify: true,
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  await bundle(process.argv[2]);
