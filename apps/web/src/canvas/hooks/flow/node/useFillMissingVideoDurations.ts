"use client";

import { useEffect } from "react";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { getVideoDurationFromUrl } from "@canvas/lib/video/getVideoDuration";

/**
 * 节点加载时的视频时长懒迁移 Hook。
 *
 * 检测当前节点 result 中缺少 duration 的视频条目，并行获取元数据后写回，
 * 使 videoDurations map 在下游节点连线之前就已经就绪，避免积分估算闪烁。
 *
 * - 只加载视频 metadata（preload=metadata），网络开销极小（几 KB）
 * - 全部并行（Promise.all），总耗时 ≈ 最慢那个视频的响应时间
 * - 获取失败的条目静默跳过，不阻断其他条目
 * - 写回后由后续 Patch 命令持久化（Task 4）；本任务不再走快照自动保存
 * - 用户没有操作过，写回走 skipHistory，不占 Ctrl+Z
 */
export function useFillMissingVideoDurations(
  result: string | undefined,
  nodeId: string,
  updateNode: (
    nodeId: string,
    data: Record<string, unknown>,
    options?: { skipHistory?: boolean },
  ) => void,
) {
  useEffect(() => {
    const mediaObjects = parseMediaObjects(result);
    if (mediaObjects.length === 0) return;

    // 找出缺少 duration 的有效条目
    const missing = mediaObjects.filter(
      (obj) => obj.url && typeof obj.duration !== "number",
    );
    if (missing.length === 0) return;

    let cancelled = false;

    Promise.all(
      missing.map((obj) =>
        getVideoDurationFromUrl(obj.url)
          .then((dur) => ({ url: obj.url, duration: dur }))
          .catch(() => ({ url: obj.url, duration: null })),
      ),
    ).then((results) => {
      if (cancelled) return;

      const durMap = new Map(
        results
          .filter((r): r is { url: string; duration: number } => r.duration !== null)
          .map((r) => [r.url, r.duration]),
      );

      if (durMap.size === 0) return;

      const patched = mediaObjects.map((obj) =>
        durMap.has(obj.url) ? { ...obj, duration: durMap.get(obj.url) } : obj,
      );

      updateNode(
        nodeId,
        { result: serializeMediaResult(patched) },
        { skipHistory: true },
      );
    });

    return () => {
      cancelled = true;
    };
  // result 内容变化时重新检查（新生成的视频已含 duration，missingLength=0 会立即 return）
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, nodeId]);
}
