import { persistedSetting } from "./persisted-setting";

export const MCP_SERVERS_CHANGED_EVENT = "takeflow-mcp-servers-changed";
export const MCP_SERVER_LIMIT = 32;

export const MCP_PRESETS = [
  { id: "feishu", name: "飞书", url: "https://mcp.feishu.cn/mcp", login: "token" },
  { id: "notion", name: "Notion", url: "https://mcp.notion.com/mcp", login: "token" },
  { id: "slack", name: "Slack", url: "https://mcp.slack.com/mcp", login: "token" },
  { id: "gmail", name: "Gmail", url: "https://gmailmcp.googleapis.com/mcp/v1", login: "token" },
  { id: "drive", name: "Google 云端硬盘", url: "https://drivemcp.googleapis.com/mcp/v1", login: "token" },
  { id: "calendar", name: "Google 日历", url: "https://calendarmcp.googleapis.com/mcp/v1", login: "token" },
  { id: "github", name: "GitHub", url: "https://api.githubcopilot.com/mcp/", login: "token" },
  { id: "linear", name: "Linear", url: "https://mcp.linear.app/mcp", login: "token" },
  { id: "atlassian", name: "Jira / Confluence", url: "https://mcp.atlassian.com/v2/mcp", login: "token" },
  { id: "figma", name: "Figma", url: "https://mcp.figma.com/mcp", login: "token" },
  { id: "canva", name: "Canva", url: "https://mcp.canva.com/mcp", login: "token" },
  { id: "stripe", name: "Stripe", url: "https://mcp.stripe.com", login: "token" },
  { id: "vercel", name: "Vercel", url: "https://mcp.vercel.com", login: "token" },
  { id: "supabase", name: "Supabase", url: "https://mcp.supabase.com/mcp", login: "token" },
  { id: "sentry", name: "Sentry", url: "https://mcp.sentry.dev/mcp", login: "token" },
  { id: "huggingface", name: "Hugging Face", url: "https://huggingface.co/mcp", login: "none" },
  { id: "context7", name: "Context7", url: "https://mcp.context7.com/mcp", login: "none" },
  { id: "deepwiki", name: "DeepWiki", url: "https://mcp.deepwiki.com/mcp", login: "none" },
  { id: "mslearn", name: "Microsoft Learn", url: "https://learn.microsoft.com/api/mcp", login: "none" },
] as const;

export type McpServer = {
  id: string;
  name: string;
  url: string;
  token: string;
  headers: string;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

export type McpServerPayload = {
  id: string;
  name: string;
  url: string;
  token?: string;
  headers?: string;
};

function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? `mcp-${crypto.randomUUID()}`
    : `mcp-${Date.now().toString(36)}`;
}

export function createMcpServer(preset?: { name: string; url: string }): McpServer {
  const now = Date.now();
  return {
    id: newId(),
    name: preset?.name || "远程 MCP",
    url: preset?.url || "",
    token: "",
    headers: "",
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function mcpServerReady(server?: Pick<McpServer, "url"> | null) {
  return Boolean(server?.url.trim());
}

export function mcpServerStatus(server: Pick<McpServer, "url" | "enabled">) {
  if (!server.url.trim()) return { ready: false, label: "未配置" };
  if (!server.enabled) return { ready: false, label: "待启用" };
  return { ready: true, label: "已启用" };
}

export function mcpPresetLogin(url: string) {
  return MCP_PRESETS.find((item) => item.url === url.trim())?.login;
}

function normalizeServer(raw: unknown): McpServer | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<McpServer>;
  const id = typeof item.id === "string" ? item.id.trim() : "";
  if (!id) return null;
  return {
    id,
    name: (typeof item.name === "string" && item.name.trim()) || "远程 MCP",
    url: typeof item.url === "string" ? item.url.trim() : "",
    token: typeof item.token === "string" ? item.token : "",
    headers: typeof item.headers === "string" ? item.headers : "",
    enabled: item.enabled !== false,
    createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
    updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : Date.now(),
  };
}

function builtinServers(): McpServer[] {
  const now = Date.now();
  return MCP_PRESETS.map((preset, index) => ({
    id: `mcp-preset-${preset.id}`,
    name: preset.name,
    url: preset.url,
    token: "",
    headers: "",
    enabled: false,
    createdAt: now + index,
    updatedAt: now,
  }));
}

function normalizeServers(raw: unknown): McpServer[] {
  if (!Array.isArray(raw) || raw.length === 0) return builtinServers();
  const seen = new Set<string>();
  const servers: McpServer[] = [];
  for (const item of raw) {
    const server = normalizeServer(item);
    if (!server || seen.has(server.id)) continue;
    seen.add(server.id);
    servers.push(server);
  }
  return servers.length ? servers.slice(0, MCP_SERVER_LIMIT) : builtinServers();
}

const mcpServers = persistedSetting({
  key: "mcp-servers",
  legacyKey: "takeflow.mcp-servers",
  changedEvent: MCP_SERVERS_CHANGED_EVENT,
  normalize: normalizeServers,
});

export const hydrateMcpServers = mcpServers.hydrate;

export function listMcpServers() {
  return mcpServers.get();
}

export function saveMcpServers(next: McpServer[]) {
  mcpServers.set(normalizeServers(next));
}

export function enabledMcpPayloads(): McpServerPayload[] {
  return mcpServers
    .get()
    .filter((server) => server.enabled && server.url.trim())
    .map((server) => ({
      id: server.id,
      name: server.name,
      url: server.url,
      token: server.token.trim() || undefined,
      headers: server.headers.trim() || undefined,
    }));
}
