"use client";

import { CrescentSpinner } from "@/components/crescent-spinner";

type NodeStatus = "pending" | "processing" | "completed" | "failed";

interface NodeTopProgressLineProps {
  status: NodeStatus;
}

export function NodeTopProgressLine({ status }: NodeTopProgressLineProps) {
  const isGenerating = status === "pending" || status === "processing";
  if (!isGenerating) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-hidden bg-black/80">
      <CrescentSpinner size={28} label="正在生成" />
    </div>
  );
}
