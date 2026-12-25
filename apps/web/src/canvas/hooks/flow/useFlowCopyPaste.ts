import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import type { Edge, Node, Viewport } from "@xyflow/react";
import { generateNodeId } from "@canvas/lib/id";
import { calculateCanvasCenter } from "@canvas/lib/flow/utils";
import type { NodeType } from "@canvas/lib/flow/constants";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { sanitizeNodeDataForClone } from "@canvas/lib/flow/node-snapshot";
import { toast } from "sonner";
import {
  clipboardHasOsFiles,
  collectPasteMediaFiles,
  resolveCanvasPasteAction,
  shouldAttemptNodeClipboardRead,
  shouldNotifyUnsupportedOsPaste,
} from "@canvas/lib/flow/clipboard-media";
import {
  collectExternalPredecessors,
  filterIncomingEdgesForPastedTargets,
  parseFlowNodeClipboard,
  remapIncomingEdges,
  resolvePredecessorSources,
  toClipboardEdge,
  toClipboardNode,
  type FlowNodeClipboard,
} from "@canvas/lib/flow/clipboard-predecessors";
import { remapPredecessorNodeOrderFields } from "@canvas/lib/predecessor.utils";
import { createCanvasMediaUploadAdapters } from "@canvas/lib/flow/canvas-media-upload-adapters";
import { isFlowEditableTarget } from "@canvas/lib/flow/flow-paste-target";
import { uploadFilesAsCanvasNodes } from "@canvas/lib/flow/upload-files-as-nodes";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchCreatedNodesAndEdges } from "@canvas/lib/flow/toCanvasCommands";

interface UseFlowCopyPasteOptions {
  wrapperRef: RefObject<HTMLElement | null>;
  sourceProjectId: string;
  nodes: Node[];
  edges: Edge[];
  setNodes: (updater: Node[] | ((nodes: Node[]) => Node[])) => void;
  setEdges: (updater: Edge[] | ((edges: Edge[]) => Edge[])) => void;
  addNode: (
    nodeType: NodeType,
    position: { x: number; y: number },
    options?: { id?: string; data?: Record<string, unknown>; width?: number; height?: number },
  ) => void;
  dispatchCommand?: (action: CanvasAction) => void;
  screenToFlowPosition: (position: { x: number; y: number }) => {
    x: number;
    y: number;
  };
  getViewport: () => Viewport;
  enabled?: boolean;
}

function isPasteBlockedByEditableTarget(eventTarget: EventTarget | null): boolean {
  return (
    isFlowEditableTarget(eventTarget) ||
    isFlowEditableTarget(document.activeElement)
  );
}

/** 已下线的导演节点不再粘贴回画布。 */
export function isClipboardNodeEligibleForPaste(
  node: Pick<FlowNodeClipboard["nodes"][number], "type" | "data">,
): boolean {
  return node.type !== "directorNode";
}

