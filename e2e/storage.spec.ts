import { expect, test, type Page } from "@playwright/test";
import { build } from "esbuild";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Harness =
  typeof import("../apps/web/src/canvas/lib/idb/browser-flow-store") &
    typeof import("../apps/web/src/canvas/lib/idb/generation-history") &
    typeof import("../apps/web/src/lib/storage-settings") &
    typeof import("../apps/web/src/canvas/lib/idb/archive") &
    typeof import("../apps/web/src/canvas/lib/api/oss");
declare const storageTest: Harness;

// Inject only into an isolated Playwright context. No test routes in Studio.
async function attach(page: Page) {
  const result = await build({
    stdin: {
      contents: [
        "canvas/lib/idb/browser-flow-store",
        "canvas/lib/idb/generation-history",
        "lib/storage-settings",
        "canvas/lib/idb/archive",
        "canvas/lib/api/oss",
      ]
        .map((path) => 'export * from "./apps/web/src/' + path + '"')
        .join("\n"),
      resolveDir: process.cwd(),
    },
    tsconfig: "apps/web/tsconfig.json",
    bundle: true,
    write: false,
    globalName: "storageTest",
    format: "iife",
  });
  await page.addScriptTag({ content: result.outputFiles[0].text });
}

test("cache pruning keeps shared files, projects, tasks, subjects, and remote records", async ({
  page,
}) => {
  await page.goto("/integration");
  await attach(page);
  const result = await page.evaluate(async () => {
    const {
      openDb,
      txDone,
      requestOf,
      generatedCacheUsage,
      pruneGeneratedCache,
    } = storageTest;
    const db = await openDb();
    const tx = db.transaction(
      ["snapshot", "blobs", "generation-tasks", "workflow-snippets"],
      "readwrite",
    );
    const url = (id: string) => "/api/canvas/local-files/" + id;
    const tokens = [
      "free",
      "in-node",
      "shared",
      "subject",
      "task",
      "snippet",
      "in-project",
      "private",
      "manual",
      "by-id",
    ];
    const assets = tokens.map((id) => ({
      id: "asset-" + id,
      origin: id === "manual" ? "upload" : "generated",
      oss_url: url(id),
      file_size: 999,
      project_id: id === "in-project" ? "p" : null,
    }));
    for (const token of tokens)
      tx.objectStore("blobs").put(
        token === "private"
          ? { s3Url: "https://example.invalid/x" }
          : new Blob(["1234"]),
        token,
      );
    tx.objectStore("generation-tasks").put({ src: url("task") }, "t");
    tx.objectStore("workflow-snippets").put({ src: url("snippet") }, "s");
    tx.objectStore("snapshot").put(
      {
        projects: [{ id: "p" }],
        nodes: [{ data: { src: url("in-node"), assetId: "asset-by-id" } }],
        subjects: [{ src: url("subject") }],
        files: tokens.map((token) => ({ token })),
        assets: [
          ...assets,
          {
            id: "remote",
            origin: "generated",
            oss_url: "https://example.invalid/x",
            file_size: 888,
          },
          { id: "other", oss_url: url("shared") },
        ],
      },
      "main",
    );
    await txDone(tx);
    const usage = await generatedCacheUsage();
    const removed = await pruneGeneratedCache(0);
    const snapshot = await requestOf(
      db.transaction("snapshot").objectStore("snapshot").get("main"),
    );
    return {
      usage,
      removed,
      ids: snapshot.assets.map((a: { id: string }) => a.id),
      files: snapshot.files.length,
      keys: await requestOf(
        db.transaction("blobs").objectStore("blobs").getAllKeys(),
      ),
    };
  });
  expect(result.usage).toEqual({ bytes: 32, count: 8 });
  expect(result.removed).toEqual({ removed: 1, freedBytes: 4 });
  expect(result.ids).toHaveLength(11);
  expect(result.ids).toContain("remote");
  expect(result.keys).not.toContain("free");
  expect(result.keys).toHaveLength(9);
  expect(result.files).toBe(9);
});

