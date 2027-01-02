import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, link, rename, readdir, stat, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PublicGenerationJob } from "./generation-jobs";

// The dev server, production server and test workers may use separate stores.
const JOB_DIR = process.env.TAKEFLOW_JOB_DIR || path.join(os.homedir(), ".takeflow", "jobs");
const legacy = process.env.TAKEFLOW_JOB_DIR ? undefined : path.join(os.tmpdir(), "takeflow-generation-jobs");
export const JOB_TTL = 24 * 60 * 60 * 1000;
export function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function jobPath(id: string) {
  return path.join(JOB_DIR, digest(id) + ".json");
}

let nextCleanup = 0;
async function cleanup() {
  if (Date.now() < nextCleanup) return;
  nextCleanup = Date.now() + 3600000;
  for (const name of await readdir(JOB_DIR)) {
    if (!/^[a-f0-9]{64}\.(json|claim)$/.test(name)) continue;
    const file = path.join(JOB_DIR, name);
    try {
      if (Date.now() - (await stat(file)).mtimeMs > JOB_TTL) await unlink(file);
    } catch { /* another worker removed it */ }
  }
}

// A durable reservation precedes the first upstream call, even across workers.
export async function reserveJob(id: string, fingerprint: string) {
  await mkdir(JOB_DIR, { recursive: true, mode: 0o700 });
  void cleanup().catch(() => undefined);
  const file = path.join(JOB_DIR, digest(id) + ".claim");
  if (legacy) {
    const old = await readRecent(path.join(legacy, digest(id) + ".claim"));
    if (old !== null) return old === fingerprint ? "existing" : "conflict";
  }
  const tmp = file + "." + randomUUID();
  try {
    await writeFile(tmp, fingerprint, { flag: "wx", mode: 0o600 });
    await link(tmp, file);
    return "new";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const saved = await readFile(file, "utf8");
    return saved === fingerprint ? "existing" : "conflict";
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
}

export async function persistGenerationJob(job: PublicGenerationJob) {
  const file = jobPath(job.id);
  const tmp = file + "." + randomUUID();
  try {
    await writeFile(tmp, JSON.stringify(job), { mode: 0o600 });
    await rename(tmp, file);
  } finally {
    await unlink(tmp).catch(() => undefined);
  }
}

async function readRecent(file: string) {
  try {
    if (Date.now() - (await stat(file)).mtimeMs > JOB_TTL) return null;
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function loadGenerationJob(id: string): Promise<PublicGenerationJob | null> {
  const raw = await readRecent(jobPath(id)) ??
    (legacy ? await readRecent(path.join(legacy, digest(id) + ".json")) : null);
  if (!raw) return null;
  const item = JSON.parse(raw);
  return item?.id === id && ["processing", "completed", "failed"].includes(item.status) ? item : null;
}
