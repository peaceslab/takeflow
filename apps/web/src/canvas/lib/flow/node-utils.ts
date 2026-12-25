/**
 * Flow 节点工具函数
 */
import type { Node } from "@xyflow/react";
import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import {
  mergeUniqueMediaObjects,
  parseMediaObjects,
  serializeMediaResult,
  type MediaObject,
} from "@canvas/lib/result-parser";
import { shouldApplyTaskStatus } from "@canvas/lib/flow/inProgressTaskSync";
import { normalizeReversePromptResult } from "@canvas/lib/flow/reversePromptResult";
import { normalizeSeedanceDraftMedia } from "@canvas/lib/flow/seedanceDraft";
import type { ReversePromptResult } from "@canvas/types/reversePrompt";

export interface TaskData {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  items?: Array<{
    id?: string;
    url?: string;
    metadata?: {
      content?: string;
      duration?: number;
      reversePrompt?: ReversePromptResult | Record<string, unknown>;
      [key: string]: unknown;
    };
  }>;
  error?: string;
}

/**
 * 文本节点任务完成：写入纯文本 result，并清理旧 richText，避免展示层继续渲染手动编辑的富文本。
 */
function applyTextNodeTaskResult(
  newData: Partial<Node["data"]>,
  content: unknown,
): content is string {
  if (typeof content !== "string") {
    return false;
  }
  newData.result = content;
  newData.richText = undefined;
  return true;
}

/**
 * 提示词反推节点任务完成：写入结构化 reversePrompt，不按媒体 URL 处理。
 */
function applyReversePromptNodeTaskResult(
  newData: Partial<Node["data"]>,
  item: NonNullable<TaskData["items"]>[number],
): boolean {
  const content = item.metadata?.content;
  if (typeof content === "string") {
    newData.result = content;
  }

  const rawReversePrompt = item.metadata?.reversePrompt;
  let structured: ReversePromptResult | null = null;

  if (rawReversePrompt && typeof rawReversePrompt === "object") {
    structured = normalizeReversePromptResult(rawReversePrompt);
  } else if (typeof content === "string") {
    structured = normalizeReversePromptResult(content);
  }

  if (!structured) {
    return false;
  }

  newData.reversePrompt = structured;
  return true;
}

function mediaObjectsFromTaskItems(
  items: NonNullable<TaskData["items"]>,
): MediaObject[] {
  return items
    .filter((item) => item.url)
    .map((item) => {
      const seedanceDraft = normalizeSeedanceDraftMedia(
        item.metadata?.seedanceDraft,
      );
      return {
        url: item.url!,
        assetId: item.id,
        duration: item.metadata?.duration,
        ...(seedanceDraft ? { seedanceDraft } : {}),
      };
    });
}

function appendUniqueMediaResult(
  existingResult: unknown,
  items: NonNullable<TaskData["items"]>,
): string {
  return serializeMediaResult(
    mergeUniqueMediaObjects(
      mediaObjectsFromTaskItems(items),
      parseMediaObjects(
        typeof existingResult === "string" ? existingResult : undefined,
      ),
    ),
  );
}

/**
 * 把任务结果写进媒体节点的 result。
 * processedVideoNode 是单结果节点（剪辑/擦字幕/增强各自新建节点），重跑要整体替换；
 * 其余媒体节点追加，保留再次生成前的旧结果。两条更新路径必须走同一份逻辑。
 */
function applyMediaTaskResult(
  newData: Partial<Node["data"]>,
  node: Node,
  items: NonNullable<TaskData["items"]>,
  logPrefix: string,
): void {
  if (node.type === "processedVideoNode") {
    const mediaObjects = mediaObjectsFromTaskItems(items);
    newData.result = serializeMediaResult(mediaObjects);
    console.log(
      `${logPrefix} 视频处理结果已替换: nodeId=${node.id}, 数量=${mediaObjects.length}`,
    );
    return;
  }
  newData.result = appendUniqueMediaResult(node.data?.result, items);
  console.log(
    `${logPrefix} 媒体节点结果已追加: nodeId=${node.id}, nodeType=${node.type}`,
  );
}

/** 生成失败时写回节点：带上当前 result，避免历史媒体被空补丁清掉。 */
export function failedGenerationNodePatch(
  currentResult: unknown,
  error: string,
): { status: "failed"; error: string; result?: string } {
  if (typeof currentResult === "string" && currentResult) {
    return { status: "failed", error, result: currentResult };
  }
  return { status: "failed", error };
}

/**
 * 更新单个节点的任务状态
 */
