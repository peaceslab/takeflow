import { readFileSync, writeFileSync } from "node:fs";
const [version, note] = process.argv.slice(2);
const file = "packages/react/package.json",
  log = "packages/react/CHANGELOG.md";
const pkg = JSON.parse(readFileSync(file, "utf8"));
if (
  !/^\d+\.\d+\.\d+(-(alpha|beta)\.\d+)?$/.test(version) ||
  !note ||
  version === pkg.version
)
  throw Error("Expected a new SemVer and release note");
pkg.version = version;
writeFileSync(
  log,
  "## " + version + "\n\n" + note + "\n\n" + readFileSync(log, "utf8"),
);
writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
