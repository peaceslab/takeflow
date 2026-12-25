"use client";

import { useEffect, useState } from "react";

const COLLAPSE_UNMOUNT_MS = 300;

/**
 * 收起时不长期挂载其余结果。展开时先画在原点，下一帧再放到目标位置，
 * 收起动画结束后再卸载。大画布首帧不会为了动画把全部图片/视频留在 DOM 里。
 */
export function useExpandedMediaPresence(isExpanded: boolean) {
  const [prevExpanded, setPrevExpanded] = useState(isExpanded);
  const [mounted, setMounted] = useState(isExpanded);
  const [placed, setPlaced] = useState(isExpanded);

  if (isExpanded !== prevExpanded) {
    setPrevExpanded(isExpanded);
    setPlaced(false);
    if (isExpanded) setMounted(true);
  }

  useEffect(() => {
    if (!isExpanded) return;
    const frame = requestAnimationFrame(() => setPlaced(true));
    return () => cancelAnimationFrame(frame);
  }, [isExpanded]);

  useEffect(() => {
    if (isExpanded || !mounted) return;
    const timer = window.setTimeout(() => setMounted(false), COLLAPSE_UNMOUNT_MS);
    return () => window.clearTimeout(timer);
  }, [isExpanded, mounted]);

  return { mounted, placed };
}
