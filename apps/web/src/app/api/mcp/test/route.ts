import { NextResponse } from "next/server";
import { sanitizeMcpServerPayloads, testRemoteMcp } from "@/lib/mcp-connect";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const [server] = sanitizeMcpServerPayloads([
    {
      id: "test",
      name: typeof body?.name === "string" ? body.name : "远程 MCP",
      url: typeof body?.url === "string" ? body.url : "",
      token: typeof body?.token === "string" ? body.token : "",
      headers: typeof body?.headers === "string" ? body.headers : "",
    },
  ]);
  if (!server) {
    return NextResponse.json({ ok: false, error: "请填写 MCP 地址" }, { status: 400 });
  }
  try {
    const result = await testRemoteMcp(server);
    return NextResponse.json({
      ok: true,
      serverName: result.serverName,
      tools: result.tools,
    });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      error: error instanceof Error ? error.message : "连接失败",
    });
  }
}
