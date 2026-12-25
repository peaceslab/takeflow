import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const names = new Set(paths);
const failures = [];
const read = name => readFileSync(name, "utf8");
const version = JSON.parse(read("package.json")).version;
if (JSON.parse(read("apps/web/package.json")).version !== version) failures.push("Web version mismatch");
for (const file of ["README.md", "README.en.md", "CHANGELOG.md"]) {
  if (!read(file).includes("v" + version)) failures.push(file + " missing version");
}
for (const file of paths) {
  if (/(^|\/)(node_modules|\.next|test-results|\.env(?:\..*)?|\.cursor|\.agents|参考不要上传)(\/|$)|\.(pem|key|log|takeflow|sqlite|zip)$/i.test(file)) {
    failures.push("Check private file: " + file);
  }
  if (!file.endsWith(".md") || file.startsWith("apps/")) continue;
  const body = read(file).replace(/```[\s\S]*?```/g, "");
  for (const match of body.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)) {
    const link = (match[1] || match[2]).split("#")[0];
    if (!link || /^(?:https?:|mailto:)/.test(link)) continue;
    const target = posix.join(posix.dirname(file), link);
    if (!names.has(target) && !paths.some(path => path.startsWith(target + "/"))) {
      failures.push(file + " has missing target " + target);
    }
  }
}
if (failures.length) throw new Error(failures.join("\n"));
console.log("v" + version + " · " + paths.length + " files · versions, local documentation links and file names checked");
