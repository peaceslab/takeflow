import { test, expect } from "@playwright/test";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { parseOpenAIModels } from "../apps/web/src/lib/custom-channels";
import {
  mergeFetchedModels,
  normalizeCatalog,
  setModelProtocol,
} from "../apps/web/src/lib/model-catalog";
import {
  automaticProtocol,
  modelRoute,
} from "../apps/web/src/lib/model-routing";

const receiptDir = path.resolve("test-results/jobs");
const receipt = (id: string) =>
  path.join(
    receiptDir,
    createHash("sha256").update(id).digest("hex") + ".json",
  );

test("aggregators use exact supported paths, preserve explicit overrides and show ambiguity", () => {
  const rows = parseOpenAIModels({
    data: [
      {
        id: "gpt-image-2",
        type: "image",
        endpoints: [{ method: "POST", path: "/v1/media/generate" }],
      },
      { id: "opaque", api_path: "POST /v1/images/generations/" },
      {
        id: "multi",
        type: "image",
        supported_endpoints: ["/v1/images/generations", "/v1/chat/completions"],
      },
      {
        id: "unknown-image",
        endpoint: "https://untrusted.invalid/v1/media/generate",
      },
      {
        id: "another-image",
        endpoint: { method: "GET", path: "/v1/media/generate" },
      },
    ],
  });
  const models = mergeFetchedModels([], rows, "custom-demo").models;
  const find = (id: string) => models.find((m) => m.id === id)!;
  expect(find("opaque")).toMatchObject({
    capability: "image",
    protocol: "openai-images",
  });
  expect(find("unknown-image").protocol).toBe("openai-images");
  expect(find("another-image").protocol).toBe("openai-images");
  expect(modelRoute("custom-demo", find("multi")).source).toContain("待确认");
  const custom = find("gpt-image-2");
  expect(modelRoute("custom-demo", custom)).toEqual({
    protocol: "media-image",
    source: "渠道声明",
  });
  expect(modelRoute("token75", custom).protocol).toBe("chat-image");
  expect(modelRoute("openai", custom).protocol).toBe("openai-images");
  const pinned = setModelProtocol(custom, "chat-image");
  const updated = mergeFetchedModels([pinned], rows, "custom-demo").models;
  const reloaded = normalizeCatalog(
    JSON.parse(JSON.stringify(updated)),
    "custom-demo",
  )[0];
  expect(reloaded.protocol).toBe("chat-image");
  expect(automaticProtocol(reloaded, "custom-demo").protocol).toBe(
    "media-image",
  );
  expect(
    mergeFetchedModels([pinned], [{ id: "unrelated" }], "custom-demo").models,
  ).toContainEqual(pinned);
});

test("manual route pin and restore work even when pinning the current value", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      "takeflow.channels",
      JSON.stringify({
        token75: {
          enabled: true,
          apiKey: "mock",
          models: [
            {
              id: "gpt-image-2",
              capability: "image",
              enabled: true,
              source: "manual",
            },
          ],
        },
      }),
    ),
  );
  await page.goto("/?view=settings");
  await page.getByText("Token75", { exact: true }).first().click();
  const select = page.getByLabel("gpt-image-2 的协议", { exact: true });
  await expect(select).toHaveValue("chat-image");
  await page.getByRole("button", { name: "gpt-image-2 锁定当前协议" }).click();
  await expect(page.getByText("手动锁定", { exact: true })).toBeVisible();
  await select.selectOption("openai-images");
  await expect(select).toHaveValue("openai-images");
  await page.getByRole("button", { name: "gpt-image-2 恢复自动协议" }).click();
  await expect(select).toHaveValue("chat-image");
  await expect(page.getByText("实测规则", { exact: true })).toBeVisible();
});

test("concurrent receipts submit once, reject conflicting inputs, and keep credentials off disk", async ({
  request,
}) => {
  let submitted = 0;
  const mock = createServer(async (req, res) => {
    if (req.method === "POST") submitted++;
    req.resume();
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({ data: [{ url: "https://assets.invalid/demo.png" }] }),
    );
  });
  await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
  try {
    const addr = mock.address();
    if (!addr || typeof addr === "string") throw Error("mock failed");
    const data = {
      baseUrl: "http://127.0.0.1:" + addr.port,
      apiKey: "secret-" + randomUUID(),
      jobId: randomUUID(),
      protocol: "openai-images",
      model: "gpt-image-2",
      prompt: "private-" + randomUUID(),
    };
    const submit = () => request.post("/api/generate/image", { data });
    const responses = await Promise.all([submit(), submit(), submit()]);
    expect(responses.map((r) => r.status())).toEqual([200, 200, 200]);
    await expect
      .poll(
        async () =>
          JSON.parse(
            await readFile(receipt(data.jobId), "utf8").catch(() => "{}"),
          ).status,
      )
      .toBe("completed");
    const saved = await readFile(receipt(data.jobId), "utf8");
    expect(saved).not.toContain(data.apiKey);
    expect(saved).not.toContain(data.prompt);
    expect(
      (
        await request.post("/api/generate/image", {
          data: { ...data, prompt: "other" },
        })
      ).status(),
    ).toBe(409);
    expect(submitted).toBe(1);
  } finally {
    mock.close();
  }
});

