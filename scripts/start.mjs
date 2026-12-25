import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const win = process.platform === "win32";
const address = "http://127.0.0.1:3000";
const [major, minor] = process.versions.node.split(".").map(Number);
function fail(message) {
  console.error(message);
  process.exit(1);
}
if (major < 22 || (major === 22 && minor < 22)) fail("请安装 Node.js 22.22 或更高版本。");
const runner = ["pnpm", "corepack pnpm"].find(command => {
  const check = spawnSync(command + " --version", { shell: true, encoding: "utf8", timeout: 30000 });
  return check.status === 0 && /^10\./m.test(check.stdout);
});
if (!runner) fail("请先安装 pnpm 10，运行 npm install -g pnpm@10.33.2");
if (process.argv.includes("--check")) {
  console.log("Node " + process.versions.node + " / " + runner + " 10 OK");
  process.exit(0);
}
const probe = createServer();
probe.on("error", () => fail("无法监听 3000 端口。请检查已有进程或访问 " + address));
await new Promise(resolve => probe.listen(3000, "127.0.0.1", () => probe.close(resolve)));
const install = spawnSync(runner + " install --frozen-lockfile", { shell: true, stdio: "inherit" });
if (install.status !== 0) fail("依赖安装失败，请检查网络及上方错误。");
console.log(address + "  按 Ctrl+C 停止服务");
const child = spawn(runner + " dev", { shell: true, stdio: "inherit" });
child.on("exit", code => process.exit(code ?? 1));
for (let i = 0; i < 90; i++) {
  await wait(1000);
  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(5000) });
    if (!response.ok || !(await response.text()).includes("TakeFlow")) continue;
    const [program, ...args] = win ? ["cmd.exe", "/c", "start", "", address]
      : [process.platform === "darwin" ? "open" : "xdg-open", address];
    spawn(program, args, { stdio: "ignore" }).on("error", () => console.log(address));
    break;
  } catch {
    // First compilation may still be running.
  }
}
