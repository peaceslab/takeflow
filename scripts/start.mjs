import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const win = process.platform === "win32";
function fail(message) {
  console.error(message);
  process.exit(1);
}

function getPort() {
  const portArgIdx = process.argv.findIndex(arg => arg === "-p" || arg === "--port");
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = Number(process.argv[portArgIdx + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
  }
  const portEq = process.argv.find(arg => arg.startsWith("--port="));
  if (portEq) {
    const parsed = Number(portEq.split("=")[1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort <= 65535) return envPort;
  return 8300;
}

async function findAvailablePort(startPort, host = "127.0.0.1") {
  let port = startPort;
  while (port <= 65535) {
    const isAvailable = await new Promise(resolve => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.listen(port, host, () => {
        server.close(() => resolve(true));
      });
    });
    if (isAvailable) return port;
    port++;
  }
  fail("未找到可用端口。");
}

const [major, minor] = process.versions.node.split(".").map(Number);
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

const initialPort = getPort();
const port = await findAvailablePort(initialPort);
if (port !== initialPort) {
  console.log(`提示：端口 ${initialPort} 已被占用，已自动分配空闲端口 ${port}`);
}
const address = `http://127.0.0.1:${port}`;

const install = spawnSync(runner + " install --frozen-lockfile", { shell: true, stdio: "inherit" });
if (install.status !== 0) fail("依赖安装失败，请检查网络及上方错误。");
console.log(address + "  按 Ctrl+C 停止服务");
const child = spawn(runner + " --filter web exec next dev -H 127.0.0.1 -p " + port, {
  shell: true,
  stdio: "inherit",
  env: { ...process.env, PORT: String(port) },
});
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
