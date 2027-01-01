import { expect, test } from "@playwright/test";

test("bulk model selection respects search and persists across channel and overview", async ({
  page,
}) => {
  await page.goto("/?view=settings");
  const token75 = page.getByText("Token75", { exact: true }).first();
  await token75.click();
  for (const id of ["video-batch-A", "video-batch-B", "image-other"]) {
    await page.getByRole("button", { name: "手动添加", exact: true }).click();
    await page.getByPlaceholder(/模型 ID，与渠道文档/).fill(id);
    await page.getByRole("button", { name: "添加", exact: true }).click();
  }
  const toggle = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const model = (id: string) =>
    page.getByRole("switch", { name: "启用 " + id, exact: true });
  const search = page.getByPlaceholder("搜索模型名称或 ID");
  await search.fill("video-batch");
  await expect(model("video-batch-A")).not.toBeChecked();
  await toggle("一键全选").click();
  await expect(page.getByRole("alert").filter({hasText:"API Key"})).toBeVisible();
  await expect(model("video-batch-A")).not.toBeChecked();
  await page.locator("input[type=password]").first().fill("mock");
  await page.getByRole("switch", { name: "启用 Token75", exact: true }).click();
  await search.fill("");
  await model("image-other").click();
  await search.fill("video-batch");
  await toggle("一键全选").click();
  await toggle("取消全选").click();
  await expect(model("video-batch-A")).not.toBeChecked();
  await toggle("一键全选").click();
  await expect(model("video-batch-B")).toBeChecked();
  await search.fill("missing-id");
  await expect(toggle("一键全选")).toBeDisabled();
  await page.getByText("已添加模型", { exact: true }).first().click();
  await page.getByPlaceholder("搜索渠道或模型").fill("video-batch");
  await toggle("取消全选").click();
  await expect(model("video-batch-B")).not.toBeChecked();
  await expect(
    page.getByText("匹配范围已启用 0/2", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "已保存" }),
  ).toBeVisible();
  const stored = () =>
    page.evaluate(
      () =>
        new Promise<boolean[]>((resolve, reject) => {
          const req = indexedDB.open("takeflow");
          req.onsuccess = () => {
            const db = req.result;
            const get = db
              .transaction("settings")
              .objectStore("settings")
              .get("channels");
            get.onsuccess = () => {
              resolve(
                get.result.value.token75.models.map(
                  (m: { enabled: boolean }) => m.enabled,
                ),
              );
              db.close();
            };
            get.onerror = () => reject(get.error);
          };
        }),
    );
  await expect.poll(stored).toEqual([false, false, true]);
  await page.reload();
  await token75.click();
  await expect(model("image-other")).toBeChecked();
  await expect(model("video-batch-B")).not.toBeChecked();
  await toggle("一键全选").click();
  await expect(model("video-batch-A")).toBeChecked();
  await expect(model("video-batch-B")).toBeChecked();
});