export function updateNodeTaskStatus(
  node: Node,
  taskData: TaskData,
  logPrefix: string = "[更新节点]",
  t?: CanvasToolsT,
): Node | null {
  // 如果状态没有变化且没有新结果，保持原样
  if (taskData.status === node.data.status && !taskData.items) {
    return null; // 返回 null 表示不需要更新
  }
  if (!shouldApplyTaskStatus(node.data.status, taskData.status)) {
    return null;
  }

  console.log(
    `${logPrefix} 更新节点: nodeId=${node.id}, nodeType=${node.type}, oldStatus=${node.data.status}, newStatus=${taskData.status}`
  );

  // 更新节点数据
  // ✅ 错误信息处理：任务成功时清除错误，失败时设置错误
  const newData: Partial<Node["data"]> = {
    ...node.data,
    status: taskData.status,
    error:
      taskData.status === "completed"
        ? undefined // 任务成功时清除错误信息
        : taskData.status === "failed"
          ? taskData.error || undefined // 任务失败时设置错误信息
          : taskData.error !== undefined
            ? taskData.error // 其他状态：如果明确传递了 error，使用它
            : node.data.error, // 其他状态：如果没有传递 error，保持原样
  };

  // 再次生成失败时保留节点上已有的图、视频和音频，避免历史结果被空任务盖掉。
  if (taskData.status === "failed" && node.data?.result != null && node.data.result !== "") {
    newData.result = node.data.result;
  }

  // 如果任务完成，更新 result
  if (taskData.status === "completed" && taskData.items && taskData.items.length > 0) {
    if (node.type === "textNode") {
      const content = taskData.items[0].metadata?.content;
      if (applyTextNodeTaskResult(newData, content)) {
        console.log(`${logPrefix} 文本节点结果已更新: nodeId=${node.id}`);
      }
    } else if (node.type === "reversePromptNode") {
      if (applyReversePromptNodeTaskResult(newData, taskData.items[0])) {
        console.log(`${logPrefix} 提示词反推节点结果已更新: nodeId=${node.id}`);
      } else {
        console.warn(
          `${logPrefix} 提示词反推节点完成但无法解析 reversePrompt: nodeId=${node.id}`,
        );
        newData.status = "failed";
        newData.error = taskData.error || canvasText(t, "toast.parseFailed", "结果解析失败");
      }
    } else {
      applyMediaTaskResult(newData, node, taskData.items, logPrefix);
    }
  } else if (taskData.status === "completed") {
    newData.status = "failed";
    newData.error = taskData.error || canvasText(t, "toast.emptyResult", "渠道没有返回结果");
    if (node.data?.result != null && node.data.result !== "") {
      newData.result = node.data.result;
    }
  }

  return { ...node, data: newData };
}

/**
 * 批量更新节点的任务状态
 */
export function updateNodesTaskStatus(
  nodes: Node[],
  tasksData: TaskData[],
  logPrefix: string = "[批量更新]",
  t?: CanvasToolsT,
): { updatedNodes: Node[]; updatedCount: number } {
  let updatedCount = 0;
  const updatedNodes = nodes.map((node) => {
    const taskData = tasksData.find((t) => t.id === node.data.task_id);
    if (!taskData) {
      return node; // 没有找到对应的任务数据
    }

    const updatedNode = updateNodeTaskStatus(node, taskData, logPrefix, t);
    if (updatedNode) {
      updatedCount++;
      return updatedNode;
    }

    return node; // 不需要更新
  });

  console.log(`${logPrefix} 共更新了 ${updatedCount} 个节点`);
  return { updatedNodes, updatedCount };
}

/**
 * 根据任务 ID 更新单个节点
 */
export function updateNodeByTaskId(
  nodes: Node[],
  taskId: string,
  taskData: TaskData,
  logPrefix: string = "[更新节点]",
  t?: CanvasToolsT,
): Node[] | null {
  let updatedCount = 0;
  const updatedNodes = nodes.map((node) => {
    if (node.data.task_id !== taskId) return node;
    const updatedNode = updateNodeTaskStatus(node, taskData, logPrefix, t);
    if (!updatedNode) return node;
    updatedCount += 1;
    return updatedNode;
  });

  if (updatedCount === 0) {
    const found = nodes.some((node) => node.data.task_id === taskId);
    if (!found) {
      console.warn(
        `${logPrefix} 未找到关联节点: taskId=${taskId}, 当前节点数=${nodes.length}`,
      );
    }
    return null;
  }

  return updatedNodes;
}

/**
 * 根据媒体文件的宽高比计算节点尺寸
 * 
 * 计算逻辑：
 * - 横向长图（宽 > 高）：以默认高度为基准，计算宽度
 * - 竖向长图（高 > 宽）：以默认高度为宽度，计算高度
 * 
 * @param aspectRatio 媒体文件的宽高比（width / height）
 * @param defaultHeight 默认高度（通常为 NODE_DEFAULT_HEIGHT）
 * @returns 计算后的节点宽度和高度
 */
export function calculateNodeDimensionsByAspectRatio(
  aspectRatio: number,
  defaultHeight: number
): { width: number; height: number } {
  let nodeWidth: number;
  let nodeHeight: number;

  if (aspectRatio > 1) {
    // 横向长图：以默认高度为基准，计算宽度
    nodeHeight = defaultHeight;
    nodeWidth = defaultHeight * aspectRatio;
  } else {
    // 竖向长图：以默认高度为宽度，计算高度
    nodeWidth = defaultHeight;
    nodeHeight = defaultHeight / aspectRatio;
  }

  return {
    width: Math.round(nodeWidth),
    height: Math.round(nodeHeight),
  };
}

