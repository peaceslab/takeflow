import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import {
  specForModel,
  clampImageParams,
} from "../apps/web/src/lib/image-models";

test("Token75 GPT, MJ and Seedream keep the model and ratio, poll receipts and never retry creation on errors", async ({
  request,
}) => {
  const calls: {
    path: string;
    body: Record<string, unknown>;
    async?: string | string[];
  }[] = [];
  const image = "https://example.org/result.png";
  const mock = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : {};
    calls.push({ path: req.url!, body, async: req.headers["x-async-mode"] });
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/chat/completions") {
      const content = body.messages[0].content === "no image" ? "No result" : "![result](" + image + ")";
      res.end(JSON.stringify({ id: "chatcmpl-receipt", choices: [{ message: { content } }] }));
      return;
    }
    if (body.prompt === "invalid image route") {
      res.writeHead(404, { "X-Oneapi-Request-Id": "seedream-trace" });
      res.end(JSON.stringify({ error: { message: "Invalid URL (POST /v1/images/generations)" } }));
      return;
    }
    if (body.prompt === "embedded failure") {
      res.end(JSON.stringify({ id: "trace-only", status: "failed", error: { message: "Invalid URL" } }));
      return;
    }
    if (body.prompt === "accepted") {
      res.end(JSON.stringify({ request_id: "trace-only", task_id: "real-task" }));
      return;
    }
    if (body.prompt?.startsWith("reject")) {
      res.statusCode = 400;
      res.setHeader("x-request-id", "mock-42");
      res.end(
        JSON.stringify({
          error: { message: "openai_error", detail: "model not available" },
        }),
      );
      return;
    }
    if (req.url === "/mj/submit/imagine" || body.prompt?.startsWith("queue")) {
      res.end(JSON.stringify({ code: 22, result: "job-1" }));
      return;
    }
    if (req.url === "/mj/task/job-1/fetch") {
      res.end(JSON.stringify({ status: "SUCCESS", imageUrl: image }));
      return;
    }
    res.end(JSON.stringify({ data: [{ url: image }] }));
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", r));
  try {
    const a = mock.address();
    if (!a || typeof a === "string") throw Error();
    const auth = {
      baseUrl: "http://127.0.0.1:" + a.port + "/v1",
      apiKey: "mock",
    };
    const submit = async (
      model: string,
      prompt: string,
      extra: Record<string, unknown> = {},
    ) => {
      calls.length = 0;
      return request.post("/api/generate/image", {
        data: {
          ...auth,
          model,
          protocol: "openai-images",
          prompt,
          resolution: "1K",
          quality: "low",
          ratio: "16:9",
          ...extra,
        },
      });
    };
    const chat = (prompt: string) => submit("gpt-image-2", prompt, {
      channelId: "token75", protocol: "chat-image", ratio: "1:1",
    });
    expect(await (await chat("apple")).json()).toMatchObject({ images: [image], taskIds: [] });
    expect(calls).toMatchObject([{ path: "/v1/chat/completions", body: {
      model: "gpt-image-2", messages: [{ role: "user", content: "apple" }], stream: false,
    } }]);
    expect(await (await chat("no image")).json()).toMatchObject({ ok: false });
    expect(calls).toHaveLength(1);
    const rejected = await submit("seedream-5.5-2k", "invalid image route", { channelId: "token75" });
    expect(rejected.status()).toBe(404);
    const { error } = await rejected.json();
    expect(error).toMatch(/Invalid URL.*seedream-trace.*Token75/);
    expect(error).not.toContain("火山方舟");
    expect(calls.map((call) => call.path)).toEqual(["/v1/images/generations"]);
    const gpt = (prompt: string) => submit("gpt-image-2", prompt, { channelId: "token75" });
    expect(await (await gpt("scene")).json()).toMatchObject({ ok: true, images: [image] });
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toMatchObject({ quality: "low", aspect_ratio: "16:9", resolution: "1K" });
    expect(await (await gpt("accepted")).json()).toMatchObject({ taskIds: ["real-task"] });
    expect(await (await gpt("embedded failure")).json()).toMatchObject({
      ok: false, error: expect.stringContaining("Invalid URL"),
    });
    expect(calls).toHaveLength(1);
    expect(specForModel("mj-imagine").qualities).toEqual([]);
    expect(
      await (await submit("mj-imagine", "landscape")).json(),
    ).toMatchObject({ ok: true, images: [image] });
    expect(calls).toEqual([
      {
        path: "/v1/images/generations",
        body: { model: "mj-imagine", prompt: "landscape --ar 16:9" },
      },
    ]);
    for (const [tier, size] of [
      ["1.5K", "2048x1152"],
      ["2K", "2816x1584"],
      ["3K", "3072x1728"],
    ]) {
      const model = "seedream-5.5-" + tier.toLowerCase();
      expect(clampImageParams({ model, resolution: "1K" }).resolution).toBe(
        tier,
      );
      expect(
        await (await submit(model, "scene", { references: [image] })).json(),
      ).toMatchObject({ ok: true, images: [image] });
      expect(calls).toEqual([
        {
          path: "/v1/images/generations",
          body: { model, prompt: "scene", size, image },
        },
      ]);
    }
    for (const protocol of ["mj-proxy", "openai-images"]) {
      const job = await (
        await submit("mj-imagine", "queue --ar 3:2", { protocol })
      ).json();
      expect(job.taskIds).toEqual(["mj:job-1"]);
      expect(calls[0].body.prompt).toBe("queue --ar 3:2");
      const result = await request.post("/api/generate/image/query", {
        data: { ...auth, protocol, taskId: job.taskIds[0] },
      });
      expect(await result.json()).toMatchObject({
        ok: true,
        status: "completed",
        images: [image],
      });
      expect(calls[1].path).toBe("/mj/task/job-1/fetch");
    }
    for (const model of ["mj-imagine", "seedream-5.5-1.5k"]) {
      const failure = await submit(model, "reject");
      expect(failure.status()).toBe(400);
      expect((await failure.json()).error).toMatch(
        /model not available.*mock-42/,
      );
      expect(calls).toHaveLength(1);
    }
    expect(
      (
        await submit("seedream-5.5-1.5k", "too many", {
          references: Array(11).fill(image),
        })
      ).status(),
    ).toBe(400);
    expect(calls).toHaveLength(0);
  } finally {
    mock.close();
  }
});

