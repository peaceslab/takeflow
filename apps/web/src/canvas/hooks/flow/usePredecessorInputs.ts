import { useMemo } from "react";
import { useStore } from "@xyflow/react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { PredecessorNodeData } from "@canvas/lib/flow/predecessor";

type StoreEdge = { source: string; target: string };

const validTypes: NodeType[] = [
  "textNode",
  "imageNode",
  "videoNode",
  "uploadNode",
  "processedImageNode",
  "processedVideoNode",
  "processedAudioNode",
  "audioNode",
];

export function usePredecessorInputs(currentNodeId: string) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  return useStore(
    (s) => {
      const edges = (s.edges ?? []) as StoreEdge[];
      const nodeLookup = s.nodeLookup as Map<
        string,
        { id: string; type?: string; data?: Record<string, unknown> }
      >;

      const allInputs: PredecessorNodeData[] = [];
      for (const edge of edges) {
        if (edge.target !== currentNodeId) continue;
        const node = nodeLookup?.get(edge.source);
        if (!node) continue;

        const nodeType = ((node.type || "textNode") as NodeType) ?? "textNode";
        if (!validTypes.includes(nodeType)) continue;

        const data = node.data ?? {};
        const status = (data.status as string) || "idle";
        const result = data.result;
        allInputs.push({
          nodeId: node.id,
          nodeType,
          nodeName: (data.name as string) || tTools("names.unnamed"),
          result,
          status,
        });
      }

      const completedInputs = allInputs.filter(
        (input) =>
          !!input.result &&
          input.status !== "pending" &&
          input.status !== "processing" &&
          input.status !== "queued",
      );

      const signature = allInputs
        .map((i) => `${i.nodeId}|${i.nodeType}|${i.nodeName}|${i.status}|${String(i.result ?? "")}`)
        .join("||");

      return { signature, allInputs, completedInputs };
    },
    (prev, next) => prev.signature === next.signature,
  );
}
