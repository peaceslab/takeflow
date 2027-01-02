import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";

test("Studio opens the official developer center in a separate tab", async ({
  page,
  context,
}) => {
  const url = "https://www.takeflow.ai/developers";
  await context.route(url, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>TakeFlow SDK</title>",
    }),
  );
  await page.goto("/");
  const link = page.getByRole("link", { name: "开发者接入" });
  await expect(link).toHaveAttribute("href", url);
  await expect(link).toHaveAttribute("rel", /noopener/);
  const opened = context.waitForEvent("page");
  await link.click();
  const tab = await opened;
  await expect(tab).toHaveURL(url);
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  await expect(page).toHaveURL(/\/$/);
});

test("old bookmarks still serve version-matched offline assets", async ({
  page,
  request,
}) => {
  await page.goto("/integration");
  await expect(page.getByRole("link", { name: /打开开发者中心/ })).toHaveAttribute(
    "href",
    "https://www.takeflow.ai/developers",
  );
  await expect(
    page.getByRole("heading", { name: "SDK 离线资料" }),
  ).toBeVisible();
  const manifest = await (await request.get("/sdk/manifest.json")).json();
  for (const path of await page
    .locator("a[download]")
    .evaluateAll((links) => links.map((a) => a.getAttribute("href")!))) {
    const response = await request.get(path);
    expect(response.ok()).toBe(true);
    if (path !== "/sdk/manifest.json")
      expect(
        createHash("sha256")
          .update(await response.body())
          .digest("hex"),
      ).toBe(manifest.sha256[path.slice(5)]);
  }
});