for (const changed of [false, true]) {
  test(
    changed
      ? "recovery stops when a channel changes its base URL"
      : "after process loss a canvas resumes the saved audio receipt without a second create",
    async ({ page }) => {
      await mkdir(receiptDir, { recursive: true });
      await page.addInitScript(() =>
        localStorage.setItem(
          "takeflow.channels",
          JSON.stringify({
            token75: {
              baseUrl: "https://mock.invalid",
              enabled: true,
              apiKey: "mock",
              models: [
                {
                  id: "seed-tts-3",
                  source: "manual",
                  capability: "audio",
                  enabled: true,
                },
              ],
            },
          }),
        ),
      );
      let created = 0,
        polled = 0;
      await page.route("**/api/generate/audio", async (route) => {
        created++;
        const { jobId } = route.request().postDataJSON();
        if (changed) {
          await page.evaluate(
            () =>
              new Promise<void>((resolve, reject) => {
                const db = indexedDB.open("takeflow");
                db.onerror = () => reject(db.error);
                db.onsuccess = () => {
                  const tx = db.result.transaction("settings", "readwrite");
                  const store = tx.objectStore("settings");
                  const row = store.get("channels");
                  row.onsuccess = () => {
                    row.result.value.token75.baseUrl =
                      "https://changed.invalid";
                    store.put(row.result);
                  };
                  tx.onabort = () => reject(tx.error);
                  tx.oncomplete = () => {
                    db.result.close();
                    const sync = new BroadcastChannel("takeflow-settings");
                    window.addEventListener(
                      "takeflow-channels-changed",
                      () => {
                        sync.close();
                        resolve();
                      },
                      { once: true },
                    );
                    sync.postMessage("channels");
                  };
                };
              }),
          );
        }
        // Only the checkpoint exists. No live server worker owns the task.
        await writeFile(
          receipt(jobId),
          JSON.stringify({
            id: jobId,
            protocol: "token75-audio",
            status: "processing",
            upstreamTaskId: "saved-1",
          }),
        );
        await route.fulfill({ json: { ok: true, jobId, detached: true } });
      });
      await page.route("**/api/generate/audio/query", async (route) => {
        expect(route.request().postDataJSON()).toMatchObject({
          protocol: "token75-audio",
          taskId: "saved-1",
        });
        polled++;
        const wav = Buffer.alloc(8044);
        Buffer.from(
          "52494646641f000057415645666d74201000000001000100401f0000401f00000100080064617461401f0000",
          "hex",
        ).copy(wav);
        await route.fulfill({
          json: {
            ok: true,
            status: "completed",
            audio: "data:audio/wav;base64," + wav.toString("base64"),
          },
        });
      });
      await page.goto("/");
      await page.getByRole("button", { name: /旅行旁白/ }).click();
      const node = page.locator(".react-flow__node-audioNode").first();
      await node.click();
      await node.getByRole("button", { name: "发送", exact: true }).click();
      if (changed) {
        await expect(page.getByText(/渠道地址已更改/).first()).toBeVisible({
          timeout: 15000,
        });
        expect({ created, polled }).toEqual({ created: 1, polled: 0 });
        return;
      }
      await expect(node.getByText("已完成", { exact: true })).toBeVisible({
        timeout: 20000,
      });
      expect({ created, polled }).toEqual({ created: 1, polled: 1 });
    },
  );
}

test("orphaned batches keep partial results and terminal records are never resubmitted", async ({
  request,
}) => {
  await mkdir(receiptDir, { recursive: true });
  const id = randomUUID(),
    url = "/api/generate/jobs?id=" + id;
  const images = ["https://assets.invalid/first"];
  const item = {
    id,
    status: "processing",
    protocol: "media-image",
    upstreamTaskId: "b,c",
    images,
  };
  await writeFile(receipt(id), JSON.stringify(item));
  expect(await (await request.get(url)).json()).toMatchObject({
    ...item,
    resume: true,
  });
  await writeFile(
    receipt(id),
    JSON.stringify({ ...item, status: "failed", error: "denied" }),
  );
  const failed = await (await request.get(url)).json();
  expect(failed.status).toBe("failed");
  expect(failed.resume).toBeUndefined();
  await writeFile(receipt(id), JSON.stringify({ id, status: "processing" }));
  expect((await request.get(url)).status()).toBe(404);
});
