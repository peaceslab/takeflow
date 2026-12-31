import { token75Limits } from "@/lib/video-limits";

// Public, fixed endpoint. Never forward a user's credentials or evaluate billing expressions.
export async function GET() {
  try {
    const response = await fetch("https://www.token75.com/api/pricing", {
      signal: AbortSignal.timeout(5000),
      redirect: "error",
      next: { revalidate: 3600 },
    });
    if (!response.ok) throw new Error();
    const rows = (await response.json()).data;
    if (!Array.isArray(rows)) throw new Error();
    const catalog = new Map();
    for (const row of rows) {
      if (
        typeof row?.model_name !== "string" ||
        !String(row.tags).includes("视频")
      )
        continue;
      const schema = row.billing_usage_schema;
      const second =
        Array.isArray(row.billing_plugin_variants) &&
        row.billing_plugin_variants.some(
          (item: { billing_usage_schema?: { seconds?: { unit?: string } } }) =>
            item?.billing_usage_schema?.seconds?.unit === "second",
        );
      catalog.set(row.model_name, {
        ...token75Limits({
          id: row.model_name,
          description: String(row.description ?? ""),
          second,
        }),
        ...(schema?.request_count
          ? { billing: "request" }
          : schema?.seconds
            ? { billing: "second" }
            : schema?.tokens
              ? { billing: "token" }
              : {}),
      });
    }
    if (!catalog.size) throw new Error();
    return Response.json(Object.fromEntries(catalog));
  } catch {
    return Response.json({ error: "暂时无法同步视频规格" }, { status: 503 });
  }
}
