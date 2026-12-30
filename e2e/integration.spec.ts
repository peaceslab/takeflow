import { test, expect } from "@playwright/test";
test("developer page copies framework-aware instructions and serves an offline kit", async ({
  page,
  context,
  request,
  baseURL,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("link", { name: "开发者接入" }).click();
  await expect(
    page.getByRole("heading", { name: "让 AI 帮你接入 TakeFlow" }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("integration.png"),
    fullPage: true,
  });
  for (const mode of ["React", "Next.js", "Web Component", "iframe"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.getByRole("button", { name: "复制 AI 接入指令" }).click();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("接入方式为 " + mode + "。");
    expect(text).toContain(baseURL + "/sdk/docs/integration/AI-INTEGRATION.md");
    expect(text).toContain(
      mode === "iframe"
        ? "/embed"
        : mode === "Web Component"
          ? "/sdk/elements.js"
          : "pnpm add ./takeflow-react.tgz",
    );
  }
  await page.getByRole("button", { name: "React", exact: true }).click();
  await page.locator("pre").locator("..").getByRole("button").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "return <TakeFlow />",
  );
  const download = page.waitForEvent("download");
  await page.getByText("下载 SDK 安装包").click();
  expect((await download).suggestedFilename()).toBe("takeflow-react.tgz");
  expect(
    (await (await request.get("/sdk/takeflow-react.tgz")).body()).subarray(
      0,
      2,
    ),
  ).toEqual(Buffer.from([31, 139]));
  for (const [url, marker] of [
    ["/llms.txt", "/sdk/docs/integration/"],
    ["/sdk/llms-full.txt", "examples/custom-platform/host.js"],
    ["/sdk/docs/openapi/takeflow-host.yaml", "openapi: 3.1.0"],
    ["/sdk/docs/integration/AI-INTEGRATION.md", "strictHost"],
  ]) {
    expect(await (await request.get(url)).text()).toContain(marker);
  }
  await page.getByRole("button", { name: "本地快速体验" }).click();
  await page.getByLabel("包管理器").selectOption("npm");
  await page.getByText("预览指令").click();
  await expect(page.getByText(/请在独立路由接入/)).toContainText(
    "npm install ./takeflow-react.tgz",
  );
  await expect(page.getByText(/请在独立路由接入/)).not.toContainText(
    "strictHost",
  );
  const manifest = await (await request.get("/sdk/manifest.json")).json();
  const { createHash } = await import("node:crypto");
  expect(manifest.sha256["takeflow-react.tgz"]).toBe(
    createHash("sha256")
      .update(await (await request.get("/sdk/takeflow-react.tgz")).body())
      .digest("hex"),
  );
  await page.getByText("试用嵌入式画布").click();
  await expect(
    page.frameLocator("iframe").getByText("新建画布", { exact: false }).first(),
  ).toBeVisible();
  await page.getByText("关闭画布体验").click();
  const standalone = await context.newPage();
  await standalone.goto("/sdk/demo.html");
  await standalone.getByText("新建画布", { exact: false }).first().click();
  await expect(
    standalone.getByText("添加节点", { exact: false }).first(),
  ).toBeVisible();
  await standalone.close();
  await page.setViewportSize({ width: 375, height: 800 });
  await page
    .getByRole("button", { name: "Web Component", exact: true })
    .click();
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
