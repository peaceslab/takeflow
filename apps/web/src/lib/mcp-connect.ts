import { createMCPClient } from "@ai-sdk/mcp";
import type { ToolSet } from "ai";
import { MCP_SERVER_LIMIT, type McpServerPayload } from "./mcp-servers";

const CONNECT_TIMEOUT_MS = 20_000;
const TOOL_LIMIT = 48;
const RESERVED_TOOL_NAMES = new Set([
  "ask_user",
  "analyze_image",
  "generate_image",
  "generate_video",
  "add_text_node",
  "read_canvas",
  "edit_canvas",
  "manage_canvas",
]);

export type McpListedTool = {
  name: string;
  description: string;
  readOnly: boolean;
};

export type OpenedMcpTools = {
  tools: ToolSet;
  approvals: Record<string, { type: "user-approval"; reason: string }>;
  labels: Record<string, string>;
  notes: string[];
  close: () => Promise<void>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export function parseMcpUrl(raw: string) {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error("请填写完整的 MCP 地址");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("MCP 地址只支持 http 或 https");
  }
  return url.toString();
}

export function parseMcpHeaders(token?: string, headersText?: string) {
  const headers: Record<string, string> = {};
  const bearer = token?.trim();
  if (bearer) {
    headers.Authorization = /^bearer\s+/i.test(bearer) ? bearer : `Bearer ${bearer}`;
  }
  for (const line of (headersText || "").split(/\r?\n/)) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const index = text.indexOf(":");
    if (index <= 0) throw new Error(`请求头格式不对：${text}`);
    const name = text.slice(0, index).trim();
    const value = text.slice(index + 1).trim();
    if (!name) throw new Error("请求头名称不能为空");
    headers[name] = value;
  }
  return headers;
}

export function sanitizeMcpServerPayloads(raw: unknown): McpServerPayload[] {
  if (!Array.isArray(raw)) return [];
  const servers: McpServerPayload[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!url) continue;
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `mcp-${servers.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    servers.push({
      id,
      name: (typeof rec.name === "string" && rec.name.trim()) || "远程 MCP",
      url,
      token: typeof rec.token === "string" ? rec.token : undefined,
      headers: typeof rec.headers === "string" ? rec.headers : undefined,
    });
    if (servers.length >= MCP_SERVER_LIMIT) break;
  }
  return servers;
}

function slugToolPart(value: string) {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || "tool";
}

function uniqueToolName(serverName: string, toolName: string, used: Set<string>) {
  const base = `${slugToolPart(serverName)}__${slugToolPart(toolName)}`.slice(0, 64);
  let name = RESERVED_TOOL_NAMES.has(base) ? `${base}_mcp` : base;
  let index = 2;
  while (used.has(name)) {
    const suffix = `_${index}`;
    name = `${base.slice(0, 64 - suffix.length)}${suffix}`;
    index += 1;
  }
  used.add(name);
  return name;
}

async function connectServer(server: McpServerPayload) {
  const url = parseMcpUrl(server.url);
  const headers = parseMcpHeaders(server.token, server.headers);
  return createMCPClient({
    clientName: "TakeFlow",
    transport: {
      type: "http",
      url,
      headers,
      redirect: "error",
    },
    initializationOptions: { timeout: CONNECT_TIMEOUT_MS },
  });
}

export async function testRemoteMcp(server: McpServerPayload) {
  const client = await connectServer(server);
  try {
    const listed = await client.listTools({ options: { timeout: CONNECT_TIMEOUT_MS } });
    const tools: McpListedTool[] = listed.tools.map((tool) => ({
      name: tool.name,
      description: tool.description || "",
      readOnly: tool.annotations?.readOnlyHint === true,
    }));
    return {
      serverName: client.serverInfo?.title || client.serverInfo?.name || server.name,
      tools,
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}

function wrapTool(
  toolDef: ToolSet[string],
  label: string,
  onStatus?: (text: string) => void,
): ToolSet[string] {
  const execute = toolDef.execute;
  if (!execute) return toolDef;
  return {
    ...toolDef,
    execute: async (input, options) => {
      onStatus?.(`正在调用 ${label}…`);
      return execute(input, options);
    },
  };
}

export async function openRemoteMcpTools(
  servers: McpServerPayload[],
  onStatus?: (text: string) => void,
): Promise<OpenedMcpTools> {
  const clients: Array<Awaited<ReturnType<typeof createMCPClient>>> = [];
  const tools: ToolSet = {};
  const approvals: OpenedMcpTools["approvals"] = {};
  const labels: Record<string, string> = {};
  const notes: string[] = [];
  const used = new Set(RESERVED_TOOL_NAMES);

  const close = async () => {
    await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
  };

  try {
    for (const server of servers) {
      if (Object.keys(tools).length >= TOOL_LIMIT) break;
      try {
        onStatus?.(`正在连接 ${server.name}…`);
        const client = await connectServer(server);
        clients.push(client);
        const listed = await client.listTools({ options: { timeout: CONNECT_TIMEOUT_MS } });
        const converted = client.toolsFromDefinitions(listed);
        if (client.instructions?.trim()) {
          notes.push(`${server.name}：${client.instructions.trim()}`);
        }
        for (const definition of listed.tools) {
          if (Object.keys(tools).length >= TOOL_LIMIT) break;
          const source = converted[definition.name];
          if (!source) continue;
          const key = uniqueToolName(server.name, definition.name, used);
          const label = `${server.name} · ${definition.title || definition.name}`;
          tools[key] = wrapTool(source as ToolSet[string], label, onStatus);
          labels[key] = label;
          if (definition.annotations?.readOnlyHint !== true) {
            approvals[key] = {
              type: "user-approval",
              reason: `即将调用 ${label}，请确认后再执行`,
            };
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "连接失败";
        notes.push(`${server.name} 未能连接：${message}`);
        onStatus?.(`正在连接 ${server.name}，未能连上`);
      }
    }
    return { tools, approvals, labels, notes, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export function summarizeMcpInput(value: unknown) {
  if (value == null) return "无参数";
  if (typeof value === "string") return value.trim() || "无参数";
  try {
    const text = JSON.stringify(value, null, 2);
    return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
  } catch {
    return "参数无法展示";
  }
}
