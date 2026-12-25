import { readFileSync, writeFileSync } from "node:fs";

const publicDir = new URL("../apps/web/public/", import.meta.url);
const logo = readFileSync(new URL("takeflow-logo.svg", publicDir), "utf8").trim().replaceAll("\r\n", "\n");
const iconFile = new URL("takeflow-icon.svg", publicDir);
const icon = logo
  .replace(/^(<svg\b[^>]*>)/, '$1\n<rect width="640" height="640" rx="147" fill="#000"/>\n<g transform="translate(20 20) scale(.9375)">')
  .replace("</svg>", "</g>\n</svg>\n");

if (process.argv.includes("--check")) {
  if (readFileSync(iconFile, "utf8").replaceAll("\r\n", "\n") !== icon) throw new Error("Run pnpm brand");
} else {
  writeFileSync(iconFile, icon);
}
