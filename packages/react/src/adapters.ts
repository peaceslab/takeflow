import type {
  TakeFlowAdapters,
  TakeFlowDocument as Doc,
  Asset,
  Query,
  Collection,
  Subject,
  StorageAdapter,
  StorageEntry,
} from "./contracts.js";
import { check, validId, TakeFlowError, validateProject } from "./document.js";
export function createLocalAdapters(
  user = "local",
  workspace = "default",
  storage?: StorageAdapter,
): TakeFlowAdapters {
  const database = "takeflow-sdk:" + JSON.stringify([user, workspace]);
  function transaction<T>(
    run: (
      store: IDBObjectStore,
      done: (value: T) => void,
      fail: (code: string) => void,
    ) => void,
  ) {
    return new Promise<T>((resolve, reject) => {
      const req = indexedDB.open(database, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("records");
      req.onerror = () => reject(new TakeFlowError("STORAGE"));
      req.onsuccess = () => {
        const db = req.result,
          tx = db.transaction("records", "readwrite");
        let result: T;
        tx.oncomplete = () => {
          db.close();
          resolve(result);
        };
        tx.onabort = () => {
          db.close();
          reject(new TakeFlowError("STORAGE"));
        };
        run(
          tx.objectStore("records"),
          (v) => (result = v),
          (code) => {
            reject(new TakeFlowError(code));
            tx.abort();
          },
        );
      };
    });
  }
  function get<T>(key: string) {
    return transaction<T>((s, done, fail) => {
      const r = s.get(key);
      r.onsuccess = () =>
        r.result == null ? fail("NOT_FOUND") : done(r.result);
    });
  }
  function put(key: string, value: unknown) {
    return transaction<void>((s, done) => {
      s.put(value, key);
      done();
    });
  }
  function all<T>(prefix: string) {
    return transaction<T[]>((s, done) => {
      const r = s.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      r.onsuccess = () => done(r.result);
    });
  }
  function allKeys(prefix: string) {
    return transaction<IDBValidKey[]>((s, done) => {
      const r = s.getAllKeys(IDBKeyRange.bound(prefix, prefix + "\uffff"));
      r.onsuccess = () => done(r.result);
    });
  }
  function remove(key: string) {
    return transaction<void>((s, done) => {
      s.delete(key);
      done();
    });
  }
  function commit(id: string, revision: number, doc?: Doc) {
    return transaction<number>((s, done, fail) => {
      const key = "project:" + id,
        r = s.get(key);
      r.onsuccess = () => {
        if ((r.result?.revision ?? 0) !== revision) return fail("CONFLICT");
        if (doc) {
          s.put({ ...doc, revision: revision + 1 }, key);
          s.put(
            { id, name: doc.name, revision: revision + 1 },
            "summary:" + id,
          );
        } else {
          s.delete(key);
          s.delete("summary:" + id);
        }
        done(revision + 1);
      };
    });
  }
  function collection<T extends Asset>(prefix: string) {
    const listeners = new Set<() => void>();
    return {
      async list(q: Query = {}) {
        const rows = (await all<T>(prefix)).filter(
          (a) =>
            (!q.kind || a.kind === q.kind) && a.name.includes(q.search ?? ""),
        );
        const start = Number(q.cursor ?? 0),
          end = start + (q.limit ?? 100);
        return {
          items: rows.slice(start, end),
          cursor: end < rows.length ? String(end) : undefined,
        };
      },
      async save(a: T) {
        await put(prefix + a.id, a);
        listeners.forEach((fn) => fn());
      },
      subscribe(fn: () => void) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
  }
  const files: StorageAdapter = storage ?? {
    put: (id: string, blob: Blob, options) =>
      put("file:" + id, options?.contentType ? new Blob([blob], { type: options.contentType }) : blob),
    get: (id: string) => get<Blob>("file:" + id),
    async delete(id: string) {
      await remove("file:" + id);
    },
    async head(id: string) {
      const blob = await get<Blob>("file:" + id).catch(() => null);
      return blob ? { id, size: blob.size } : null;
    },
    async list(prefix = "") {
      const keys = await allKeys("file:" + prefix);
      const entries = await Promise.all(
        keys.map(async (key) => {
          const blob = await get<Blob>(String(key)).catch(() => null);
          return blob ? { id: String(key).slice("file:".length), size: blob.size } : null;
        }),
      );
      return entries.filter((item): item is StorageEntry => item !== null);
    },
    capabilities: { publicUrl: true, signedUrl: false, listable: true, persistent: false },
  };
  const assets = collection<Asset>("asset:");
  return {
    projects: {
      listProjects: () => all("summary:"),
      loadProject: (id) => get("project:" + id),
      saveProject: (d) => {
        validateProject(d);
        return commit(d.id, d.revision, d);
      },
      async deleteProject(id, revision) {
        await commit(id, revision);
      },
    },
    storage: files,
    assets: {
      ...assets,
      resolve: (id) => files.get(id),
      async upload(file, progress) {
        progress?.(0);
        const id =
          file.size < 32 * 1024 * 1024
            ? Array.from(
                new Uint8Array(
                  await crypto.subtle.digest(
                    "SHA-256",
                    await file.arrayBuffer(),
                  ),
                ),
                (b) => b.toString(16).padStart(2, "0"),
              ).join("")
            : crypto.randomUUID();
        const a = { id, name: file.name, kind: file.type.split("/")[0] };
        await files.put(id, file);
        await assets.save(a);
        progress?.(100);
        return a;
      },
    },
    subjects: collection<Subject>("subject:"),
  };
}
export function createHttpAdapter({
  baseUrl,
  getAccessToken,
}: {
  baseUrl: string;
  getAccessToken?: () => Promise<string>;
}): TakeFlowAdapters {
  async function send<T>(
    path: string,
    method = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const token = await getAccessToken?.(),
      file = body instanceof FormData;
    const r = await fetch(baseUrl.replace(/\/$/, "") + path, {
      method,
      redirect: "error",
      signal,
      headers: {
        ...headers,
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(body && !file ? { "Content-Type": "application/json" } : {}),
      },
      body: file ? body : JSON.stringify(body),
    });
    if (!r.ok)
      throw new TakeFlowError(
        [409, 412].includes(r.status) ? "CONFLICT" : "HTTP_" + r.status,
      );
    return r.status === 204 ? (undefined as T) : await r.json();
  }
  function path(id: string) {
    check(validId(id), "INVALID_ID");
    return "/projects/" + id;
  }
  function list<T>(resource: string): Collection<T>["list"] {
    return (q = {}) =>
      send(
        resource +
          "?" +
          new URLSearchParams(
            Object.entries(q).map(([k, v]) => [k, String(v)]),
          ),
      );
  }
  const match = (revision: number) => ({ "If-Match": '"' + revision + '"' });
  const task = (ref: {
    idempotencyKey: string;
    providerId: string;
    taskId?: string;
  }) =>
    "/tasks?" +
    new URLSearchParams({
      key: ref.idempotencyKey,
      provider: ref.providerId,
      ...(ref.taskId ? { id: ref.taskId } : {}),
    });
  return {
    models: { list: () => send("/models") },
    generation: {
      submit: (req, signal) =>
        send(
          "/tasks",
          "POST",
          req,
          { "Idempotency-Key": req.idempotencyKey },
          signal,
        ),
      getTask: (ref, signal) => send(task(ref), "GET", undefined, {}, signal),
      cancel: (ref) => send(task(ref), "DELETE"),
    },
    projects: {
      listProjects: () => send("/projects"),
      loadProject: (id) => send(path(id)),
      saveProject: (d) => send(path(d.id), "PUT", d, match(d.revision)),
      deleteProject: (id, revision) =>
        send(path(id), "DELETE", undefined, match(revision)),
    },
    assets: {
      list: list("/assets"),
      resolve: (id, thumbnail) =>
        send(
          "/assets/resolve?" +
            new URLSearchParams({ id, thumbnail: String(!!thumbnail) }),
        ),
      upload: (file) => {
        const form = new FormData();
        form.append("file", file);
        return send("/assets", "POST", form);
      },
      save: (a) => send("/assets", "PUT", a),
    },
    subjects: {
      list: list("/subjects"),
      save: (s) => send("/subjects", "PUT", s),
    },
    prompts: { list: list("/prompts") },
  };
}