test("Token75 GPT image 404 reaches the canvas without retrying or polling a request ID", async ({ page }) => {
  const calls: string[] = [];
  const mock = createServer((req, res) => {
    calls.push(req.method + " " + req.url);
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      request_id: "trace-404" + "x".repeat(1200),
      error: { message: "Invalid URL (POST /v1/images/generations)" },
    }));
  });
  await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
  try {
    const address = mock.address();
    if (!address || typeof address === "string") throw Error("mock did not start");
    const baseUrl = "http://127.0.0.1:" + address.port;
    await page.addInitScript((baseUrl) => localStorage.setItem("takeflow.channels", JSON.stringify({
      token75: { enabled: true, apiKey: "mock", baseUrl, models: [
        { id: "gpt-image-2", source: "manual", enabled: true, capability: "image", protocol: "openai-images", protocolPinned: true },
      ] },
    })), baseUrl);
    await page.route("**/api/generate/image", (route) =>
      route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), baseUrl }) }));
    await page.goto("/");
    await page.getByRole("button", { name: /咖啡广告/ }).click();
    const node = page.locator(".react-flow__node-imageNode").first();
    await node.click();
    const panel = node.locator("[data-popover-strategy-absolute]");
    const panelSize = () => panel.evaluate((el) => [el.offsetWidth, el.offsetHeight]);
    const before = await panelSize();
    await node.getByRole("button", { name: "发送", exact: true }).click();
    const banner = node.getByRole("alert");
    await expect(banner).toBeVisible();
    expect(await panelSize()).toEqual(before);
    expect(await banner.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await banner.getByRole("button", { name: "关闭失败提示" }).click();
    await expect(banner).toBeHidden();
    expect(await panelSize()).toEqual(before);
    await expect(node.getByLabel("失败原因")).toBeVisible();
    await node.getByLabel("失败原因").hover();
    await expect(page.getByText(/Invalid URL.*trace-404/).first()).toBeVisible();
    expect(calls).toEqual(["POST /v1/images/generations"]);
  } finally {
    mock.close();
  }
});

test("Token75 migrates only unpinned GPT-Image-2 to chat image generation", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("takeflow.channels", JSON.stringify({
    token75: { enabled: true, apiKey: "mock", models: ["gpt-image-2", "seedream-5.5-2k"].map(id => ({
      id, source: "manual", enabled: true, capability: "image", protocol: "openai-images",
    })) },
  })));
  await page.goto("/?view=settings");
  await page.getByText("Token75", { exact: true }).first().click();
  await expect(page.getByLabel("gpt-image-2 的协议", { exact: true })).toHaveValue("chat-image");
  await expect(page.getByLabel("seedream-5.5-2k 的协议", { exact: true })).toHaveValue("openai-images");
});
