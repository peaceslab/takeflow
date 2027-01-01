import { catalogModelName, channelDisplayName, modelOptions, selectionValue } from "./model-catalog";
import type { OllamaLocalModel } from "./ollama";
import { loadChannelSettings, type ChannelSettingsState } from "./settings-store";

/** custom 指按渠道 id 查地址的 OpenAI 兼容对话，火山方舟和自定义渠道都走这里。 */
export type ChatRoute = "manju" | "ollama" | "custom";

export type ChatParams = {
  /** manju、ark、ollama，或自定义渠道的 id。 */
  channel: string;
  model: string;
};

export const DEFAULT_CHAT_PARAMS: ChatParams = {
  channel: "manju",
  model: "tt-5.6-sol",
};

export type ChatMenuItem = {
  id: string;
  channel: string;
  model: string;
  label: string;
  desc: string;
  channelName: string;
};

export function chatRoute(params: Pick<ChatParams, "channel">): ChatRoute {
  if (params.channel === "manju" || params.channel === "ollama") {
    return params.channel;
  }
  return "custom";
}

export function chatSelectionId(params: ChatParams) {
  return selectionValue(params.channel, params.model);
}

export function chatMenuItems(settings: ChannelSettingsState, ollamaModels: OllamaLocalModel[]) {
  const items: ChatMenuItem[] = modelOptions(settings, "chat").map((option) => ({
    id: option.value,
    channel: option.channelId,
    model: option.model.id,
    label: option.model.name,
    desc: option.model.note || (option.model.name !== option.model.id ? option.model.id : ""),
    channelName: option.channelName,
  }));
  for (const model of ollamaModels) {
    if (!settings.ollama.enabled || !model.enabled) continue;
    items.push({
      id: selectionValue("ollama", model.id),
      channel: "ollama",
      model: model.id,
      label: model.name,
      desc: [model.parameterSize, model.family].filter(Boolean).join(" · "),
      channelName: "Ollama",
    });
  }
  return items;
}

export function chatModelId(params: ChatParams) {
  return params.model.trim();
}

export function chatChannelLabel(params: Pick<ChatParams, "channel">) {
  if (params.channel === "ollama") return "Ollama";
  return channelDisplayName(loadChannelSettings(), params.channel);
}

export function displayChatModelName(id?: string) {
  if (!id) return "";
  if (id.includes(" · ")) return id;
  if (id === "gpt-6-astra") return "GPT-6 Astra";
  if (id === "deepseek-v4-pro") return "DeepSeek V4 Pro";
  if (id === "deepseek-v4-flash" || id === "deepseek-flash") return "DeepSeek V4 Flash";
  if (id === "qwen3.8-flash") return "千问 3.8 Flash";
  if (id === "qwen3.8-max") return "千问 3.8 Max";
  if (id === "tt-5.6-luna") return "TT-5.6 Luna";
  if (id === "tt-5.6-sol") return "TT-5.6 Sol";
  if (id === "tt-5.6-terra") return "TT-5.6 Terra";
  if (id === "tt-6-astra") return "TT-6 Astra";
  const match = id.match(/^gpt-5\.6-(luna|sol|terra)$/i);
  if (match) {
    const name = match[1];
    return `GPT-5.6 ${name[0].toUpperCase()}${name.slice(1)}`;
  }
  return id;
}

type LegacyChatParams = Partial<ChatParams> & {
  family?: string;
  variant?: string;
  ollamaModel?: string;
  customChannelId?: string;
  customModelId?: string;
};

const MANJU_ONLY = /^(tt-|qwen)/;

/** 兼容旧版按 family / variant 保存的选择。 */
export function clampChatParams(raw: LegacyChatParams | undefined): ChatParams {
  if (!raw) return DEFAULT_CHAT_PARAMS;
  if (raw.channel === "custom") {
    return { channel: raw.customChannelId?.trim() || "", model: raw.customModelId?.trim() || "" };
  }
  if (raw.family === "ollama" || raw.channel === "ollama") {
    return { channel: "ollama", model: (raw.model || raw.ollamaModel || "").trim() };
  }
  if (raw.channel === "mee3") return DEFAULT_CHAT_PARAMS;
  if (typeof raw.model === "string" && typeof raw.channel === "string" && raw.channel.trim()) {
    return { channel: raw.channel.trim(), model: raw.model.trim() };
  }
  if (raw.family && (MANJU_ONLY.test(raw.family) || raw.channel === "manju")) {
    return { channel: "manju", model: raw.family };
  }
  return DEFAULT_CHAT_PARAMS;
}

export function storedChatModelName(params: ChatParams) {
  if (chatRoute(params) === "ollama") return `Ollama · ${params.model}`;
  const settings = loadChannelSettings();
  return `${channelDisplayName(settings, params.channel)} · ${catalogModelName(settings, params.channel, params.model)}`;
}
