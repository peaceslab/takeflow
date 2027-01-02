import { test, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

async function enableMockChat(page: Page) {
  await page.addInitScript(() => localStorage.setItem("takeflow.channels", JSON.stringify({
    ollama: { enabled: true, lastOkAt: 1, models: [{ enabled: true, id: "mock", name: "Local mock" }] },
  })));
}

async function library(page: Page) {
  await page.goto("/");
  await page.getByTitle("画布", { exact: true }).first().click();
  await expect(page.getByText("点击「新建画布」", { exact: false })).toBeVisible();
}
async function create(page: Page) {
  await page.getByText("新建画布", { exact: true }).click();
  await expect(page.getByText("双击画布", { exact: true })).toBeVisible();
}
const nodes = (page: Page) => page.locator(".react-flow__node");
async function backup(page: Page) {
  await page.goto("/");
  await page.getByTitle("设置", { exact: true }).first().click();
  await page.getByRole("tab", { name: "画布备份", exact:true }).click();
}

test("independent tabs preserve both projects and saved nodes", async ({ page, context }) => {
  const b = await context.newPage();
  await library(page);
  await library(b);
  await page.bringToFront();
  await create(page);
  await expect(page.getByText("＋ 添加节点", { exact: true })).toHaveCount(0);
  await expect(page.getByText("← 画布", { exact: true })).toHaveCount(0);
  await page.getByRole("button", {name: "打开菜单", exact: true}).click();
  await expect(page.getByText("返回画布列表", {exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.dblclick(420, 260);
  await page.getByRole("dialog").getByRole("button",{name:/^文本/}).click();
  await expect(nodes(page)).toHaveCount(1);
  await page.mouse.click(1100, 750);
  await page.keyboard.press("Control+z");
  await expect(nodes(page)).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByText("本机自动保存")).toBeVisible();
  await page.reload();
  await expect(nodes(page)).toHaveCount(1);
  await b.bringToFront();
  await create(b);
  await page.bringToFront();
  await page.reload();
  await expect(nodes(page)).toHaveCount(1);
  await b.goto(page.url());
  await expect(b.getByText("此画布暂时无法编辑")).toBeVisible();
});

for (const title of ["咖啡广告", "品牌视觉", "旅行旁白"]) {
  test("offline sample " + title, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (r.method() === "POST" && r.url().includes("/api/generate/")) errors.push("unexpected generation"); });
    await page.goto("/");
    await page.getByRole("button", { name: new RegExp(title) }).click();
    await expect(nodes(page).first()).toBeVisible();
    await expect(page.locator(".react-flow__edge").first()).toBeAttached();
    await page.reload();
    await expect(nodes(page).first()).toBeVisible();
    await expect(page.locator(".react-flow__edge").first()).toBeAttached();
    await expect.poll(async () => (await nodes(page).first().boundingBox())?.y).toBeGreaterThan(95);
    if (title === "咖啡广告") {
      await expect(nodes(page)).toHaveCount(9);
      await expect(page.locator(".react-flow__edge")).toHaveCount(6);
    }
    await page.waitForTimeout(650);
    if (process.env.TF_SCREENSHOTS && title === "咖啡广告") await page.screenshot({ path: "docs/screenshots/canvas.png" });
    expect(errors).toEqual([]);
  });
}

test("image panel previews its connected text reference", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /咖啡广告/ }).click();
  await page.locator(".react-flow__node-imageNode").first().click();
  const reference = page.getByRole("button", { name: /定位前置节点.*清晨豆香/ });
  await expect(reference).toBeVisible();
  expect(await reference.evaluate((el) => [el.offsetWidth, el.offsetHeight])).toEqual([48, 48]);
  await reference.hover();
  await expect(page.getByRole("tooltip")).toContainText("逆光穿过木窗");
});

