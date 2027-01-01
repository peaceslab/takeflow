import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

test("AI SDK exposes graph tools only in the canvas and returns a validated proposal", async ({
  request,
}) => {
  const seen: string[][] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const payload = JSON.parse(raw);
    seen.push(
      payload.tools.map((t: { function: { name: string } }) => t.function.name),
    );
    const name =
      seen.length === 2
        ? "read_canvas"
        : seen.length === 3
          ? "edit_canvas"
          : seen.length === 4
            ? "manage_canvas"
            : "";
    const args =
      name === "manage_canvas"
        ? { action: "layout", ids: [] }
        : name === "read_canvas"
          ? {}
          : {
              create: [],
              connect: [],
              update: [{ id: "a", content: "新脚本" }],
            };
    const delta = name
      ? {
          role: "assistant",
          tool_calls: [
            {
              id: "call" + seen.length,
              index: 0,
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        }
      : { role: "assistant", content: "已整理" };
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    for (const [part, finish_reason] of [
      [delta, null],
      [{}, name ? "tool_calls" : "stop"],
    ]) {
      res.write(
        "data: " +
          JSON.stringify({
            id: "mock",
            object: "chat.completion.chunk",
            created: 1,
            model: "mock",
            choices: [{ index: 0, delta: part, finish_reason }],
          }) +
          "\n\n",
      );
    }
    res.end("data: [DONE]\n\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("mock server unavailable");
    for (const mode of ["home", "edit", "layout"]) {
      const canvas = mode !== "home";
      const response = await request.post("/api/agent", {
        data: {
          canvas,
          graph: {
            nodes: [
              {
                type: "textNode",
                id: "a",
                name: "脚本",
                selected: true,
                content: "旧脚本",
              },
            ],
            edges: [],
            omitted: 0,
          },
          chatParams: { channel: "local-test", model: "mock" },
          custom: {
            baseUrl: "http://127.0.0.1:" + address.port + "/v1",
            apiKey: "mock",
          },
          imageParams: {
            model: "mock",
            ratio: "1:1",
            resolution: "1K",
            count: 1,
          },
          messages: [
            {
              role: "user",
              content: mode === "layout" ? "整理画布" : "修改脚本",
            },
          ],
        },
      });
      const stream = await response.text();
      expect(stream).toContain("event: done");
      if (canvas) {
        expect(stream).toContain("event: canvas_edit");
        expect(stream).toContain(
          mode === "layout" ? '"action":"layout"' : "新脚本",
        );
      }
    }
    expect(seen[0]).not.toContain("edit_canvas");
    expect(seen[0]).not.toContain("manage_canvas");
    expect(seen[1]).toEqual(
      expect.arrayContaining(["read_canvas", "edit_canvas", "manage_canvas"]),
    );
  } finally {
    server.close();
  }
});

test("home agent renders Markdown and never sends a canvas snapshot", async ({
  page,
}) => {
  await page.route("**/api/agent", (route) => {
    const payload = route.request().postDataJSON();
    expect(payload.canvas).toBe(false);
    expect(payload.graph).toBeUndefined();
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'event: status\ndata: {"text":"正在分析图片…"}\n\nevent: delta\ndata: {"text":"**广告草稿**"}\n\nevent: done\ndata: {"content":"**广告草稿**"}\n\n',
    });
  });
  await page.goto("/?view=settings");
  await page.getByText("漫剧猫", { exact: true }).first().click();
  await page.locator("input[type=password]").first().fill("mock-test");
  await page.getByRole("button", { name: "保存", exact: true }).first().click();
  await page.getByRole("switch", { name: "启用 漫剧猫", exact: true }).click();
  await page.getByRole("button", { name: "手动添加", exact: true }).click();
  await page.getByPlaceholder(/模型 ID，与渠道文档/).fill("tt-5.6-sol");
  await page.getByRole("button", { name: "添加", exact: true }).click();
  await page.getByRole("switch", { name: "启用 tt-5.6-sol" }).click();
  await expect(page.getByText("已保存", { exact: true }).first()).toBeVisible();
  await page.goto("/");
  const input = page.locator(
    '.tf-editor[role="textbox"][contenteditable="true"]',
  );
  await input.fill("写一条广告");
  await input.press("Enter");
  await expect(
    page.locator("strong").filter({ hasText: "广告草稿" }),
  ).toBeVisible();
  await expect(page.getByText("正在分析图片…", { exact: true })).toHaveCount(0);
});
