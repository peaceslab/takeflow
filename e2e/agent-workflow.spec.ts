import { expect, test, type Page } from "@playwright/test";
import type {
  AgentGraph,
  GraphOperation,
} from "../apps/web/src/lib/agent-graph";

async function setup(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem(
      "takeflow.channels",
      JSON.stringify({
        ollama: { enabled: true, lastOkAt: 1, models: [{ enabled: true, id: "mock", name: "Local mock" }] },
      }),
    ),
  );
  let action: GraphOperation["action"] | undefined;
  let targets: string[] = [];
  await page.route("**/api/agent", (route) => {
    const graph: AgentGraph = route.request().postDataJSON().graph;
    const ids = targets.map(
      (name) =>
        graph.nodes.find((n) =>
          name === "group" ? n.type === "groupNode" : n.name === name,
        )?.id ?? "missing",
    );
    const edit = action
      ? {
          create: [],
          update: [],
          connect: [],
          operation: { action, ids, name: "广告分组", layout: "grid" },
        }
      : {
          create: ["脚本", "文案", "收尾", "替补"].map((name, i) => ({
            id: "new_" + i,
            name,
            type: "textNode",
            content: "内容" + i,
            asPrompt: i === 1 || i === 2,
          })),
          update: [],
          connect: [
            { source: "new_0", target: "new_1" },
            { source: "new_1", target: "new_2" },
          ],
        };
    return route.fulfill({
      contentType: "text/event-stream",
      body: `event: canvas_edit\ndata: ${JSON.stringify({ edit })}\n\nevent: done\ndata: {"content":"方案待确认"}\n\n`,
    });
  });
  await page.goto("/");
  await page.getByTitle("画布", { exact: true }).first().click();
  await page.getByText("新建画布", { exact: true }).click();
  await page.getByRole("button", { name: "与 AI 对话" }).click();
  const input = page.locator(
    '.tf-editor[role="textbox"][contenteditable="true"]',
  );
  const ask = async (next?: GraphOperation["action"], names: string[] = []) => {
    action = next;
    targets = names;
    await input.fill(next ?? "创建工作流");
    await input.press("Enter");
    const button = page.getByRole("button", {
      name:
        next === "run" || next === "retry"
          ? "确认执行"
          : next === "inspect"
            ? "开始检查"
            : "应用到画布",
      exact: true,
    });
    await expect(button).toBeEnabled();
    return button;
  };
  await (await ask()).click();
  await expect(page.locator(".react-flow__node")).toHaveCount(5);
  return ask;
}

test("structural proposals preserve links on undo and allow exact regrouping", async ({
  page,
}) => {
  const ask = await setup(page);
  const links = page.locator(".react-flow__edge");
  const nodes = page.locator(".react-flow__node");
  const undo = async () => {
    await page
      .locator(".react-flow__pane")
      .click({ position: { x: 10, y: 100 } });
    await page.keyboard.press("Control+z");
    await expect(nodes).toHaveCount(5);
    await expect(links).toHaveCount(2);
  };
  await expect(links).toHaveCount(2);
  await (await ask("disconnect", ["脚本", "文案"])).click();
  await expect(links).toHaveCount(1);
  await undo();
  await (await ask("delete", ["文案"])).click();
  await expect(nodes).toHaveCount(4);
  await expect(links).toHaveCount(0);
  await undo();
  await (await ask("replace", ["文案", "替补"])).click();
  await expect(nodes).toHaveCount(4);
  await expect(links).toHaveCount(2);
  await undo();
  await (await ask("regroup", ["脚本", "文案"])).click();
  await expect(nodes).toHaveCount(6);
  await undo();
  await (await ask("ungroup", ["group"])).click();
  await expect(nodes).toHaveCount(4);
  await undo();
  await (await ask("layout", ["group"])).click();
  await expect(page.getByText(/已应用 · 整理布局/)).toBeVisible();
  await expect(links).toHaveCount(2);
});

test("run waits for upstream and retry submits only the failed step", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/ollama/chat", (route) => {
    calls++;
    return route.fulfill({
      json:
        calls === 2
          ? { ok: false, error: "mock failure" }
          : { ok: true, content: "mock result " + calls },
    });
  });
  const ask = await setup(page);
  const run = await ask("run", ["group"]);
  await expect(page.getByText("第 2 步", { exact: true })).toBeVisible();
  expect(calls).toBe(0);
  await run.click();
  const report = page.getByRole("region", { name: "工作流进度" });
  await expect(report.getByText("生成失败", { exact: true })).toBeVisible({
    timeout: 18000,
  });
  expect(calls).toBe(2);
  await report.getByRole("button", { name: "重试", exact: true }).click();
  expect(calls).toBe(2);
  await report.getByRole("button", { name: "确认重试" }).click();
  await expect(report.getByText("检查完成")).toBeVisible({ timeout: 15000 });
  expect(calls).toBe(3);
  await (await ask("inspect", ["group"])).click();
  await expect(report.getByText("4 / 4")).toBeVisible();
  expect(calls).toBe(3);
});

test("stop prevents downstream submission", async ({ page }) => {
  let calls = 0;
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/ollama/chat", async (route) => {
    calls++;
    await wait;
    await route.fulfill({ json: { ok: true, content: "mock done" } });
  });
  const ask = await setup(page);
  await (await ask("run", ["group"])).click();
  try {
    await expect.poll(() => calls).toBe(1);
    await page.getByRole("button", { name: "停止后续步骤" }).click();
  } finally {
    release();
  }
  await expect(page.getByText("已停止", { exact: true })).toBeVisible({
    timeout: 15000,
  });
  expect(calls).toBe(1);
});

test("an empty upstream response blocks downstream and does not cause an automatic paid retry", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/ollama/chat", (route) => {
    calls++;
    return route.fulfill({ json: { ok: true, content: "   " } });
  });
  const ask = await setup(page);
  await (await ask("run", ["group"])).click();
  const report = page.getByRole("region", { name: "工作流进度" });
  await expect(report.getByText("2 项待处理")).toBeVisible({ timeout: 15000 });
  await expect(report.getByText("生成失败", { exact: true })).toBeVisible();
  await expect(report.getByText(/未执行，请检查输入/)).toBeVisible();
  expect(calls).toBe(1);
});
