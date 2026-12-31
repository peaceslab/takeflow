import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import {
  specForModel,
  clampImageParams,
} from "../apps/web/src/lib/image-models";

test("MJ and Seedream keep the model and ratio, poll receipts and never retry creation on errors", async ({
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