async function uploadLogo(page: Page) {
  await library(page);
  await create(page);
  await page.mouse.dblclick(280, 240);
  await page.getByRole("dialog").getByRole("button",{name:/^上传/}).click();
  const reference = await page.request.get("/api/brand/reference");
  expect(reference.headers()["content-type"]).toContain("image/png");
  await page.locator("input[type=file]").last().setInputFiles({
    name: "brand-reference.png", mimeType: "image/png", buffer: await reference.body(),
  });
  await expect(page.locator(".react-flow__node img").first()).toBeVisible();
  // Local previews may render before the upload command commits to IndexedDB.
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("takeflow-canvas");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise<boolean>((resolve, reject) => {
        const req = db.transaction("snapshot").objectStore("snapshot").get("main");
        req.onsuccess = () => resolve(JSON.stringify(req.result?.nodes ?? []).includes("/api/canvas/local-files/"));
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  })).toBe(true);
  await page.reload();
  await expect(page.locator(".react-flow__node img").first()).toBeVisible();
}

test("backup and restore a local image into another browser context", async ({ page, browser }, info) => {
  await uploadLogo(page);
  const url = page.url();
  await backup(page);
  const download = page.waitForEvent("download", { timeout: 10000 });
  await page.getByText("导出全部画布").click();
  const file = info.outputPath("example.takeflow");
  await (await download).saveAs(file);
  const other = await browser.newPage({ baseURL: info.project.use.baseURL });
  try {
    await backup(other);
    await other.locator("input[accept='.takeflow']").setInputFiles({ name: "broken.takeflow", mimeType: "application/octet-stream", buffer: Buffer.from([1,2]) });
    await expect(other.getByText("文件不完整")).toBeVisible();
    await other.locator("input[accept='.takeflow']").setInputFiles(file);
    await other.getByText("确认恢复").click();
    await expect(other.getByText(/恢复成功/)).toBeVisible();
    await other.locator("input[accept='.takeflow']").setInputFiles(file);
    await other.getByText("确认恢复").click();
    await expect(other.getByRole("status").filter({hasText:/存在重复项目或素材.*原数据未修改/})).toBeVisible();
    await other.goto(url);
    await expect.poll(() => other.locator(".react-flow__node img").first().evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  } finally { await other.close(); }
});

test("brand, favicon and narrow home", async ({ page }) => {
  await page.goto("/");
  const mark = page.locator(".tf-mark").first();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(mark).toHaveCSS("background-image", /takeflow-logo\.svg/);
    await mark.hover();
    await expect(mark).toHaveCSS("background-image", /takeflow-logo\.svg/);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/takeflow-icon.svg");
  }
  await page.mouse.move(600, 30);
  await page.getByText("咖啡广告").waitFor();
  await page.waitForTimeout(400);
  if (process.env.TF_SCREENSHOTS) await page.screenshot({ path: "docs/screenshots/home.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByText("咖啡广告")).toBeVisible();
  await expect(page.getByLabel("展开侧栏")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if (process.env.TF_SCREENSHOTS) await page.screenshot({ path: "test-results/mobile.png" });
});

test("concurrent retries and a completed retry use only one billable call", async ({ request }) => {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({data: [{url:"https://example.invalid/result.png"}]}));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("mock did not start");
    const data = { protocol: "openai-images", model: "gpt-image-1", apiKey: "dummy", jobId: randomUUID(),
      baseUrl: "http://127.0.0.1:" + addr.port, prompt: "sample" };
    const send = (prompt = data.prompt) => request.post("/api/generate/image", { data: { ...data, prompt } });
    for (const r of await Promise.all([send(), send()])) expect(r.status()).toBe(200);
    await expect.poll(async () => (await (await request.get("/api/generate/jobs?id=" + data.jobId)).json()).status).toBe("completed");
    expect((await send()).status()).toBe(200);
    expect((await send("changed")).status()).toBe(409);
    expect(calls).toBe(1);
  } finally { server.close(); }
});
test("channel settings persist locally and stay out of canvas exports", async ({ page }) => {
  const marker = "test-" + randomUUID();
  await page.goto("/?view=settings");
  await page.getByText("漫剧猫", {exact: true}).first().click();
  const secret = page.locator("input[type=password]").first();
  await secret.fill(marker);
  await page.getByRole("button", {name:"保存", exact:true}).first().click();
  await expect(page.getByText("已保存", { exact: true }).first()).toBeVisible();
  await page.reload();
  await page.getByText("漫剧猫", {exact: true}).first().click();
  await expect(secret).toHaveValue(marker);
  await page.getByRole("tab", { name: "画布备份", exact:true }).click();
  const download = page.waitForEvent("download");
  await page.getByText("导出全部画布").click();
  const {readFile} = await import("node:fs/promises");
  const bytes = await readFile(await (await download).path());
  expect(bytes.includes(Buffer.from(marker))).toBe(false);
});

test("channel connectivity does not report errors as successful models", async ({ request }) => {
  let status = 500;
  const server = createServer((req,res) => {
    res.writeHead(status, {"content-type":"application/json"});
    res.end(JSON.stringify({code: status}));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("mock did not start");
    const data = { baseUrl: "http://127.0.0.1:" + addr.port, apiKey:"dummy" };
    for (status of [500, 401, 200]) {
      const response = await request.post("/api/manju/test", {data});
      expect((await response.json()).ok).toBe(status === 200);
    }
  } finally { server.close(); }
});

test("canvas agent sends the selected upload as a readable image", async ({ page }) => {
  await enableMockChat(page);
  await page.route("**/api/agent", route => route.fulfill({
    contentType: "text/event-stream",
    body: 'event: delta\ndata: {"text":"已收到图片"}\n\nevent: done\ndata: {}\n\n',
  }));
  await uploadLogo(page);
  await page.locator(".react-flow__node img").first().click();
  await page.getByRole("button", { name: "与 AI 对话" }).click();
  const input = page.locator('.tf-editor[role="textbox"][contenteditable="true"]');
  await input.press("Control+End");
  await input.pressSequentially("这个节点是什么");
  const request = page.waitForRequest("**/api/agent");
  await input.press("Enter");
  const turn = (await request).postDataJSON().messages.at(-1);
  expect(turn.attachments?.[0]?.dataUrl?.slice(0, 30)).toMatch(/^data:image\/png;base64,iVBOR/);
  const preview = page.locator('img[alt="brand-reference"]');
  const checkPreview = async () => {
    await expect.poll(() => preview.evaluateAll(images => images.some(img =>
      img instanceof HTMLImageElement && img.naturalWidth > 0 && !img.closest(".react-flow__node")
    ))).toBe(true);
  };
  await checkPreview();
  await expect(page.getByText("已收到图片", { exact: true })).toBeVisible();

  // Recreate the serialized URL saved by older clients in this isolated browser.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("takeflow");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("settings", "readwrite");
      const store = tx.objectStore("settings");
      const req = store.get("canvas-agent:" + location.pathname.split("/").pop());
      req.onsuccess = () => {
        const row = req.result;
        row.value.messages[0].attachments[0].dataUrl = JSON.stringify([{ url: "/api/brand/reference" }]);
        store.put(row);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await expect(nodes(page).first()).toBeVisible();
  const entry = page.getByRole("button", { name: "与 AI 对话" });
  if (await entry.getAttribute("aria-expanded") === "false") await entry.click();
  await checkPreview();
});

test("zoom shortcuts fit the selection and restore the storyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /咖啡广告/ }).click();
  await expect(nodes(page)).toHaveCount(9);
  const viewport = page.locator(".react-flow__viewport").first();
  const scale = () => viewport.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
  await page.keyboard.press("Shift+Digit1");
  await expect.poll(scale).toBeLessThan(1);
  await page.waitForTimeout(350);
  const fitted = await scale();
  await nodes(page).first().click();
  await page.keyboard.press("Shift+Digit2");
  await expect.poll(scale).toBeGreaterThan(fitted + 0.1);
  await page.keyboard.press("Shift+Digit1");
  await expect.poll(scale).toBeCloseTo(fitted, 2);
});

test("Studio canvas text adapter reuses one mock receipt",async({page})=>{
let count=0
await page.route("**/api/ollama/chat",route=>{count++;return route.fulfill({json:{ok:true,content:"mock storyboard"}})})
await enableMockChat(page);
await library(page)
await create(page)
const id=await page.evaluate(async()=>{
const body=JSON.stringify({taskId:"local-"+crypto.randomUUID(),prompt:"story",provider:"ollama::mock",nodeId:"a"})
const send=()=>fetch("/api/canvas/generate/text",{method:"POST",body}).then(r=>r.json())
const [a,b]=await Promise.all([send(),send()])
if(!a.data?.taskId||a.data.taskId!==b.data?.taskId)throw Error("Missing shared receipt")
return a.data.taskId
})
await expect.poll(()=>page.evaluate(async id=>(await (await fetch("/api/canvas/tasks/"+id)).json()).data.items?.[0]?.metadata?.content,id)).toBe("mock storyboard")
expect(count).toBe(1)
})

test("agent previews a linked workflow, applies it as one group and updates only the requested node", async ({page}) => {
  await enableMockChat(page);
  await page.route("**/api/agent", async route => {
    const { graph } = route.request().postDataJSON();
    const target = graph.nodes.find((n:{type:string})=>n.type==="textNode");
    const edit = target ? {
      create:[],update:[{id:target.id,content:"黄昏咖啡馆"}],connect:[],
    } : {
      create:[
        {id:"new_script",type:"textNode",name:"脚本",content:"清晨咖啡馆"},
        {id:"new_image",type:"imageNode",name:"首帧",content:"晨光"},
        {id:"new_video",type:"videoNode",name:"成片",content:"缓慢推进"},
      ],
      update:[],
      connect:[{source:"new_script",target:"new_image"},{source:"new_image",target:"new_video"}],
    };
    await route.fulfill({contentType:"text/event-stream",body:
      `event: canvas_edit\ndata: ${JSON.stringify({edit})}\n\nevent: done\ndata: {"content":"请检查方案"}\n\n`});
  });
  await library(page);
  await create(page);
  await page.getByRole("button", { name: "与 AI 对话" }).click();
  const input = page.locator('.tf-editor[role="textbox"][contenteditable="true"]');
  const apply = page.getByRole("button",{name:"应用到画布"});
  await input.fill("搭建咖啡广告工作流");
  await input.press("Enter");
  await expect(apply).toBeVisible();
  await expect(nodes(page)).toHaveCount(0);
  await apply.click();
  await expect(nodes(page)).toHaveCount(4);
  await expect(page.locator(".react-flow__edge")).toHaveCount(2);
  await input.fill("改为黄昏");
  await input.press("Enter");
  await expect(apply).toBeVisible();
  await expect(nodes(page).filter({hasText:"清晨咖啡馆"})).toHaveCount(1);
  await apply.click();
  await expect(nodes(page).filter({hasText:"黄昏咖啡馆"})).toHaveCount(1);
  await page.mouse.click(100,650);
  await page.keyboard.press("Control+z");
  await expect(nodes(page).filter({hasText:"清晨咖啡馆"})).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(nodes(page)).toHaveCount(0);
});

test("interrupted canvas stream keeps partial text and discards uncommitted edits", async ({page}) => {
  await enableMockChat(page);
  await page.route("**/api/agent", route => route.fulfill({
    contentType:"text/event-stream",
    body: 'event: delta\r\ndata: {"text":"部分回复"}\r\n\r\nevent: canvas_edit\r\ndata: {"edit":{"create":[{"id":"new_a","name":"草案","type":"textNode","content":"未完成"}],"update":[],"connect":[]}}\r\n\r\n',
  }));
  await library(page);
  await create(page);
  await page.getByRole("button",{name:"与 AI 对话"}).click();
  const prompt=page.getByRole("button",{name:/搭建三镜咖啡广告/});
  await expect(prompt).toBeEnabled();
  await prompt.click();
  await page.getByRole("button",{name:"发送",exact:true}).click();
  const alert=page.getByRole("dialog").getByRole("alert");
  await expect(alert).toContainText("部分回复");
  await expect(alert).toContainText("连接中断");
  await expect(page.getByRole("button",{name:"应用到画布"})).toHaveCount(0);
  await expect(nodes(page)).toHaveCount(0);
});
