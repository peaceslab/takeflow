"use client";

import { useMemo } from "react";
import { useTranslations } from "next-intl";
import { useStore, ViewportPortal } from "@xyflow/react";
import type { InternalNodeBase } from "@xyflow/system";

import { clipTimelinePickBlockReason } from "@canvas/lib/flow/clipTimeline";

type ClipTimelinePickBannerProps = {
  onExit: () => void;
};

const PICK_LAYER_Z_INDEX = 1;

function nodeBox(internal: InternalNodeBase): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null {
  const abs = internal.internals.positionAbsolute;
  if (!abs) return null;
  const width = internal.measured.width ?? internal.width ?? 0;
  const height = internal.measured.height ?? internal.height ?? 0;
  if (!width || !height) return null;
  return { x: abs.x, y: abs.y, width, height };
}

export function ClipTimelinePickBanner({ onExit }: ClipTimelinePickBannerProps) {
  const t = useTranslations("clipTimeline");
  return (
    <div className="pointer-events-auto fixed top-5 left-1/2 z-40 flex -translate-x-1/2 items-center overflow-hidden rounded-lg bg-blue-500 text-sm text-white shadow-lg">
      <div className="px-3 py-1.5">{t("pick")}</div>
      <button
        type="button"
        className="border-l border-white/30 px-3 py-1.5 hover:bg-blue-600"
        onClick={onExit}
      >
        {t("exit")}
    </button>
  </div>
);
}

export function ClipTimelinePickLayer({
  timelineNodeId,
}: {
  timelineNodeId: string | null;
}) {
  const nodeLookup = useStore((state) => state.nodeLookup);
  const boxes = useMemo(() => {
    if (!timelineNodeId) return [];
    const next: { id: string; x: number; y: number; width: number; height: number }[] =
      [];
    for (const internal of nodeLookup.values()) {
      const userNode = internal.internals.userNode;
      if (userNode.id === timelineNodeId) continue;
      const reason = clipTimelinePickBlockReason(userNode);
      if (reason !== "no-video" && reason !== "status") continue;
      const box = nodeBox(internal);
      if (!box) continue;
      next.push({ id: userNode.id, ...box });
    }
    return next;
  }, [nodeLookup, timelineNodeId]);

  if (!timelineNodeId || boxes.length === 0) return null;

  return (
    <ViewportPortal>
      {boxes.map((box) => (
        <div
          key={box.id}
          className="nodrag nopan pointer-events-auto absolute cursor-not-allowed rounded-lg bg-black/40"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
            zIndex: PICK_LAYER_Z_INDEX,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        />
      ))}
    </ViewportPortal>
  );
}
