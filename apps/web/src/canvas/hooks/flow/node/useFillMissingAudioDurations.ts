"use client";

import { useEffect } from "react";
import { parseMediaObjects, serializeMediaResult } from "@canvas/lib/result-parser";
import { getAudioDurationFromUrl } from "@canvas/lib/audio/getAudioDuration";

/**
 * 节点加载时补齐音频 result 中缺失的 duration（与 useFillMissingVideoDurations 对称）。
 * 同样是后台懒迁移，写回走 skipHistory，不占 Ctrl+Z。
 */
export function useFillMissingAudioDurations(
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

    const missing = mediaObjects.filter(
      (obj) => obj.url && typeof obj.duration !== "number",
    );
    if (missing.length === 0) return;

    let cancelled = false;

    Promise.all(
      missing.map((obj) =>
        getAudioDurationFromUrl(obj.url)
          .then((dur) => ({ url: obj.url, duration: dur }))
          .catch(() => ({ url: obj.url, duration: null })),
      ),
    ).then((results) => {
      if (cancelled) return;

      const durMap = new Map(
        results
          .filter(
            (r): r is { url: string; duration: number } => r.duration !== null,
          )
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, nodeId]);
}
