/**
 * Flow 相关常量配置
 */
import type { Edge } from "@xyflow/react";
import zhMessages from "@canvas/messages/zh.json";

function clipTimelineMessages() {
  return zhMessages.clipTimeline;
}

export function clipTimelineLabel(
  key: "name" | "result" | "mergedFile" | "zip",
): string {
  return clipTimelineMessages()[key];
}

/**
 * 节点尺寸常量（16:9 比例）
 * 统一用于图片、处理结果、上传等节点
 */
export const NODE_DEFAULT_WIDTH = 480;
export const NODE_DEFAULT_HEIGHT = 270; // 16:9 = 480:270

/** CustomHandle 加号热区为 w-20（80px），拖线吸附到「+」的原生半径 */
export const FLOW_HANDLE_CONNECTION_RADIUS = 48;

/**
 * 节点类型映射
 */
export const NODE_TYPES = {
  textNode: "文本",
  imageNode: "图片",
  videoNode: "视频",
  audioNode: "音频",
  uploadNode: "上传",
  processedImageNode: "处理结果",
  processedVideoNode: "视频处理结果",
  processedAudioNode: "音频处理结果",
  panoramaNode: "全景视图",
  reversePromptNode: "分析",
  clipTimelineNode: zhMessages.clipTimeline.name,
} as const;

/**
 * 节点类型联合类型
 */
export type NodeType = keyof typeof NODE_TYPES;

/**
 * 获取节点类型的默认名称
 */
const NODE_TYPE_MESSAGE_KEY = {
  textNode: "text",
  imageNode: "image",
  videoNode: "video",
  audioNode: "audio",
  uploadNode: "upload",
  processedImageNode: "processedImage",
  processedVideoNode: "processedVideo",
  processedAudioNode: "processedAudio",
  panoramaNode: "panorama",
  reversePromptNode: "reversePrompt",
} as const satisfies Record<Exclude<NodeType, "clipTimelineNode">, keyof ReturnType<typeof nodeTypeMessages>>;

function nodeTypeMessages() {
  return zhMessages.flow.nodeType;
}

export function untitledNodeName(): string {
  return nodeTypeMessages().unnamed;
}

export function getNodeTypeDefaultName(nodeType: NodeType): string {
  if (nodeType === "clipTimelineNode") return clipTimelineMessages().name;
  return nodeTypeMessages()[NODE_TYPE_MESSAGE_KEY[nodeType]];
}

/** Seedance 2.0 满血版（白云） */
export const WHITECLOUD_SEEDANCE_20_PROVIDER_ID = "whitecloud-seedance-2.0";

/** Seedance 2.0 满血版（jimeng）；生成时可选替换 arkAssetUri */
export const JIMENG_SEEDANCE_20_PROVIDER_ID = "jimeng-seedance-2.0";

/** Seedance 2.0 补贴版（dawnload）；生成时可选替换 dawnloadAssetUri */
export const DAWNLOAD_SEEDANCE_20_PROVIDER_ID = "dawnload-seedance-2.0";

/** Seedance 2.5 补贴版（dawnload）；生成时可选替换 dawnloadAssetUri */
export const DAWNLOAD_SEEDANCE_25_PROVIDER_ID = "dawnload-seedance-2.5";

/** Seedance 2.5 Flash 补贴版（dawnload）；仅 480p/720p，不支持样片 */
export const DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID = "dawnload-seedance-2.5-flash";

/** Seedance 2.0 Fast（jimeng）；生成时可选替换 arkAssetUri（与满血版相同） */
export const JIMENG_SEEDANCE_20_FAST_PROVIDER_ID = "jimeng-seedance-2.0-fast";

/** Seedance 2.0 Mini（jimeng）；生成时可选替换 arkAssetUri（与满血版相同） */
export const JIMENG_SEEDANCE_20_MINI_PROVIDER_ID = "jimeng-seedance-2.0-mini";

/** Seedance 2.5 满血版（jimeng）；生成时可选替换 arkAssetUri（与 2.0 相同） */
export const JIMENG_SEEDANCE_25_PROVIDER_ID = "jimeng-seedance-2.5";

/** Seedance 2.5 Flash 满血版（jimeng）；仅 480p/720p，不支持样片 */
export const JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID = "jimeng-seedance-2.5-flash";

export const SEEDANCE_25_PROVIDER_IDS = new Set<string>([
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
]);

export function isSeedance25Provider(providerId?: string | null): boolean {
  return !!providerId && SEEDANCE_25_PROVIDER_IDS.has(providerId);
}

/** 官方方舟渠道：生成时使用 arkAssetUriMap 替换（满血版 / 2.5 / Fast / Mini） */
export const JIMENG_SEEDANCE_ARK_COMPLIANCE_PROVIDER_IDS = new Set<string>([
  JIMENG_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
  JIMENG_SEEDANCE_20_FAST_PROVIDER_ID,
  JIMENG_SEEDANCE_20_MINI_PROVIDER_ID,
]);

/** 付费解锁门控：未付费用户点击受控模型时的提示 */
export const PAYMENT_UNLOCK_TOAST = "任意一次付费就可解锁";

/** MiniMax H3 */
export const MINIMAX_H3_PROVIDER_ID = "minimax-h3";

/** 本地开源版不按付费解锁拦截模型。 */
export const PAYMENT_UNLOCK_GATED_PROVIDER_IDS = new Set<string>();

/**
 * 边的默认选项
 */
export const DEFAULT_EDGE_OPTIONS: Partial<Edge> = {
  animated: true,
  type: "simplebezier",
  selectable: true,
  style: {
    strokeWidth: 2,
    opacity: 0.8,
    strokeDasharray: "0", // 显式设置为 0 确保是实线
  },
};

