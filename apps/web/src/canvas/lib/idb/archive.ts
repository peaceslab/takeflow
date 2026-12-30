import { readPrivateObject } from "../api/storage-backend";
import { z } from "zod";
import { openDb, type FlowSnapshot } from "./browser-flow-store";

const stores = ["snapshot", "blobs", "workflow-snippets"];
const row = z.object({ id: z.string().min(1) }).passthrough();
const manifest = z.object({
  format: z.literal("takeflow/1"),
  snapshot: z.object({
    projects: row.extend({ name: z.string() }).array(),
    folders: row.array(),
    nodes: row.extend({ project_id: z.string(), type: z.string(), position_x: z.number(), position_y: z.number() }).array(),
    edges: row.extend({ project_id: z.string(), source_node_id: z.string(), target_node_id: z.string() }).array(),
    subjects: row.array(),
    assets: row.array(),
    files: z.object({ token: z.string().uuid() }).passthrough().array(),
  }),
  snippets: row.array(),
  media: z.object({ token: z.string().uuid(), size: z.number().int().nonnegative(), type: z.string() }).array(),
});
type Manifest = z.infer<typeof manifest>;
const request = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

const maxHeader = 64 * 1024 * 1024;
const empty: FlowSnapshot = { projects: [], folders: [], nodes: [], edges: [], files: [], assets: [], subjects: [] };

// A length-prefixed JSON manifest followed by raw blobs avoids base64 copies of videos.
export async function exportCanvasLibrary() {
  const db = await openDb();
  const tx = db.transaction(stores);
  const blobs = tx.objectStore("blobs");
  const [snapshot, snippets, keys, values] = await Promise.all([
    request(tx.objectStore("snapshot").get("main")),
    request(tx.objectStore("workflow-snippets").getAll()),
    request(blobs.getAllKeys()), request(blobs.getAll()),
  ]);
  // File reservations may outlive deleted nodes. Do not include orphaned media.
  const library: FlowSnapshot = { ...empty, ...snapshot };
  const references = JSON.stringify([{ ...library, files: [] }, snippets]);
  const tokens = new Set(references.match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}/gi) ?? []);
  library.files = library.files.filter(file => tokens.has(String(file.token)));
  const files = new Map(keys.map((key, i) => [key, values[i] as Blob | { s3Url: string }]));
  const parts: Blob[] = [];
  const media = [];
  for (const { token } of library.files) {
    const entry = files.get(String(token));
    const blob = entry && "s3Url" in entry ? await (await readPrivateObject(entry.s3Url)).blob() : entry;
    if (!blob) throw new Error("本机媒体文件缺失，请等待上传完成后再备份");
    parts.push(blob);
    media.push({ token, size: blob.size, type: blob.type });
  }
  const data = manifest.parse({ format: "takeflow/1", snapshot: library, snippets, media });
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (bytes.length > maxHeader) throw new Error("项目描述超过 64 MB，暂时无法导出");
  const prefix = new DataView(new ArrayBuffer(4));
  prefix.setUint32(0, bytes.length);
  return new Blob([prefix, bytes, ...parts], { type: "application/octet-stream" });
}

export async function inspectArchive(file: File) {
  if (file.size < 4) throw new Error("文件不完整");
  const size = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0);
  if (size > maxHeader || size + 4 > file.size) throw new Error("无法识别备份格式");
  const result = manifest.safeParse(JSON.parse(await file.slice(4, size + 4).text()));
  if (!result.success) throw new Error("备份格式不兼容或内容不完整");
  const data = result.data;
  const ids = new Set(data.snapshot.projects.map(p => p.id));
  if (data.snapshot.nodes.some(n => !ids.has(n.project_id)) || data.snapshot.edges.some(e => !ids.has(e.project_id))) {
    throw new Error("备份中缺少关联项目");
  }
  const tokens = new Set(data.media.map(item => item.token));
  if (tokens.size !== data.media.length || tokens.size !== data.snapshot.files.length ||
      data.snapshot.files.some(item => !tokens.has(item.token))) {
    throw new Error("备份中的文件记录与媒体清单不符");
  }
  let offset = size + 4;
  const blobs = data.media.map(item => {
    const start = offset;
    offset += item.size;
    return file.slice(start, offset, item.type);
  });
  if (offset !== file.size) throw new Error("媒体长度与清单不符");
  return { data, blobs };
}

export async function restoreCanvasLibrary({ data, blobs }: { data: Manifest; blobs: Blob[] }) {
  const db = await openDb();
  const tx = db.transaction(stores, "readwrite");
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("恢复已取消"));
  });
  try {
    const store = tx.objectStore("snapshot");
    const current: FlowSnapshot = { ...empty, ...await request(store.get("main")) };
    // Reject collisions instead of rewriting IDs embedded in rich text or media URLs.
    for (const key of Object.keys(empty) as Array<keyof FlowSnapshot>) {
      const id = key === "files" ? "token" : "id";
      const seen = new Set(current[key].map(row => row[id]));
      for (const row of data.snapshot[key] as Record<string, unknown>[]) {
        if (seen.has(row[id])) throw new Error("存在重复项目或素材。请使用空白浏览器配置恢复，原数据未修改。");
        seen.add(row[id]);
        current[key].push(row);
      }
    }
    store.put(current, "main");
    data.media.forEach((item, i) => tx.objectStore("blobs").add(blobs[i], item.token));
    data.snippets.forEach(item => tx.objectStore("workflow-snippets").add(item, item.id));
    await done;
  } catch (error) {
    try { tx.abort(); } catch { /* already finished */ }
    await done.catch(() => undefined);
    throw error;
  }
}
