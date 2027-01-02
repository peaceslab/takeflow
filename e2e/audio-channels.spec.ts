import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

test("Token75 Seed TTS migrates old audio nodes and polls without resubmitting", async ({ page, request }) => {
  const calls: string[] = [];
  let payload: Record<string, unknown> = {};
  const mock = createServer(async (req, res) => {
    calls.push(req.method + " " + req.url);
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST") {
      let raw = "";
      for await (const part of req) raw += part;
      payload = JSON.parse(raw);
      res.writeHead(202);
      res.end(JSON.stringify({ id: "speech-1", status: "queued" }));
    } else if (req.url?.endsWith("failed")) {
      res.end(JSON.stringify({ status: "failed", error: { message: "invalid voice" } }));
    } else {
      const wav = Buffer.alloc(8044);
      Buffer.from("52494646641f000057415645666d74201000000001000100401f0000401f00000100080064617461401f0000", "hex").copy(wav);
      wav.fill(128, 44);
      res.end(JSON.stringify({ status: "completed", url: "data:audio/wav;base64," + wav.toString("base64") }));
    }
  });
  await new Promise<void>((resolve) => mock.listen(0, "127.0.0.1", resolve));
  try {
    const addr = mock.address();
    if (!addr || typeof addr === "string") throw Error("mock did not start");
    const baseUrl = "http://127.0.0.1:" + addr.port;
    await page.addInitScript((baseUrl) => localStorage.setItem("takeflow.channels", JSON.stringify({
      token75: { enabled: true, baseUrl, apiKey: "mock", models: [
        { id: "seed-tts-3", source: "manual", capability: "audio", enabled: true, protocol: "openai-speech" },
      ] },
    })), baseUrl);
    await page.goto("/");
    await page.getByRole("button", { name: /旅行旁白/ }).click();
    const node = page.locator(".react-flow__node-audioNode").first();
    await node.click();
    await expect(node.getByText("Seed 默认音色")).toBeVisible();
    await node.getByRole("button", { name: "发送", exact: true }).click();
    await expect(node.getByText("已完成", { exact: true })).toBeVisible({ timeout: 20000 });
    expect(calls).toEqual(["POST /v1/audio/generations", "GET /v1/audio/generations/speech-1"]);
    expect(payload).toEqual({ model: "seed-tts-3", prompt: expect.stringContaining("早上六点"), voice_id: "7595874500562915867" });
    const failed = await request.post("/api/generate/audio/query", {
      data: { protocol: "token75-audio", baseUrl, apiKey: "mock", taskId: "failed" },
    });
    expect(await failed.json()).toMatchObject({ status: "failed", error: expect.stringContaining("invalid voice") });
  } finally {
    mock.close();
  }
});
