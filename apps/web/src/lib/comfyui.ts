/**
 * 本机 ComfyUI 的对接工具。ComfyUI 是 aiohttp 服务，默认监听 127.0.0.1:8188，
 * 没有 API Key，出图靠「工作流 JSON」（在 ComfyUI 里用「Save (API Format)」导出）。
 */

export const COMFYUI_DEFAULT_BASE_URL = "http://127.0.0.1:8188";

/** 本机服务不需要鉴权，用固定占位值让通用的「填地址 + 密钥」链路通过。 */
export const COMFYUI_API_KEY = "comfyui";

/** 工作流里可写的占位符，写的时候保持外层引号，例如 "text": "{{prompt}}"。 */
export const COMFYUI_PROMPT_TOKEN = "{{prompt}}";
export const COMFYUI_NEGATIVE_TOKEN = "{{negative_prompt}}";
export const COMFYUI_SEED_TOKEN = "{{seed}}";

export function splitComfyuiBase(baseUrl?: string) {
  const raw = (baseUrl || COMFYUI_DEFAULT_BASE_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("ComfyUI 地址无效，请填写 http://127.0.0.1:8188 这类完整 URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("ComfyUI 地址只支持 http 或 https");
  }
  return { origin: `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, "") };
}

/** 转义成能塞进 JSON 字符串里的内容，保留外层引号由工作流自己写。 */
function escapeJsonString(value: string) {
  return JSON.stringify(value).slice(1, -1);
}

export function randomComfySeed() {
  return Math.floor(Math.random() * 1_000_000_000_000_000);
}

/** 把占位符换成真实值；工作流里没写占位符就原样提交。 */
export function fillComfyWorkflow(json: string, values: { prompt: string; seed?: number }) {
  return json
    .replaceAll(COMFYUI_PROMPT_TOKEN, escapeJsonString(values.prompt))
    .replaceAll(COMFYUI_NEGATIVE_TOKEN, "")
    .replaceAll(COMFYUI_SEED_TOKEN, String(values.seed ?? randomComfySeed()));
}

export function parseComfyWorkflow(json: string) {
  const text = json.trim();
  if (!text) return { ok: false as const, error: "工作流是空的" };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      ok: false as const,
      error: "不是合法的 JSON，请在 ComfyUI 里用「Save (API Format)」导出后再贴",
    };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false as const, error: "顶层应该是一个以节点 ID 为键的对象" };
  }
  return { ok: true as const, graph: data as Record<string, unknown> };
}

type ObjectInfoNode = { input?: { required?: Record<string, unknown> } };

function ckptNamesFrom(raw: unknown, nodeClass: string) {
  const info = (raw as Record<string, unknown> | null)?.[nodeClass] as ObjectInfoNode | undefined;
  const spec = info?.input?.required?.ckpt_name;
  const list = Array.isArray(spec) ? spec[0] : undefined;
  return Array.isArray(list) ? list : [];
}

/** 从 /object_info 里读出本机 checkpoint 文件名（供用户对照，不自动导入）。 */
export function normalizeComfyCheckpoints(raw: unknown): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const nodeClass of ["CheckpointLoaderSimple", "CheckpointLoader"]) {
    for (const item of ckptNamesFrom(raw, nodeClass)) {
      if (typeof item !== "string" || !item.trim() || seen.has(item)) continue;
      seen.add(item);
      names.push(item);
    }
  }
  return names;
}

export function comfyVersion(raw: unknown) {
  const stats = (raw as { system?: { comfyui_version?: unknown } } | null)?.system;
  const version = stats?.comfyui_version;
  return typeof version === "string" ? version : "";
}

/** 一条「工作流即模型」的条目：用户自己贴 JSON 并标记它是出图还是出视频。 */
export type ComfyuiWorkflow = {
  enabled?: boolean;
  id: string;
  name: string;
  capability: "image" | "video";
  json: string;
  note?: string;
};

export function createComfyWorkflow(): ComfyuiWorkflow {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? `comfy-${crypto.randomUUID()}`
      : `comfy-${Date.now().toString(36)}`;
  return { id, name: "新工作流", capability: "image", json: "" };
}

function normalizeComfyWorkflow(raw: unknown): ComfyuiWorkflow | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<ComfyuiWorkflow>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  if (!id) return null;
  const name = typeof rec.name === "string" ? rec.name.trim() : "";
  return {
    id,
    enabled: rec.enabled === true,
    name: name || "新工作流",
    capability: rec.capability === "video" ? "video" : "image",
    json: typeof rec.json === "string" ? rec.json : "",
    note: typeof rec.note === "string" && rec.note.trim() ? rec.note.trim() : undefined,
  };
}

export function normalizeComfyWorkflows(raw: unknown): ComfyuiWorkflow[] {
  if (!Array.isArray(raw)) return [];
  const workflows: ComfyuiWorkflow[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const workflow = normalizeComfyWorkflow(item);
    if (!workflow || seen.has(workflow.id)) continue;
    seen.add(workflow.id);
    workflows.push(workflow);
  }
  return workflows;
}
