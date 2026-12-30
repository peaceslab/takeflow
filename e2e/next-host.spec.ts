import { test, expect } from "@playwright/test";
import { build } from "esbuild";
import { resolve } from "node:path";

test("Next host owns history, project deep link and reload", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:3482/boards");
  await page.getByText("新建画布", { exact: false }).click();
  await expect(page).toHaveURL(/boards\/[\w-]+$/);
  await page.getByLabel("画布名称").fill("Night shoot");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await page.getByText("添加节点", { exact: false }).click();
  await expect(page.getByLabel("模型")).toContainText("Aurora");
  await page.getByText("返回", { exact: false }).click();
  await expect(page).toHaveURL(/\/boards$/);
  await expect(page.getByText("Night shoot")).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("画布名称")).toHaveValue("Night shoot");
  await page.reload();
  await expect(page.getByLabel("模型")).toContainText("Aurora");
  await page.goForward();
  await expect(page.getByText("Night shoot")).toBeVisible();
  expect(errors).toEqual([]);
});

test("public iframe client mounts, negotiates, imports, inserts, saves and destroys", async ({
  page,
}) => {
  await page.goto("/embed/library");
  const bundle = await build({
    stdin: {
      resolveDir: resolve("examples/react-basic"),
      contents:
        'import {connectFrame} from "@takeflow/react/embed";import {createProject} from "@takeflow/react/core"; window.runFrame=async function(){const f=document.createElement("iframe");f.src="/embed";document.body.append(f);const client=connectFrame(f,location.origin);await client.init();const id=await client.call("import",JSON.stringify(createProject("iframe")));await client.call("open",id);await client.call("insert",{id:"one",name:"one",kind:"image"});await client.call("save");const doc=JSON.parse(await client.call("export"));client.destroy();return [doc.name,doc.nodes.length,doc.assets[0].id,f.isConnected]}',
    },
    bundle: true,
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  expect(
    await page.evaluate(() =>
      (window as unknown as { runFrame(): Promise<unknown> }).runFrame(),
    ),
  ).toEqual(["iframe", 1, "one", false]);
});
