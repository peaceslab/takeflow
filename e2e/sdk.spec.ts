import { test, expect } from "@playwright/test";
const url = "http://127.0.0.1:3480/";
for (const name of ["react-basic", "vanilla-embed"])
  test(name + " create, edit, save, reopen", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url + name + "/");
    await page.getByText("新建画布", { exact: false }).click();
    await page.getByText("添加节点", { exact: false }).click();
    await page.getByPlaceholder("输入提示词…").fill("a story");
    await page.getByText("返回", { exact: false }).click();
    await page.getByText("未命名画布").click();
    await expect(page.getByPlaceholder("输入提示词…")).toHaveValue("a story");
    expect(errors).toEqual([]);
  });
test("host route, models, assets and in-flight recovery", async ({ page }) => {
  await page.goto(url + "custom-platform/");
  await page.getByText("渠道").click();
  await page.locator("select").selectOption("Lumen");
  await page.getByText("画布", { exact: true }).click();
  await expect(page.locator(".tf-sdk")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("header img")).toBeVisible();
  await page.getByText("新建画布", { exact: false }).click();
  await expect(page.locator(".tf-sdk")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "资产库" }).click();
  await page.getByText("Prism 标志").click();
  await expect(page.getByLabel("模型")).toContainText("Lumen Poster");
  await page.getByPlaceholder("输入提示词…").fill("湖畔");
  await page.getByRole("button", { name: "生成", exact: true }).click();
  await expect(page.getByText(/queued|running/)).toBeVisible();
  await page.reload();
  await expect(page.locator(".tf-node img")).toHaveAttribute("src", /320/);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((x) => x.startsWith("prism:")),
    ),
  ).toHaveLength(1);
  await page.getByText("返回", { exact: false }).click();
  await expect(page).toHaveURL(/#boards$/);
  await expect(page.locator(".tf-sdk")).toHaveAttribute("data-theme", "light");
  await page.getByRole("link", { name: "资产库", exact: true }).click();
  await expect(page.getByText("湖畔")).toBeVisible();
});
test("web components coexist and clean up", async ({ page }) => {
  await page.goto(url + "vanilla-embed/");
  await page.evaluate(() => {
    document.body.append(document.createElement("takeflow-library"));
  });
  await expect(page.locator(".tf-sdk")).toHaveCount(2);
  await page.evaluate(() =>
    document.querySelector("takeflow-library")!.remove(),
  );
  await expect(page.locator(".tf-sdk")).toHaveCount(1);
});
test("iframe requires handshake and checks grants", async ({ page }) => {
  await page.goto("/embed/library");
  const result = await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    frame.src = "/embed";
    await new Promise<void>((resolve) => {
      function ready(e: MessageEvent) {
        if (e.source === frame.contentWindow && e.data?.method === "ready") {
          removeEventListener("message", ready);
          resolve();
        }
      }
      addEventListener("message", ready);
      document.body.append(frame);
    });
    function call(method: string, value?: unknown) {
      return new Promise<string>((resolve) => {
        const id = crypto.randomUUID();
        function receive(e: MessageEvent) {
          if (e.data?.id === id) {
            removeEventListener("message", receive);
            resolve(e.data.error?.code ?? e.data.value);
          }
        }
        addEventListener("message", receive);
        frame.contentWindow!.postMessage(
          { protocol: "takeflow/1", type: "request", method, id, value },
          location.origin,
        );
      });
    }
    return [
      await call("selection"),
      await call("init", ["selection"]),
      await call("selection"),
      await call("export"),
    ];
  });
  expect(result).toEqual(["FORBIDDEN", ["selection"], [], "FORBIDDEN"]);
});

test("concurrent editors preserve the winning revision, read-only and user scope", async ({
  page,
}) => {
  await page.goto(url + "vanilla-embed/");
  await page.getByText("新建画布", { exact: false }).click();
  const first = page.locator("takeflow-editor").first();
  await expect(first.getByText("已保存")).toBeVisible();
  await first.evaluate((el) => {
    const copy = document.createElement("takeflow-editor");
    Object.assign(copy, { config: { workspaceId: "orchid" } });
    copy.setAttribute("project-id", el.getAttribute("project-id")!);
    document.body.append(copy);
  });
  const second = page.locator("takeflow-editor").nth(1);
  await expect(second.getByText("已保存")).toBeVisible();
  await first.getByLabel("画布名称").fill("winner");
  await first.getByRole("button", { name: "保存", exact: true }).click();
  await second.getByLabel("画布名称").fill("stale");
  await second.getByRole("button", { name: "保存", exact: true }).click();
  await expect(second.getByRole("alert")).toHaveText("CONFLICT");
  await expect(second.getByLabel("画布名称")).toHaveValue("stale");
  await second.evaluate((el) =>
    Object.assign(el, {
      config: { workspaceId: "orchid", features: { readOnly: true } },
    }),
  );
  await expect(second.getByLabel("画布名称")).toHaveValue("winner");
  await expect(second.getByLabel("画布名称")).toBeDisabled();
  await expect(second.getByText("添加节点", { exact: false })).toHaveCount(0);
  await second.evaluate((el) =>
    Object.assign(el, { config: { userId: "guest", workspaceId: "orchid" } }),
  );
  await expect(second.getByRole("alert")).toHaveText("NOT_FOUND");
});
test("host keyboard and CSS stay isolated", async ({ page }) => {
  await page.goto(url + "react-basic/");
  await page.getByText("新建画布", { exact: false }).click();
  await page.getByText("添加节点", { exact: false }).click();
  await page.evaluate(() => {
    const el = document.createElement("input");
    el.id = "host";
    document.body.prepend(el);
    el.focus();
  });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".tf-node")).toHaveCount(1);
  await expect(page.locator("#host")).toBeFocused();
  expect(
    await page
      .locator("#host")
      .evaluate((n) => getComputedStyle(n).getPropertyValue("--tf-bg")),
  ).toBe("");
  await page.locator(".tf-sdk").focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator(".tf-node")).toHaveCount(0);
});
