// Run after pnpm build. Both the upstream and the application bind only to loopback.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const dir = await mkdtemp(join(tmpdir(), "takeflow-restart-"));
const host = "127.0.0.1";
const calls = [];
const mock = createServer((req, res) => {
  req.resume();
  calls.push(req.method + " " + req.url);
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify(
      req.method === "POST"
        ? { id: "receipt", status: "queued" }
        : { status: "completed", url: "https://example.invalid/mock.wav" },
    ),
  );
});
async function until(check) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (await check()) return;
    await sleep(100);
  }
  throw Error("Timed out waiting for server or receipt");
}

async function withServer(run) {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      host,
      "-p",
      String(port),
    ],
    {
      cwd: "apps/web",
      stdio: "inherit",
      env: {
        ...process.env,
        TAKEFLOW_JOB_DIR: dir,
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  const exited = once(child, "exit");
  const base = "http://" + host + ":" + port + "/api/generate/";
  try {
    await until(async () => {
      if (child.exitCode !== null) throw Error("Next server exited");
      return fetch(base + "jobs", { signal: AbortSignal.timeout(2500) }).then(
        (r) => r.status === 400,
        () => false,
      );
    });
    await run(base);
  } finally {
    child.kill("SIGKILL");
    await exited;
  }
}

try {
  mock.listen(0, host);
  await once(mock, "listening");
  const jobId = randomUUID();
  const auth = {
    protocol: "token75-audio",
    baseUrl: "http://" + host + ":" + mock.address().port,
    apiKey: "mock",
  };
  const payload = {
    ...auth,
    jobId,
    voice: "mock",
    model: "seed-tts-3",
    input: "mock",
  };
  const post = async (url, data) => {
    const result = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    assert.equal(result.status, 200);
    return result.json();
  };
  const file = join(
    dir,
    createHash("sha256").update(jobId).digest("hex") + ".json",
  );
  await withServer(async (base) => {
    assert.equal((await post(base + "audio", payload)).detached, true);
    await until(
      async () =>
        JSON.parse(await readFile(file, "utf8").catch(() => "{}"))
          .upstreamTaskId === "receipt",
    );
  });
  await withServer(async (base) => {
    assert.equal((await post(base + "audio", payload)).detached, true);
    const job = await (await fetch(base + "jobs?id=" + jobId)).json();
    assert.equal(job.resume, true);
    assert.equal(job.upstreamTaskId, "receipt");
    const result = await post(base + "audio/query", {
      ...auth,
      taskId: job.upstreamTaskId,
    });
    assert.equal(result.status, "completed");
    assert.equal(result.audio, "https://example.invalid/mock.wav");
    assert.deepEqual(calls, [
      "POST /v1/audio/generations",
      "GET /v1/audio/generations/receipt",
    ]);
  });
  console.log("Restart recovery passed with one mock submission.");
} finally {
  mock.close();
  await rm(dir, { recursive: true, force: true });
}