test("private uploads survive reload, fallback, retry, service worker playback and offline backup", async ({
  page,
}) => {
  let fail = true,
    signedReads = 0;
  const server = createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "* , authorization");
    res.setHeader("Access-Control-Allow-Methods", "PUT,GET,OPTIONS");
    if (req.method === "OPTIONS") return res.end();
    if (req.method === "PUT") {
      req.resume();
      res.statusCode = fail ? 503 : 200;
      return res.end();
    }
    if (!req.url?.includes("X-Amz-Signature=")) {
      res.statusCode = 403;
      return res.end();
    }
    signedReads++;
    res.setHeader("Content-Type", "image/png");
    res.end("media");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await page.goto("/integration");
    await attach(page);
    await page.evaluate(
      async (endpoint) => {
        const {
          DEFAULT_STORAGE_SETTINGS,
          saveStorageSettings,
          hydrateStorageSettings,
        } = storageTest;
        await hydrateStorageSettings();
        await saveStorageSettings({
          ...DEFAULT_STORAGE_SETTINGS,
          backend: "s3",
          s3: {
            ...DEFAULT_STORAGE_SETTINGS.s3,
            endpoint,
            bucket: "mock",
            accessKeyId: "demo",
            secretAccessKey: "mock-secret",
            forcePathStyle: true,
          },
        });
        await navigator.serviceWorker.register("/canvas-sw.js");
        await navigator.serviceWorker.ready;
      },
      "http://127.0.0.1:" + (server.address() as AddressInfo).port,
    );
    await page.reload();
    await attach(page);
    const stable = await page.evaluate(async () => {
      const h = storageTest;
      const item = await h.keepLocally(
        "data:image/png,media",
        "a.png",
        "image/png",
      );
      await h.recordGeneration({ kind: "image", prompt: "demo" }, [item]);
      await h.pruneGeneratedCache(0);
      return item.url;
    });
    expect(stable).toContain("/api/canvas/local-files/");
    await expect(
      page.getByRole("alert").filter({ hasText: "已保存到本机" }),
    ).toBeVisible();
    expect(
      await page.evaluate(async (url) => (await fetch(url)).text(), stable),
    ).toBe("media");
    fail = false;
    await page.reload();
    await attach(page);
    const result = await page.evaluate(async (url) => {
      const h = storageTest;
      await h.retryUploads();
      const remote = await h.keepLocally(
        "data:image/png,media",
        "b.png",
        "image/png",
      );
      const ticket = await h.getOssUploadUrl("c.png", "image/png");
      await h.uploadToOss(
        new File(["media"], "c.png"),
        ticket.url,
        ticket.headers,
      );
      const snapshot = await h.exportCanvasLibrary();
      const archive = await h.inspectArchive(new File([snapshot], "backup"));
      return {
        count: (await h.pendingUploads()).length,
        usage: await h.generatedCacheUsage(),
        reads: await Promise.all(
          [url, remote.url, ticket.publicUrl].map(async (src) =>
            (await fetch(src)).text(),
          ),
        ),
        backup: await archive.blobs[0].text(),
        manifest: JSON.stringify(archive.data),
      };
    }, stable);
    expect(result.count).toBe(0);
    expect(result.usage.bytes).toBe(0);
    expect(result.reads).toEqual(["media", "media", "media"]);
    expect(result.backup).toBe("media");
    expect(result.manifest).not.toMatch(/mock-secret|X-Amz-/);
    expect(signedReads).toBeGreaterThanOrEqual(4);
    await page.goto("/");
    await page.getByTitle("画布", { exact: true }).first().click();
    await page.getByText("新建画布", { exact: true }).click();
    await expect(page.getByText("双击画布", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("双击画布", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(async (url) => (await fetch(url)).text(), stable),
    ).toBe("media");
    await attach(page);
    expect(
      await page.evaluate(async () => {
        const ticket = await storageTest.getOssUploadUrl(
          "refresh.png",
          "image/png",
        );
        return (
          ticket.url.includes("X-Amz-Signature=") &&
          !ticket.publicUrl.includes("X-Amz-")
        );
      }),
    ).toBe(true);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
