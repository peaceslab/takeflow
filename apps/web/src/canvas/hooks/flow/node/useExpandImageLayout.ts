"use client";

import { useEffect, useState, type RefObject } from "react";
import { useStore } from "@xyflow/react";

/**
 * 测量扩图原图显示区相对节点根的布局偏移（本地坐标）。
 * getBoundingClientRect 含 viewport zoom，需除以 transform[2] 才可写入 CSS left/top。
 */
export function useExpandImageLayout(
  isExpandMode: boolean,
  naturalSize: { width: number; height: number } | null | undefined,
  imageAreaRef: RefObject<HTMLElement | null>,
  nodeRootRef: RefObject<HTMLElement | null>,
) {
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 });
  const [imageOffset, setImageOffset] = useState({ left: 0, top: 0 });
  const zoom = useStore((s) => s.transform[2]);

  useEffect(() => {
    if (!isExpandMode) return;
    const el = imageAreaRef.current;
    const root = nodeRootRef.current;
    if (!el || !root) return;

    const measure = () => {
      const { clientWidth, clientHeight } = el;
      if (clientWidth <= 0 || clientHeight <= 0) return;
      setDisplaySize({ width: clientWidth, height: clientHeight });

      const areaRect = el.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const z = zoom > 0 ? zoom : 1;
      const originLeft = (areaRect.left - rootRect.left) / z;
      const originTop = (areaRect.top - rootRect.top) / z;

      const nw = naturalSize?.width ?? 0;
      const nh = naturalSize?.height ?? 0;
      if (nw > 0 && nh > 0) {
        const scale = Math.min(clientWidth / nw, clientHeight / nh);
        const displayWidth = nw * scale;
        const displayHeight = nh * scale;
        setImageOffset({
          left: originLeft + (clientWidth - displayWidth) / 2,
          top: originTop + (clientHeight - displayHeight) / 2,
        });
      } else {
        setImageOffset({ left: originLeft, top: originTop });
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(root);
    return () => ro.disconnect();
  }, [imageAreaRef, isExpandMode, naturalSize, nodeRootRef, zoom]);

  return { displaySize, imageOffset };
}
