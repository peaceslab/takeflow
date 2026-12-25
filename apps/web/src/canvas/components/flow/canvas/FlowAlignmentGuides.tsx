"use client";

import { ViewportPortal } from "@xyflow/react";

import {
  ALIGNMENT_GUIDE_DASH_H,
  ALIGNMENT_GUIDE_DASH_V,
  type AlignmentGuideSegment,
} from "@canvas/lib/flow/nodeAlignmentSnap";
import type { FlowAlignmentGuidesState } from "@canvas/hooks/flow/useFlowNodeAlignmentSnap";

type FlowAlignmentGuidesProps = {
  guides: FlowAlignmentGuidesState;
};

function GuideSegment({ guide }: { guide: AlignmentGuideSegment }) {
  if (guide.orientation === "vertical") {
    const height = Math.max(0, guide.max - guide.min);
    return (
      <div
        className="pointer-events-none absolute w-px"
        style={{
          left: guide.pos,
          top: guide.min,
          height,
          backgroundImage: ALIGNMENT_GUIDE_DASH_V,
        }}
      />
    );
  }

  const width = Math.max(0, guide.max - guide.min);
  return (
    <div
      className="pointer-events-none absolute h-px"
      style={{
        top: guide.pos,
        left: guide.min,
        width,
        backgroundImage: ALIGNMENT_GUIDE_DASH_H,
      }}
    />
  );
}

/** 节点拖拽时的对齐辅助虚线（flow 坐标，随 viewport 缩放平移） */
export function FlowAlignmentGuides({ guides }: FlowAlignmentGuidesProps) {
  if (guides.vGuides.length === 0 && guides.hGuides.length === 0) {
    return null;
  }

  return (
    <ViewportPortal>
      <div className="pointer-events-none absolute inset-0 z-10 overflow-visible">
        {guides.vGuides.map((guide, index) => (
          <GuideSegment key={`v-${guide.pos}-${index}`} guide={guide} />
        ))}
        {guides.hGuides.map((guide, index) => (
          <GuideSegment key={`h-${guide.pos}-${index}`} guide={guide} />
        ))}
      </div>
    </ViewportPortal>
  );
}
