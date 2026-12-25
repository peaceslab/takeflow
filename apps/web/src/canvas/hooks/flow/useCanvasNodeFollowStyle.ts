"use client";

import { useStore } from "@xyflow/react";
import {
  resolveCanvasNodeFollowStyle,
  type CanvasNodeFollowAnchor,
} from "@canvas/lib/flow/canvasNodeFollowStyle";

/** 读取当前画布缩放，返回与剪辑 / 画质增强相同的反向缩放样式。 */
export function useCanvasNodeFollowStyle(anchor: CanvasNodeFollowAnchor = "top") {
  const zoom = useStore((state) => state.transform[2] || 1);
  return resolveCanvasNodeFollowStyle(zoom, anchor);
}
