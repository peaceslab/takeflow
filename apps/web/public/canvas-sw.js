// 画布上传的文件存在 IndexedDB 里。<img>/<video> 的请求不经过 window.fetch，由这里从 IndexedDB 取出。
importScripts("/sdk/storage-worker.js");
const DB_NAME = "takeflow-canvas";
const DB_VERSION = 1;

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" && event.request.method !== "HEAD") return;
  const url = new URL(event.request.url);
  const match = url.pathname.match(/^\/api\/canvas\/local-files\/([^/]+)$/);
  if (url.origin !== self.location.origin || !match || match[1] === "reserve") return;
  event.respondWith(serveFile(match[1], event.request.headers.get("range"), event.request.method));
});

const STORES = ["snapshot", "blobs", "meta"];

// 库已在当前版本但缺表时，升一个版本让 onupgradeneeded 补建。
function openDbAt(version) {
  return new Promise((resolve, reject) => {
    const request = version ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (STORES.every((name) => db.objectStoreNames.contains(name))) {
        resolve(db);
        return;
      }
      const next = Math.max(db.version + 1, DB_VERSION);
      db.close();
      openDbAt(next).then(resolve, reject);
    };
    request.onerror = () => reject(request.error);
  });
}

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = openDbAt().then(
    (db) => {
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      return db;
    },
    (error) => {
      dbPromise = null;
      throw error;
    },
  );
  return dbPromise;
}

// <video>/<audio> 读时长、拖进度都会发 Range 请求；不回 206，大的 mp4（moov 在末尾）会加载失败。
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec((header || "").trim());
  if (!match || (!match[1] && !match[2])) return null;
  let start;
  let end;
  if (match[1]) {
    start = Number(match[1]);
    end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  } else {
    start = Math.max(size - Number(match[2]), 0);
    end = size - 1;
  }
  if (start > end || start >= size) return "invalid";
  return { start, end };
}

async function serveFile(token, rangeHeader, method) {
  try {
    const db = await openDb();
    const blob = await new Promise((resolve, reject) => {
      const tx = db.transaction("blobs");
      const req = tx.objectStore("blobs").get(token);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (typeof blob?.s3Url === "string") {
      const remote = await TakeFlowStorage.readPrivateObject(blob.s3Url, rangeHeader);
      const headers = new Headers({ "Cache-Control": "private, no-store", "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff" });
      for (const name of ["content-length", "content-range", "content-type"]) {
        if (remote.headers.has(name)) headers.set(name, remote.headers.get(name));
      }
      headers.set("Content-Disposition", "attachment");
      return new Response(method === "HEAD" ? null : remote.body, { status: remote.status, headers });
    }
    if (blob instanceof Blob) {
      const headers = {
        "Content-Type": blob.type || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
        "Accept-Ranges": "bytes",
      };
      if (method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { ...headers, "Content-Length": String(blob.size) },
        });
      }
      const range = rangeHeader ? parseRange(rangeHeader, blob.size) : null;
      if (range === "invalid") {
        return new Response(null, {
          status: 416,
          headers: { ...headers, "Content-Range": `bytes */${blob.size}` },
        });
      }
      if (range) {
        return new Response(blob.slice(range.start, range.end + 1, blob.type), {
          status: 206,
          headers: {
            ...headers,
            "Content-Range": `bytes ${range.start}-${range.end}/${blob.size}`,
            "Content-Length": String(range.end - range.start + 1),
          },
        });
      }
      return new Response(blob, {
        status: 200,
        headers: { ...headers, "Content-Length": String(blob.size) },
      });
    }
  } catch {
    // 读取失败时按文件不存在处理。
  }
  return new Response(null, { status: 404 });
}
