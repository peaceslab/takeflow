import { test, expect } from "@playwright/test";

test("Token75 fixed and variable SKUs and manual limits survive reload", async ({
  page,
}) => {
  await page.goto("/?view=settings");
  await page.getByText("Token75", { exact: true }).first().click();
  for (const id of ["sd-2.0-720-900", "sd-2.5-480-fixed", "video-alias"]) {
    await page.getByRole("button", { name: "手动添加", exact: true }).click();
    await page.getByPlaceholder(/模型 ID，与渠道文档/).fill(id);
    await page.getByRole("button", { name: "添加", exact: true }).click();
  }
  await expect(
    page.getByText("视频规格 · 720p · 15 秒 · 按秒", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("视频规格 · 480p · 4–30 秒 · 按次", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /视频规格.*计费待确认/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("480p", { exact: true }).check();
  await dialog.getByPlaceholder(/固定 30/).fill("30");
  await dialog.getByLabel("计费单位").selectOption("request");
  await dialog.getByText("保存规格").click();
  await page.reload();
  await page.getByText("Token75", { exact: true }).first().click();
  await expect(
    page.getByText("自定义规格 · 480p · 30 秒 · 按次", { exact: true }),
  ).toBeVisible();
});

test("invalid video parameters fail locally before provider dispatch", async ({
  request,
}) => {
  for (const [resolution, duration, reason] of [
    ["720p", 30, "分辨率"],
    ["480p", 5, "时长"],
  ]) {
    const res = await request.post("/api/generate/video", {
      data: {
        model: "video-480p-30s",
        prompt: "mock",
        baseUrl: "http://127.0.0.1:1",
        apiKey: "mock",
        protocol: "openai-video",
        resolution,
        duration,
      },
    });
    expect(res.status()).toBe(400);
    expect(await res.text()).toContain(reason);
  }
});

test("per-resolution rules, bulk preview, rollback and export stay isolated", async ({
  page,
}) => {
  await page.goto("/?view=settings");
  await page.getByText("Token75", { exact: true }).first().click();
  for (const id of ["video-A", "video-B"]) {
    await page.getByRole("button", { name: "手动添加", exact: true }).click();
    await page.getByPlaceholder(/模型 ID，与渠道文档/).fill(id);
    await page.getByRole("button", { name: "添加", exact: true }).click();
  }
  const row = (id: string) => page.locator('[data-video-spec="' + id + '"]');
  await row("video-A").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("480p", { exact: true }).check();
  await dialog.getByLabel("1080p", { exact: true }).check();
  await dialog.getByText("按分辨率设置时长和参考素材").click();
  await dialog.locator("summary").filter({ hasText: "1080p" }).click();
  await dialog.locator('[name="1080p duration"]').fill("5");
  await dialog.locator('[name="1080p maxVideos"]').fill("0");
  await dialog.getByText("保存规格").click();
  await page
    .getByText(/管理视频规格/)
    .first()
    .click();
  await dialog.getByLabel("选择规格模板").selectOption("video-A");
  await dialog
    .locator("label")
    .filter({ hasText: "video-B" })
    .locator("input")
    .check();
  await dialog.getByText(/预览复制到/).click();
  await expect(dialog.getByText(/video-B · .*maxVideos/)).toBeVisible();
  await dialog.getByText("确认应用").click();
  const downloading = page.waitForEvent("download");
  await dialog.getByText("导出 JSON").click();
  const file = await (await downloading).path();
  const { readFileSync } = await import("node:fs");
  const result = JSON.parse(readFileSync(file, "utf8"));
  expect(result.models).toEqual([
    {
      id: "video-B",
      limits: {
        resolutions: ["480p", "1080p"],
        byResolution: { "1080p": { maxVideos: 0, durations: [5] } },
      },
    },
  ]);
  await dialog.getByText("关闭", { exact: true }).click();
  await row("video-B").click();
  await dialog.getByText(/版本记录/).click();
  page.once("dialog", (d) => d.accept());
  await dialog.getByText("恢复此版本").first().click();
  await expect(row("video-B")).toContainText("视频规格");
});

test("video generation never retries a rejected creation with another protocol", async ({
  request,
}) => {
  const { createServer } = await import("node:http");
  const { randomUUID } = await import("node:crypto");
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    req.resume();
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: { message: "unknown request url" } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("mock");
    const data = {
      jobId: randomUUID(),
      protocol: "openai-video",
      model: "video-480p-30s",
      baseUrl: "http://127.0.0.1:" + addr.port,
      apiKey: "mock",
      prompt: "mock",
      resolution: "480p",
      duration: 30,
    };
    const response = await request.post("/api/generate/video", { data });
    expect(response.status()).toBe(200);
    await expect
      .poll(
        async () =>
          (
            await (
              await request.get("/api/generate/jobs?id=" + data.jobId)
            ).json()
          ).status,
      )
      .toBe("failed");
    expect(calls).toBe(1);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("server rejects incompatible references, per-size duration and sound", async ({
  request,
}) => {
  const base = {
    protocol: "openai-video",
    model: "sd-2.5",
    apiKey: "mock",
    prompt: "mock",
    baseUrl: "http://127.0.0.1:1",
    resolution: "1080p",
    duration: 5,
  };
  for (const [patch, reason] of [
    [{ model: "sd-2.5-novideo", videos: ["x"] }, "参考视频"],
    [{ model: "sd-2.5-noaudio", audios: ["x"] }, "参考音频"],
    [{ model: "sd-2.5-仅文生", images: ["x"] }, "参考图片"],
    [
      { videoLimits: { byResolution: { "1080p": { durations: [30] } } } },
      "时长",
    ],
    [
      {
        videoLimits: { byResolution: { "1080p": { sound: false } } },
        hasSound: true,
      },
      "声音",
    ],
  ] as const) {
    const r = await request.post("/api/generate/video", {
      data: { ...base, ...patch },
    });
    expect(r.status()).toBe(400);
    expect(await r.text()).toContain(reason);
  }
});
