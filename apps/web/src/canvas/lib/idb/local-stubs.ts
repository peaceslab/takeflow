/**
 * 画布里还没有本地实现的接口。列表类返回空数据，其余明确告诉用户本地版不支持。
 * 生图、生视频和任务查询在 local-generate.ts 处理。
 * 调色预设由本地目录提供。
 */

import {
  listLocalColorLutCategories,
  listLocalColorLutPresets,
  renderLocalColorLutCube,
} from "@canvas/lib/lut/localColorLutCatalog";

const NOT_SUPPORTED = "本地版暂不支持这个功能";

function ok(data: unknown) {
  return Response.json({ code: 200, data, message: "" });
}

function unavailable(message: string) {
  return Response.json({ code: 501, data: null, message, error: message }, { status: 501 });
}

const emptyPage = { items: [], total: 0, page: 1, pageSize: 20 };

export function handleLocalStub(parts: string[], method: string): Response {
  const [head] = parts;
  const path = parts.join("/");

  if (method === "GET") {
    if (head === "slash-commands") return ok({ categories: [], commands: [] });
    if (path === "color-luts") return ok(listLocalColorLutPresets());
    if (path === "color-luts/categories") return ok(listLocalColorLutCategories());
    if (head === "color-luts" && parts[1]) {
      const cube = renderLocalColorLutCube(parts[1]);
      if (!cube) {
        return Response.json({ code: 404, data: null, message: "调色预设不存在" }, { status: 404 });
      }
      return new Response(cube, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (path === "flow/canvas-jobs") return ok(emptyPage);
    if (path === "credits") {
      return ok({ balance: 0, frozen: 0, available: 0, totalEarned: 0, totalSpent: 0 });
    }
    if (path === "credits/payment-unlock") return ok({ unlockedByPayment: true });
    if (path === "credits/pricing") return ok([]);
    if (head === "credits" && parts[1] === "transactions") {
      return ok({ data: [], total: 0, page: 1, limit: 20, hasMore: false });
    }
  }

  return unavailable(NOT_SUPPORTED);
}