test("channels start empty and local models require explicit activation", async ({ page }) => {
  await page.route("**/api/ollama/models", route => route.fulfill({
    json: { ok: true, models: [{ id: "test-local", name: "Test local" }] },
  }));
  await page.route("**/api/comfyui/models", route => route.fulfill({ json: { ok: true } }));
  await page.goto("/?view=settings");
  const toggle = (name: string) => page.getByRole("switch", { name: "启用 " + name, exact: true });
  await page.getByText("已添加模型", { exact: true }).first().click();
  await expect(page.getByText(/还没有添加模型/)).toBeVisible();
  await toggle("Token75").click();
  await expect(toggle("Token75")).not.toBeChecked();
  await expect(page.getByRole("alert").filter({ hasText: "API Key" })).toBeVisible();
  for (const name of ["Ollama", "ComfyUI"]) {
    await toggle(name).click();
    await expect(toggle(name)).not.toBeChecked();
    await expect(page.getByRole("alert").filter({ hasText: "测试" })).toBeVisible();
    const testButton = page.getByRole("button", { name: "测试连接", exact: true });
    await testButton.click();
    await expect(page.getByText(/连接成功/).first()).toBeVisible();
    await expect(toggle(name)).not.toBeChecked();
    await toggle(name).click();
    await expect(toggle(name)).toBeChecked();
    if (name === "Ollama") {
      await expect(toggle("Test local")).not.toBeChecked();
      await toggle("Test local").click();
      await testButton.click();
      await expect(toggle("Test local")).toBeChecked();
    } else {
      await page.getByRole("button", { name: "添加工作流" }).click();
      await expect(toggle("新工作流")).not.toBeChecked();
      await toggle("新工作流").click();
      await expect(toggle("新工作流")).not.toBeChecked();
      await page.getByPlaceholder(/粘贴 API 格式/).fill('{"3":{"class_type":"KSampler"}}');
      await toggle("新工作流").click();
      await expect(toggle("新工作流")).toBeChecked();
    }
    await toggle(name).click();
    await expect(toggle(name)).not.toBeChecked();
    await page.getByPlaceholder(/127.0.0.1:/).fill("http://127.0.0.1:12345");
    await toggle(name).click();
    await expect(toggle(name)).not.toBeChecked();
  }
});

test("legacy presets stay out of the catalog and clearing credentials disables access", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("takeflow.channels", JSON.stringify({
    token75: { enabled: true, apiKey: "mock", models: [
      { id: "legacy-auto", source: "preset", enabled: true },
      { id: "my-model", source: "manual", enabled: true },
    ] },
  })));
  await page.goto("/?view=settings");
  const toggle = (name: string) => page.getByRole("switch", { name: "启用 " + name, exact: true });
  await page.getByText("Token75", { exact: true }).first().click();
  await expect(toggle("my-model")).toBeChecked();
  await expect(toggle("legacy-auto")).toHaveCount(0);
  await page.locator("input[type=password]").first().fill(" ");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(toggle("Token75")).not.toBeChecked();
  await expect(toggle("my-model")).not.toBeChecked();
  await page.getByText("已添加模型", { exact: true }).first().click();
  await toggle("my-model").click();
  await expect(toggle("my-model")).not.toBeChecked();
  await expect(page.getByRole("alert").filter({ hasText: "API Key" })).toBeVisible();
  await page.getByRole("button", { name: "添加渠道", exact: true }).click();
  await toggle("自定义渠道").click();
  await expect(toggle("自定义渠道")).not.toBeChecked();
  await page.getByPlaceholder("https://api.openai.com/v1").fill("https://example.invalid/v1");
  await page.locator("input[type=password]").first().fill("mock");
  await toggle("自定义渠道").click();
  await expect(toggle("自定义渠道")).toBeChecked();
});

test("built-in channel order and OpenAI model opt-in", async ({ page }) => {
  await page.route("**/api/openai/models", route => {
    expect(route.request().postDataJSON()).toMatchObject({ baseUrl: "https://api.openai.com/v1", apiKey: "mock" });
    return route.fulfill({ json: { ok: true, models: [{ id: "gpt-mock" }] } });
  });
  await page.goto("/?view=settings");
  await expect(page.locator(".tf-channel-tile button > span.truncate")).toHaveText([
    "已添加模型", "OpenRouter", "fal.ai", "Replicate", "火山方舟", "阿里云百炼", "OpenAI",
    "Google Gemini", "可灵", "Token75", "漫剧猫", "Ollama", "ComfyUI",
  ]);
  await page.getByRole("button", { name: "OpenAI", exact: true }).click();
  const channel = page.getByRole("switch", { name: "启用 OpenAI", exact: true });
  await channel.click();
  await expect(channel).not.toBeChecked();
  await page.locator("input[type=password]").first().fill("mock");
  await channel.click();
  await expect(channel).toBeChecked();
  await page.getByRole("button", { name: "拉取模型列表" }).click();
  const model = page.getByRole("switch", { name: "启用 gpt-mock" });
  await expect(model).toBeVisible();
  await expect(model).not.toBeChecked();
  await model.click();
  await expect(model).toBeChecked();
});
