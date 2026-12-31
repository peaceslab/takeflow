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