export function useFlowCopyPaste({
  wrapperRef,
  sourceProjectId,
  nodes,
  edges,
  setNodes,
  setEdges,
  addNode,
  dispatchCommand,
  screenToFlowPosition,
  getViewport,
  enabled = true,
}: UseFlowCopyPasteOptions) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  useEffect(() => {
    nodesRef.current = nodes;
    edgesRef.current = edges;
  }, [nodes, edges]);

  const isFlowFocusedRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const clipboardRef = useRef<FlowNodeClipboard | null>(null);
  const copyNodesRef = useRef<(nodeIds?: string[]) => Promise<void>>(async () => {});
  const pasteClipboardRef = useRef<(position?: { x: number; y: number }) => Promise<void>>(
    async () => {},
  );

  const validNodeTypes = useMemo((): NodeType[] => {
    return [
      "textNode",
      "imageNode",
      "videoNode",
      "uploadNode",
      "processedImageNode",
      "processedVideoNode",
      "processedAudioNode",
      "audioNode",
      "reversePromptNode",
      "clipTimelineNode",
    ];
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const updatePointerAnchor = (event: PointerEvent) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      const target = event.target as globalThis.Node | null;
      if (!target) return;
      if (!wrapper.contains(target)) return;
      lastPointerRef.current = {
        x: event.clientX,
        y: event.clientY,
        time: Date.now(),
      };
    };

    const handlePointerDownFocus = (event: PointerEvent) => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      isFlowFocusedRef.current = wrapper.contains(event.target as HTMLElement);
      if (!isFlowFocusedRef.current) return;
      lastPointerRef.current = {
        x: event.clientX,
        y: event.clientY,
        time: Date.now(),
      };
    };

    // 统一 document 级 capture 监听，避免 wrapper 层事件漏采样。
    document.addEventListener("pointermove", updatePointerAnchor, true);
    document.addEventListener("pointerenter", updatePointerAnchor, true);
    document.addEventListener("pointerdown", handlePointerDownFocus, true);
    return () => {
      document.removeEventListener("pointermove", updatePointerAnchor, true);
      document.removeEventListener("pointerenter", updatePointerAnchor, true);
      document.removeEventListener("pointerdown", handlePointerDownFocus, true);
    };
  }, [enabled, wrapperRef]);

  useEffect(() => {
    if (!enabled) return;

    const handleCopy = async (nodeIds?: string[]) => {
      const idSet = nodeIds && nodeIds.length > 0 ? new Set(nodeIds) : null;
      const baseSelectedNodes = idSet
        ? nodesRef.current.filter((n) => idSet.has(n.id))
        : nodesRef.current.filter((n) => n.selected);
      if (baseSelectedNodes.length === 0) return;

      // v2.1：复制选区若包含 groupNode，则补齐其直接 children，保留 parent-child 结构。
      const selectedGroupIds = new Set(
        baseSelectedNodes
          .filter((n) => n.type === "groupNode")
          .map((n) => n.id),
      );

      const expandedNodesById = new Map<string, Node>();
      for (const n of baseSelectedNodes) expandedNodesById.set(n.id, n);

      if (selectedGroupIds.size > 0) {
        for (const n of nodesRef.current) {
          if (n.parentId && selectedGroupIds.has(n.parentId)) {
            expandedNodesById.set(n.id, n);
          }
        }
      }

      const selectedNodes = Array.from(expandedNodesById.values());

      const selectedIdSet = new Set(selectedNodes.map((n) => n.id));
      const selectedEdges = edgesRef.current.filter(
        (e) => selectedIdSet.has(e.source) && selectedIdSet.has(e.target),
      );

      const { predecessorNodes, incomingEdges } = collectExternalPredecessors(
        selectedIdSet,
        nodesRef.current,
        edgesRef.current,
      );

      const payload: FlowNodeClipboard = {
        projectId: sourceProjectId,
        nodes: selectedNodes.map((n) => toClipboardNode(n, sourceProjectId)),
        edges: selectedEdges.map((e) => toClipboardEdge(e)),
        predecessorNodes: predecessorNodes.map((n) => toClipboardNode(n, sourceProjectId)),
        incomingEdges: incomingEdges.map((e) => toClipboardEdge(e)),
      };

      clipboardRef.current = payload;

      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(JSON.stringify(payload));
        } catch {
          // ignore
        }
      }
    };

    const readClipboardIfNeeded = async (pasteText?: string) => {
      if (clipboardRef.current) return clipboardRef.current;
      if (pasteText?.trim()) {
        const fromPaste = parseFlowNodeClipboard(pasteText);
        if (fromPaste) {
          clipboardRef.current = fromPaste;
          return fromPaste;
        }
      }
      if (navigator.clipboard?.readText) {
        try {
          const text = await navigator.clipboard.readText();
          const typed = parseFlowNodeClipboard(text);
          if (!typed) return null;
          clipboardRef.current = typed;
          return typed;
        } catch {
          return null;
        }
      }
      return null;
    };

    const resolvePasteFlowPosition = () => {
      const wrapper = wrapperRef.current;
      const anchor = lastPointerRef.current;
      const rect = wrapper?.getBoundingClientRect();
      const isAnchorInWrapper =
        !!anchor &&
        !!rect &&
        anchor.x >= rect.left &&
        anchor.x <= rect.right &&
        anchor.y >= rect.top &&
        anchor.y <= rect.bottom;

      return isAnchorInWrapper && anchor
        ? screenToFlowPosition({ x: anchor.x, y: anchor.y })
        : calculateCanvasCenter(getViewport());
    };

    const handlePaste = async (
      pasteText?: string,
      position?: { x: number; y: number },
    ) => {
      const clipboard = await readClipboardIfNeeded(pasteText);
      if (!clipboard || clipboard.nodes.length === 0) return;

      const basePosition = position ?? resolvePasteFlowPosition();

      let rejectedLegacyDirectorCount = 0;
      const sourceNodes = clipboard.nodes.flatMap((n) => {
        // groupNode 也需要被粘贴
        if (n.type === "groupNode") return [n];
        const nodeType = (n.type || "textNode") as NodeType;
        if (!validNodeTypes.includes(nodeType)) return [];
        if (!isClipboardNodeEligibleForPaste(n)) {
          rejectedLegacyDirectorCount += 1;
          return [];
        }
        return [n];
      });
      if (rejectedLegacyDirectorCount > 0) {
        toast.error(tTools("toast.pasteExpired"));
      }
      if (sourceNodes.length === 0) return;

      const incomingEdges = filterIncomingEdgesForPastedTargets(
        clipboard.incomingEdges ?? [],
        new Set(sourceNodes.map((n) => n.id)),
      );
      const { sourcePlan, nodesToClone } = resolvePredecessorSources({
        incomingEdges,
        predecessorNodes: clipboard.predecessorNodes ?? [],
        clipboardProjectId: clipboard.projectId,
        currentProjectId: sourceProjectId,
        currentNodeIds: new Set(nodesRef.current.map((n) => n.id)),
        isEligible: (n) => {
          if (n.type === "groupNode") return true;
          const nodeType = (n.type || "textNode") as NodeType;
          if (!validNodeTypes.includes(nodeType)) return false;
          return isClipboardNodeEligibleForPaste(n);
        },
      });

      const selectedSourceNodes = sourceNodes;
      const sourceNodesWithPredecessors = [...nodesToClone, ...selectedSourceNodes];

      const idMap = new Map<string, string>();
      for (const n of sourceNodesWithPredecessors) {
        idMap.set(n.id, generateNodeId());
      }

      const copiedOldIdSet = new Set(sourceNodesWithPredecessors.map((n) => n.id));

      // 保证 group 在前、child 在后，避免 “Parent node not found”
      const groupOldNodes = sourceNodesWithPredecessors.filter((n) => n.type === "groupNode");
      const childOldNodes = sourceNodesWithPredecessors.filter(
        (n) => n.type !== "groupNode" && !!n.parentId && copiedOldIdSet.has(n.parentId),
      );
      const standaloneOldNodes = sourceNodesWithPredecessors.filter(
        (n) =>
          n.type !== "groupNode" &&
          (!n.parentId || !copiedOldIdSet.has(n.parentId)),
      );
      const orderedOldNodes = [...groupOldNodes, ...childOldNodes, ...standaloneOldNodes];

      // 先计算每个旧节点的 newParentId（保持 oldId -> newId 语义不变）
      const nextParentIdByOldId = new Map<string, string | undefined>();
      for (const n of orderedOldNodes) {
        const shouldAttachToCopiedParent =
          !!n.parentId && copiedOldIdSet.has(n.parentId) && n.type !== "groupNode";
        const newParentId = shouldAttachToCopiedParent
          ? idMap.get(n.parentId as string)
          : undefined;
        nextParentIdByOldId.set(n.id, newParentId);
      }

      // 锚点集合必须与实际应用 abs+delta 的节点集合一致：
      // 仅 newParentId 为空的节点会做 abs+delta 位移
      const movableNodes = orderedOldNodes.filter(
        (n) => !nextParentIdByOldId.get(n.id),
      );
      const anchorNodes = movableNodes.length > 0 ? movableNodes : sourceNodesWithPredecessors;

      let anchorX = Infinity;
      let anchorY = Infinity;
      for (const n of anchorNodes) {
        const abs = n.absPosition ?? n.position;
        anchorX = Math.min(anchorX, abs.x);
        anchorY = Math.min(anchorY, abs.y);
      }

      // 左上角对齐（PASTE_OFFSET 固定为 0）
      const PASTE_OFFSET = 0;
      const deltaX = basePosition.x - anchorX + PASTE_OFFSET;
      const deltaY = basePosition.y - anchorY + PASTE_OFFSET;

      const predecessorIdMap = new Map<string, string>();
      for (const [oldId, plan] of sourcePlan) {
        if (plan === "reuse") {
          predecessorIdMap.set(oldId, oldId);
        } else if (plan === "clone") {
          const clonedId = idMap.get(oldId);
          if (clonedId) predecessorIdMap.set(oldId, clonedId);
        }
      }
      const orderIdMap = new Map(idMap);
      for (const [from, to] of predecessorIdMap) {
        orderIdMap.set(from, to);
      }

      const nodesToPaste: Node[] = orderedOldNodes.map((n) => {
        const newId = idMap.get(n.id) || generateNodeId();
        const clonedData = sanitizeNodeDataForClone(n.data);
        const rawData = remapPredecessorNodeOrderFields(
          clonedData as Record<string, unknown>,
          orderIdMap,
        );

        const newParentId = nextParentIdByOldId.get(n.id);

        const abs = n.absPosition ?? n.position;
        const position =
          newParentId != null
            ? // child 复制到父节点下：保持相对坐标语义（不再叠加 delta）
              n.position
            : // 父节点不在复制集合内：按绝对落点 + delta
              { x: abs.x + deltaX, y: abs.y + deltaY };

        return {
          id: newId,
          type: n.type,
          position,
          width: n.width,
          height: n.height,
          parentId: newParentId,
          draggable: n.draggable,
          zIndex: n.zIndex,
          data: rawData as Node["data"],
          // 选区副本和克隆前置都选中，跨画布粘贴后工具栏/框选框包住整组
          selected: true,
        };
      });

      const selectedIdMap = new Map<string, string>();
      for (const n of selectedSourceNodes) {
        const newId = idMap.get(n.id);
        if (newId) selectedIdMap.set(n.id, newId);
      }

      const remappedIncoming = remapIncomingEdges({
        incomingEdges,
        predecessorIdMap,
        selectedIdMap,
      });

      const pastedEdges: Edge[] = clipboard.edges
        .filter((e) => idMap.has(e.source) && idMap.has(e.target))
        .map((e) =>
          createFlowEdge(
            idMap.get(e.source) as string,
            idMap.get(e.target) as string,
            {
              sourceHandle: e.sourceHandle ?? "out",
              targetHandle: e.targetHandle ?? "in",
              animated: e.animated,
              data: e.data,
              type: e.type,
              selected: true,
            },
          ),
        );

      const pastedIncomingEdges: Edge[] = remappedIncoming.map((e) =>
        createFlowEdge(e.source, e.target, {
          sourceHandle: e.sourceHandle ?? "out",
          targetHandle: e.targetHandle ?? "in",
          animated: e.animated,
          data: e.data,
          type: e.type,
          selected: true,
        }),
      );

      if (dispatchCommand) {
        dispatchCreatedNodesAndEdges(
          dispatchCommand,
          sourceProjectId,
          nodesToPaste,
          [...pastedEdges, ...pastedIncomingEdges],
          "user",
        );
        dispatchCommand({
          type: "SELECT",
          nodeIds: nodesToPaste.map((node) => node.id),
          edgeIds: [...pastedEdges, ...pastedIncomingEdges].map((edge) => edge.id),
        });
      } else {
        setNodes((current) => {
          const cleared = current.map((n) => ({ ...n, selected: false }));
          return [...cleared, ...nodesToPaste];
        });
        setEdges((current) => [
          ...current.map((e) => ({ ...e, selected: false })),
          ...pastedEdges,
          ...pastedIncomingEdges,
        ]);
      }
    };

    const handleNativePaste = (event: ClipboardEvent) => {
      if (!enabled) return;
      if (!isFlowFocusedRef.current) return;
      if (isPasteBlockedByEditableTarget(event.target)) return;

      const clipboardInput = {
        files: event.clipboardData?.files ?? null,
        items: event.clipboardData
          ? Array.from(event.clipboardData.items)
          : null,
      };
      const hasOsFiles = clipboardHasOsFiles(clipboardInput);
      const mediaFiles = collectPasteMediaFiles(clipboardInput);
      const pasteText = event.clipboardData?.getData("text/plain") ?? "";
      const action = resolveCanvasPasteAction({
        mediaFiles,
        hasOsFiles,
        hasNodeClipboard:
          Boolean(clipboardRef.current) || parseFlowNodeClipboard(pasteText) != null,
      });

      if (action === "files") {
        event.preventDefault();
        void uploadFilesAsCanvasNodes(mediaFiles, resolvePasteFlowPosition(), {
          projectId: sourceProjectId,
          addNode,
          setNodes,
          dispatchCommand,
          adapters: createCanvasMediaUploadAdapters(),
          t: tTools,
        });
        return;
      }

      if (shouldAttemptNodeClipboardRead({ action, hasOsFiles })) {
        event.preventDefault();
        void handlePaste(pasteText);
        return;
      }

      if (shouldNotifyUnsupportedOsPaste({ hasOsFiles, mediaFiles })) {
        event.preventDefault();
        toast.error(tTools("toast.pasteMediaOnly"));
        return;
      }

      if (!hasOsFiles) {
        void handlePaste(pasteText);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!enabled) return;
      if (!isFlowFocusedRef.current) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      if (isPasteBlockedByEditableTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if (key === "c") {
        event.preventDefault();
        void handleCopy();
      }
    };

    copyNodesRef.current = handleCopy;
    pasteClipboardRef.current = (position) => handlePaste(undefined, position);

    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("paste", handleNativePaste, true);
    return () => {
      copyNodesRef.current = async () => {};
      pasteClipboardRef.current = async () => {};
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("paste", handleNativePaste, true);
    };
  }, [
    addNode,
    dispatchCommand,
    enabled,
    getViewport,
    screenToFlowPosition,
    setEdges,
    setNodes,
    sourceProjectId,
    validNodeTypes,
    wrapperRef,
  tTools]);

  const copyNodes = useCallback((nodeIds?: string[]) => copyNodesRef.current(nodeIds), []);
  const pasteClipboard = useCallback(
    (position?: { x: number; y: number }) => pasteClipboardRef.current(position),
    [],
  );
  const duplicateNodes = useCallback(
    async (nodeIds?: string[], position?: { x: number; y: number }) => {
      await copyNodesRef.current(nodeIds);
      await pasteClipboardRef.current(position);
    },
    [],
  );

  return { copyNodes, pasteClipboard, duplicateNodes };
}
