/**
 * Flow 通用工具函数
 */
import type { Viewport } from "@xyflow/react";

/**
 * 计算画布中心位置（Flow 坐标）
 */
export function calculateCanvasCenter(viewport: Viewport): { x: number; y: number } {
  const screenCenterX = window.innerWidth / 2;
  const screenCenterY = window.innerHeight / 2;

  return {
    x: (screenCenterX - viewport.x) / viewport.zoom,
    y: (screenCenterY - viewport.y) / viewport.zoom,
  };
}

