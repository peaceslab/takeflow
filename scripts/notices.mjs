import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const json = path => JSON.parse(readFileSync(path, "utf8"));
const rows = [];
for (const dir of [root, join(root, "apps/web")]) {
  const pkg = json(join(dir, "package.json"));
  for (const section of ["dependencies", "devDependencies"]) {
    for (const name of Object.keys(pkg[section] || {}).sort()) {
      if (name.startsWith("@takeflow/")) continue;
      const dep = json(join(dir, "node_modules", name, "package.json"));
      if (!dep.license) throw new Error("Missing license metadata for " + name);
      const url = "https://www.npmjs.com/package/" + name + "/v/" + dep.version;
      rows.push("| [" + name + "](" + url + ") | " + dep.version + " | " + dep.license + " | " +
        (section === "dependencies" ? "运行" : "开发 / 测试") + " |");
    }
  }
}
const output = [
  "# 第三方直接依赖", "",
  "按已安装依赖的 package.json 生成。更新锁文件后执行 `pnpm notices`。",
  "表中仅列直接依赖，不含传递依赖、外部服务和用户导入内容。分发构建产物前须另行核对实际包含的代码及其完整许可和版权声明。", "",
  "| 包 | 版本 | 许可证标识 | 用途 |", "| --- | --- | --- | --- |", ...rows, "",
].join("\n");
const file = join(root, "docs/third-party.md");
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== output) throw new Error("Run pnpm notices");
} else writeFileSync(file, output);
console.log(rows.length + " direct dependencies");
