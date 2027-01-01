"use client";

import { useGroupRunController } from "@canvas/hooks/flow/useGroupRunController";
import { useTranslations } from "next-intl";
import React, {
  useMemo,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useRouter } from "@canvas/i18n/navigation";
import {
  getViewportForBounds,
  useEdgesState,
  useNodesState,
  useReactFlow,
  useStoreApi,
  useUpdateNodeInternals,
  type NodeTypes,
  type EdgeTypes,
  type Edge,
  type Node,
  type NodeChange,
} from "@xyflow/react";

import { CrescentSpinner } from "@/components/crescent-spinner";
import { TextNode } from "@canvas/components/flow/TextNode";
import { ImageNode } from "@canvas/components/flow/ImageNode";
import { VideoNode } from "@canvas/components/flow/VideoNode";
import { AudioNode } from "@canvas/components/flow/AudioNode";
import { UploadNode } from "@canvas/components/flow/UploadNode";
import { ProcessedImageNode } from "@canvas/components/flow/ProcessedImageNode";
import { ProcessedVideoNode } from "@canvas/components/flow/ProcessedVideoNode";
import { ProcessedAudioNode } from "@canvas/components/flow/ProcessedAudioNode";
import { GroupNode } from "@canvas/components/flow/GroupNode";
import { PanoramaNode } from "@canvas/components/flow/PanoramaNode";
import { ReversePromptNode } from "@canvas/components/flow/ReversePromptNode";
import { ClipTimelineNode } from "@canvas/components/flow/ClipTimelineNode";
import { DeletableSimpleBezierEdge } from "@canvas/components/flow/DeletableSimpleBezierEdge";

import { FlowTopBar } from "@canvas/components/flow/canvas/FlowTopBar";
import { withConnectionHandles } from "@canvas/lib/flow/nodeHandles";
import { readTitleTagColorId, stripTitleTagLit } from "@canvas/lib/flow/titleTagColor";
import {
  FlowSideActions,
  type FlowSideActionsProps,
} from "@canvas/components/flow/canvas/FlowSideActions";
import { FlowCanvasShellViewportBlock } from "@canvas/components/flow/canvas/FlowCanvasShellViewportBlock";
import { AgentPanelProvider, useAgentPanel } from "@canvas/components/flow/agent/AgentPanelContext";
import dynamic from "next/dynamic";

import {
  useFlowProject,
  useFlowFolder,
  convertDbNodesToFlowNodes,
  convertDbEdgesToFlowEdges,
  useUpdateFlowProject,
} from "@canvas/hooks/api/useFlow";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import {
  setCanvasRequestScope,
  clearCanvasRequestScope,
} from "@canvas/lib/canvasRequestScope";
import {
  FLOW_PROMPT_EDITOR_ATTR,
  armFlowPromptEditor,
  disarmFlowPromptEditor,
  isFlowCanvasDeleteKey,
  isFlowPromptEditorDomArmed,
  resolveFlowCanvasDeleteKeyCode,
  shouldReclaimCanvasDeleteFromPrompt,
} from "@canvas/lib/flow/flowCanvasDeleteKey";
import { useContextStore } from "@canvas/stores/contextStore";
import {
  buildScopedListUrl,
  parseWorkspaceScope,
} from "@canvas/hooks/useWorkspaceScopeFromUrl";
import { useFlowTaskUpdates } from "@canvas/hooks/flow/useFlowTaskUpdates";
import { useFlowPresence } from "@canvas/hooks/flow/useFlowPresence";
import {
  CLIP_TIMELINE_NODE_TYPE,
  clipTimelinePickBlockReason,
  playheadForClipTimelineDelete,
  readClipTimelineShownPlayhead,
  resolveClipTimelineDelete,
  type ClipTimelineSegment,
} from "@canvas/lib/flow/clipTimeline";
import { useClipTimelinePick } from "@canvas/hooks/flow/useClipTimelinePick";
import {
  DEFAULT_EDGE_OPTIONS,
  NODE_DEFAULT_HEIGHT,
  NODE_DEFAULT_WIDTH,
} from "@canvas/lib/flow/constants";
import { useFlowAddNode } from "@canvas/hooks/flow/useFlowAddNode";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import type { DispatchCommandOptions } from "@canvas/lib/flow/flowCanvasCommandController";
import {
  buildNodeDataPatch,
  dispatchCreatedNodesAndEdges,
  dispatchPatchesForNodeChanges,
  toPatchNodeCommand,
} from "@canvas/lib/flow/toCanvasCommands";
import { confirmDeleteElements } from "@canvas/lib/flow/flowStructuralCommands";
import { useMultiSelectHandle } from "@canvas/hooks/flow/useMultiSelectHandle";
import { parseMediaObjects } from "@canvas/lib/result-parser";
// 资产拖拽 payload 类型仍在节点/工具链中使用（DnD 已迁移到 useFlowDnD）
import { flowProjectToRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import { toast } from "sonner";
import type { PromptItem } from "@canvas/lib/prompt-library/prompt-library";
import { PromptLibraryDialog } from "@canvas/components/flow/prompt-library/PromptLibraryDialog";
import { plainTextToRichTextDoc } from "@canvas/lib/flow/textNodeRichText";
import { useFlowExpandInteractionStore } from "@canvas/stores/flowExpandInteractionStore";
import { useReferencePickStore } from "@canvas/stores/referencePickStore";
import { useFlowCanvasController } from "@canvas/hooks/flow/canvas/useFlowCanvasController";
import { useFlowNodeAlignmentSnap } from "@canvas/hooks/flow/useFlowNodeAlignmentSnap";
import { useFlowProjectLifecycle } from "@canvas/hooks/flow/canvas/useFlowProjectLifecycle";
import { useFlowPersistence } from "@canvas/hooks/flow/canvas/useFlowPersistence";
import { useFlowInteractions } from "@canvas/hooks/flow/canvas/useFlowInteractions";
import { useFlowDnD } from "@canvas/hooks/flow/canvas/useFlowDnD";
import { calculateCanvasCenter } from "@canvas/lib/flow/utils";
import { buildNodesAndEdgesFromWorkflowSnapshot } from "@canvas/lib/flow/workflow-snippet-insert";
import { getWorkflowSnippetById } from "@canvas/lib/api/workflow-snippets";
import {
  expandBatchCandidateNodes,
  extractDownloadItemsForBulk,
  getNodeSubjectMedia,
  readNodeDownloadName,
} from "@canvas/lib/flow/nodeCapabilities";
import { SubjectEditorDialog } from "@canvas/components/subjects/SubjectEditorDialog";
import type { SubjectAudio, SubjectCategory, SubjectImage, SubjectVideo } from "@canvas/types/subject";
import {
  buildCanvasNodeDownloadFileName,
  downloadMultipleFileItems,
  resolveDownloadFileName,
} from "@canvas/lib/download";
import { HANDLE_MENU_OPTIONS_BY_NODE_TYPE } from "@canvas/lib/flow/handleMenuOptions";
import {
  applyGroupLayout,
  applyCanvasLayout,
  applySelectionLayout,
  getEffectiveSelectedNodes,
  isSingleGroupOnlySelection,
  resolveSelectionLayoutTarget,
  type GroupLayoutType,
} from "@canvas/lib/flow/grouping";

import "@xyflow/react/dist/style.css";
import "@canvas/styles/react-flow.css";

/** 与上一次 canvasRect 比较，避免同数值重复 setState（scroll/布局抖动） */
const CANVAS_RECT_EPS = 0.5;

/** 未进过视口的节点没有 measured，用默认尺寸避免被收成一个点。 */
function boundsOfTitleTagNodes(
  nodes: Node[],
  getInternalNode: ReturnType<typeof useReactFlow>["getInternalNode"],
): { x: number; y: number; width: number; height: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of nodes) {
    const internal = getInternalNode(node.id);
    const abs = internal?.internals.positionAbsolute;
    if (!abs) continue;
    const width =
      positiveLength(internal.measured?.width) ??
      positiveLength(node.width) ??
      NODE_DEFAULT_WIDTH;
    const height =
      positiveLength(internal.measured?.height) ??
      positiveLength(node.height) ??
      NODE_DEFAULT_HEIGHT;
    minX = Math.min(minX, abs.x);
    minY = Math.min(minY, abs.y);
    maxX = Math.max(maxX, abs.x + width);
    maxY = Math.max(maxY, abs.y + height);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function positiveLength(value: number | null | undefined): number | null {
  return typeof value === "number" && value > 0 ? value : null;
}

function readClipTimelineSegments(value: unknown): ClipTimelineSegment[] {
  return Array.isArray(value) ? (value as ClipTimelineSegment[]) : [];
}

function readClipTimelinePlayhead(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

const PROMPT_EDITOR_SELECTOR = `[${FLOW_PROMPT_EDITOR_ATTR}]`;

function isPromptEditorTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(PROMPT_EDITOR_SELECTOR);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target.isContentEditable ||
    target.closest("[contenteditable='true']") ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.closest("input, textarea, select")
  ) {
    return true;
  }
  return false;
}

function canvasRectSnapshotsEqual(
  a: { top: number; left: number; width: number; height: number },
  b: { top: number; left: number; width: number; height: number },
  eps = CANVAS_RECT_EPS,
): boolean {
  return (
    Math.abs(a.top - b.top) < eps &&
    Math.abs(a.left - b.left) < eps &&
    Math.abs(a.width - b.width) < eps &&
    Math.abs(a.height - b.height) < eps
  );
}

export function FlowCanvasShell() {
  const t = useTranslations("flow");
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projectId = params?.id as string;

  const {
    getViewport,
    getNodes,
    getEdges,
    deleteElements,
    setViewport,
    screenToFlowPosition,
    zoomIn,
    zoomOut,
    fitView,
    setCenter,
    getInternalNode,
  } = useReactFlow();
  const flowStore = useStoreApi();

  const updateNodeInternals = useUpdateNodeInternals();

  const [isWorkflowLibraryOpen, setIsWorkflowLibraryOpen] = useState(false);
  const [isPromptLibraryOpen, setIsPromptLibraryOpen] = useState(false);
  const [isDownloadSelectionLoading, setIsDownloadSelectionLoading] = useState(false);
  const downloadSelectionLoadingRef = useRef(false);
  /** Agent Composer registers selection handler; React Flow calls it on selection-change. */
  const agentCanvasSelectionHandlerRef = useRef<((nodes: Node[]) => void) | null>(null);
  /** Agent Composer registers delete handler; React Flow calls it on nodes-delete. */
  const agentCanvasNodesDeletedHandlerRef = useRef<((nodes: Node[]) => void) | null>(null);

  const workspace = useContextStore((s) => s.workspace);
  const setWorkspace = useContextStore((s) => s.setWorkspace);
  const setCurrentTeamId = useContextStore((s) => s.setCurrentTeamId);

  /** 刷新 / 直链进入时 URL 带 scope=team，在首屏请求前恢复团队 workspace（workspace 不持久化） */
  useLayoutEffect(() => {
    if (projectId === "new") return;
    if (parseWorkspaceScope(searchParams.get("scope")) !== "team") return;
    const { currentTeamId } = useContextStore.getState();
    if (currentTeamId) {
      setWorkspace("team");
    }
  }, [projectId, searchParams, setWorkspace]);

  // ============ 加载项目数据 ============
  const { data: projectData, isLoading, isError: loadFailed } = useFlowProject(
    projectId === "new" ? undefined : projectId,
  );

  const projectName = projectData?.project?.name || t("shellCanvas.untitledProject");
  const canvasFolderId = projectData?.project?.folder_id ?? undefined;
  const isMigrationInProgress = Boolean(projectData?.project?.migrationInProgress);
  const canEditFlow =
    (projectId === "new" || projectData?.project?.permission !== "view") &&
    !isMigrationInProgress;
  const isReadOnlyFlow =
    projectId !== "new" &&
    (projectData?.project?.permission === "view" || isMigrationInProgress);
  const readOnlyBanner = isMigrationInProgress
    ? t("shellCanvas.migrating")
    : undefined;

  const canvasRequestScope = useMemo(():
    | CanvasRequestScope
    | undefined => {
    if (projectId === "new") return undefined;
    return flowProjectToRequestScope(projectData?.project);
  }, [projectData?.project, projectId]);

  const { data: canvasFolder } = useFlowFolder(
    typeof canvasFolderId === "string" ? canvasFolderId : undefined,
    true,
    canvasRequestScope,
  );
  const canvasFolderName = canvasFolder?.name?.trim() ? canvasFolder.name : null;

  const isTeamFlow = projectData?.project?.owner_type === "team";

  /** 团队画布加载成功后对齐 workspace，避免刷新后后续请求缺 X-Team-Id */
  useEffect(() => {
    const ownerId = projectData?.project?.owner_id;
    if (projectData?.project?.owner_type !== "team" || !ownerId) return;
    const { workspace, currentTeamId } = useContextStore.getState();
    if (workspace === "team" && currentTeamId === ownerId) return;
    setWorkspace("team");
    setCurrentTeamId(ownerId);
  }, [projectData?.project, setWorkspace, setCurrentTeamId]);

  useEffect(() => {
    if (projectId === "new" || !canvasRequestScope) return;
    setCanvasRequestScope(projectId, canvasRequestScope);
    return () => clearCanvasRequestScope(projectId);
  }, [projectId, canvasRequestScope]);

  useEffect(() => {
    return () => {
      useReferencePickStore.getState().exit();
    };
  }, [projectId]);

  // ============ 节点和边状态 ============
  const [nodes, setNodes, onNodesChangeInternal] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const dispatchCommandRef = useRef<
    (action: CanvasAction, options?: DispatchCommandOptions) => void
  >(() => {});
  const dispatchCommandsRef = useRef<
    (actions: readonly CanvasAction[], options?: DispatchCommandOptions) => void
  >(() => {});
  const dispatchCommandStable = useCallback(
    (action: CanvasAction, options?: DispatchCommandOptions) => {
      dispatchCommandRef.current(action, options);
    },
    [],
  );
  const dispatchCommandsStable = useCallback(
    (actions: readonly CanvasAction[], options?: DispatchCommandOptions) => {
      dispatchCommandsRef.current(actions, options);
    },
    [],
  );
  /** 正在缩放的节点 → 缩放前的快照，用于算逆命令（撤销要回到缩放前的尺寸） */
  const resizingNodesRef = useRef(new Map<string, Node>());
  const dragStartNodesRef = useRef<Map<string, Node>>(new Map());

  const [insertingWorkflowSnippetId, setInsertingWorkflowSnippetId] = useState<
    string | null
  >(null);
  const insertWorkflowInFlightRef = useRef(false);

  const handleInsertWorkflowSnippet = useCallback(
    async (
      snippetId: string,
      anchor?: { x: number; y: number },
      opts?: { skipFitView?: boolean },
    ) => {
      if (insertWorkflowInFlightRef.current) return;
      insertWorkflowInFlightRef.current = true;
      setInsertingWorkflowSnippetId(snippetId);
      try {
        const detail = await getWorkflowSnippetById(
          snippetId,
          canvasRequestScope,
        );
        const insertAnchorFlow = anchor ?? calculateCanvasCenter(getViewport());
        const built = buildNodesAndEdgesFromWorkflowSnapshot(
          detail.snapshot,
          insertAnchorFlow,
        );
        if (!built.ok) {
          toast.error(built.error);
          return;
        }
        const { nodes: nextNodes, edges: nextEdges, newNodeIds } = built;
        dispatchCreatedNodesAndEdges(
          dispatchCommandStable,
          projectId,
          nextNodes,
          nextEdges,
          "user",
        );
        dispatchCommandStable({
          type: "SELECT",
          nodeIds: newNodeIds,
          edgeIds: nextEdges.map((edge) => edge.id),
        });
        if (!opts?.skipFitView) {
          requestAnimationFrame(() => {
            fitView({
              nodes: newNodeIds.map((id) => ({ id })),
              padding: 0.2,
              duration: 320,
              maxZoom: 1.25,
            });
          });
        }
        toast.success(t("shellCanvas.inserted"));
      } catch (e) {
        const msg = e instanceof Error ? e.message : t("shellCanvas.insertFailed");
        toast.error(msg);
      } finally {
        insertWorkflowInFlightRef.current = false;
        setInsertingWorkflowSnippetId(null);
      }
    },
    [dispatchCommandStable, fitView, getViewport, canvasRequestScope, projectId, t],
  );

  const {
    addNode,
    addNodeAtCenter,
    addNodePairWithEdge,
    addNodeWithEdge,
    addConnection,
    addNodeAfter,
    addNodeBefore,
    addMultipleNodesAdjacent,
    addEdgesFromMultipleSources,
    addNodeWithEdgesFromMultipleSources,
  } = useFlowAddNode({
    projectId,
    dispatchCommand: dispatchCommandStable,
  });

  const {
    pickingTimelineId,
    startPicking: startClipTimelinePickingRaw,
    stopPicking: stopClipTimelinePicking,
    addFromNode: addClipTimelineFromNode,
  } = useClipTimelinePick({
    nodes,
    setNodes,
  });

  const startClipTimelinePick = useCallback(
    (timelineNodeId: string) => {
      if (!canEditFlow) return;
      startClipTimelinePickingRaw(timelineNodeId);
    },
    [canEditFlow, startClipTimelinePickingRaw],
  );

  const pickingTimelineIdRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    pickingTimelineIdRef.current = pickingTimelineId;
  }, [pickingTimelineId]);
  /** 用户点进提示词或 Tab 进去之后为 true。Edge 自动塞焦点时保持 false。 */
  const promptEditorArmedRef = useRef(false);
  const lastPickedSegmentsRef = useRef<unknown>(null);
  const lastPickedTimelineIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (canEditFlow) return;
    stopClipTimelinePicking();
  }, [canEditFlow, stopClipTimelinePicking]);

  // 选择模式里 setNodes 只改本地；把变更的 segments 补成 patch，刷新后还在。
  // addFromNode 已经把新片段写进 nodes，这里必须把上一份 segments 当 prior，
  // 否则 capturePriorState 记到的是追加后的数组，撤销会原地不动。
  useEffect(() => {
    if (!pickingTimelineId) {
      lastPickedSegmentsRef.current = null;
      lastPickedTimelineIdRef.current = null;
      return;
    }
    const timeline = nodes.find((node) => node.id === pickingTimelineId);
    if (!timeline) return;
    const segments = timeline.data?.segments;
    if (lastPickedTimelineIdRef.current !== pickingTimelineId) {
      lastPickedTimelineIdRef.current = pickingTimelineId;
      lastPickedSegmentsRef.current = segments;
      return;
    }
    if (lastPickedSegmentsRef.current === segments) return;
    const priorSegments = lastPickedSegmentsRef.current;
    lastPickedSegmentsRef.current = segments;
    const patch = buildNodeDataPatch({ segments });
    if (!patch) return;
    dispatchCommandStable(toPatchNodeCommand(projectId, pickingTimelineId, patch), {
      priorNodes: [
        {
          ...timeline,
          data: {
            ...timeline.data,
            segments: priorSegments,
          },
        },
      ],
    });
  }, [dispatchCommandStable, nodes, pickingTimelineId, projectId]);

  const handleClipTimelinePickNodeClick = useCallback(
    (_event: ReactMouseEvent, node: Node) => {
      if (!pickingTimelineIdRef.current) return;
      if (clipTimelinePickBlockReason(node) === "duration-pending") {
        toast.error(t("shellCanvas.durationNotReady"));
        return;
      }
      addClipTimelineFromNode(node.id);
    },
    [addClipTimelineFromNode, t],
  );

  const clipTimelineSelectionKindRef = useRef<"click" | "marquee" | null>(
    null,
  );
  const clipTimelineSelectionEpochRef = useRef(0);

  const handleCanvasNodeClick = useCallback(
    (_event: ReactMouseEvent, node: Node) => {
      handleClipTimelinePickNodeClick(_event, node);
      const clickedId = node.id;
      const epoch = ++clipTimelineSelectionEpochRef.current;
      // 选中在 onNodesChange 里落地，松开后再看是不是只剩这一条时间线。
      const markClick = () => {
        if (clipTimelineSelectionEpochRef.current !== epoch) return;
        const selected = getNodes().filter((item) => item.selected);
        const only = selected.length === 1 ? selected[0] : null;
        if (only?.id === clickedId && only.type === CLIP_TIMELINE_NODE_TYPE) {
          clipTimelineSelectionKindRef.current = "click";
        }
      };
      markClick();
      requestAnimationFrame(markClick);
    },
    [getNodes, handleClipTimelinePickNodeClick],
  );

  const handleCanvasSelectionStart = useCallback(() => {
    clipTimelineSelectionEpochRef.current += 1;
    clipTimelineSelectionKindRef.current = "marquee";
  }, []);

  const onNodesChangeInternalWrapped = useCallback(
    (changes: NodeChange<Node>[]) => {
      // 参考挑选 / 剪辑时间线挑选时保持当前选中集，点其他节点不改选中。
      const applied =
        useReferencePickStore.getState().anchorNodeId ||
        pickingTimelineIdRef.current
          ? changes.filter((change) => change.type !== "select")
          : changes;
      if (applied.length === 0) return;

      // 缩放首帧要在 changes 落地前留快照：中间帧已经把尺寸写进本地 nodes，
      // 结束时再取当前状态当 prior，撤销就会退化成原地不动
      for (const change of applied) {
        if (change.type !== "dimensions") continue;
        if (!(change as { resizing?: boolean }).resizing) continue;
        if (resizingNodesRef.current.has(change.id)) continue;
        const prior = getNodes().find((current) => current.id === change.id);
        if (prior) resizingNodesRef.current.set(change.id, prior);
      }

      onNodesChangeInternal(applied);
      for (const change of applied) {
        if (change.type === "dimensions") {
          const resizing = (change as { resizing?: boolean }).resizing;
          if (!resizing && resizingNodesRef.current.has(change.id)) {
            const prior = resizingNodesRef.current.get(change.id);
            resizingNodesRef.current.delete(change.id);
            const width = change.dimensions?.width;
            const height = change.dimensions?.height;
            const patch = buildNodeDataPatch({}, { width, height });
            if (patch) {
              dispatchCommandStable(
                toPatchNodeCommand(projectId, change.id, patch),
                prior ? { priorNodes: [prior] } : undefined,
              );
            }
          }
        }

        if (change.type !== "dimensions" && change.type !== "position")
          continue;

        const changeId =
          "id" in change && typeof (change as { id?: unknown }).id === "string"
            ? (change as { id: string }).id
            : "item" in change &&
                (change as { item?: { id?: unknown } }).item &&
                typeof (change as { item: { id?: unknown } }).item.id ===
                  "string"
              ? (change as { item: { id: string } }).item.id
              : undefined;

        if (changeId) updateNodeInternals(changeId);
      }
    },
    [
      dispatchCommandStable,
      getNodes,
      onNodesChangeInternal,
      projectId,
      updateNodeInternals,
    ],
  );

  const {
    guides: alignmentGuides,
    handleNodeDrag: handleNodeAlignmentDrag,
    handleNodeDragStart: handleNodeAlignmentDragStart,
    handleNodeDragStop: handleNodeAlignmentDragStop,
    wrapOnNodesChange: wrapAlignmentNodesChange,
    getAlignmentSnapAbs,
  } = useFlowNodeAlignmentSnap({
    enabled: canEditFlow,
    getNodes,
    setNodes,
  });

  const onNodesChange = useCallback(
    (changes: NodeChange<Node>[]) => wrapAlignmentNodesChange(onNodesChangeInternalWrapped)(changes),
    [wrapAlignmentNodesChange, onNodesChangeInternalWrapped],
  );

  // ============ 检查是否有节点处于画笔模式或裁剪模式 ============
  const hasAnyNodeInDrawingOrCropMode = useMemo(() => {
    return nodes.some((node) => node.draggable === false);
  }, [nodes]);

  // 默认开启仅渲染可见元素；?virtualize=0 关闭；?virtualize=1 显式开启（与默认一致）
  const onlyRenderVisibleElements = searchParams.get("virtualize") !== "0";

  // ============ 持久化（恢复 + 自动保存 + beforeunload） ============
  const {
    isRestoring,
    isDataReady,
    isSaving,
    dispatchCommand,
    dispatchCommands,
    submitOperation,
    flushCommands,
    retrySave,
    dropPendingForCreatedNodes,
    saveError,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useFlowPersistence({
    projectId,
    canEdit: canEditFlow,
    nodes,
    edges,
    projectData,
    isLoading,
    setNodes: (next) => setNodes(next),
    setEdges: (next) => setEdges(next),
    setViewport,
    convertDbNodesToFlowNodes,
    convertDbEdgesToFlowEdges,
    requestScope: canvasRequestScope,
  });
  useLayoutEffect(() => {
    dispatchCommandRef.current = dispatchCommand;
  }, [dispatchCommand]);
  useLayoutEffect(() => {
    dispatchCommandsRef.current = dispatchCommands;
  }, [dispatchCommands]);

  const perfStartRef = useRef<number | null>(null);
  const perfEnabledRef = useRef(false);

  useEffect(() => {
    perfEnabledRef.current =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("perf") === "1";
    if (perfEnabledRef.current) {
      perfStartRef.current = performance.now();
    }
  }, []);

  useEffect(() => {
    if (!isDataReady) return;
    if (!perfEnabledRef.current) return;
    const start = perfStartRef.current;
    if (start == null) return;
    const cost = Math.round(performance.now() - start);
    console.log(
      `[flow perf] dataReady=${cost}ms nodes=${nodes.length} edges=${edges.length}`,
    );
  }, [isDataReady, nodes.length, edges.length]);

  // ReactFlow 容器 ref：供 interactions/canvas/dnd 使用
  const reactFlowWrapperRef = useRef<HTMLDivElement>(null);
  const [canvasRect, setCanvasRect] = useState<DOMRect | null>(null);

  // ============ 交互能力（copy/paste + undo/redo + edge selection） ============
  const { copyNodes, duplicateNodes } = useFlowInteractions({
    wrapperRef: reactFlowWrapperRef,
    projectId,
    nodes,
    edges,
    setNodes,
    setEdges,
    screenToFlowPosition,
    getViewport,
    addNode,
    dispatchCommand: dispatchCommandStable,
    undo,
    redo,
    canUndo,
    canRedo,
    isDataReady,
    canEdit: canEditFlow,
  });

  const [subjectDraft, setSubjectDraft] = useState<{
    images?: SubjectImage[];
    video?: SubjectVideo;
    audio?: SubjectAudio;
    category?: SubjectCategory;
    name?: string;
  } | null>(null);

  const handleCopyNodes = useCallback(
    (nodeIds: string[]) => {
      void copyNodes(nodeIds);
    },
    [copyNodes],
  );

  const handleDuplicateNodes = useCallback(
    (nodeIds: string[]) => {
      const first = getNodes().find((node) => nodeIds.includes(node.id));
      const abs = first
        ? (getInternalNode(first.id)?.internals.positionAbsolute ?? first.position)
        : null;
      const position = abs ? { x: abs.x + 48, y: abs.y + 48 } : undefined;
      void duplicateNodes(nodeIds, position);
    },
    [duplicateNodes, getInternalNode, getNodes],
  );

  const handleDeleteNodes = useCallback(
    (nodeIds: string[]) => {
      if (nodeIds.length === 0) return;
      void deleteElements({ nodes: nodeIds.map((id) => ({ id })) });
    },
    [deleteElements],
  );

  const handleSaveNodeToSubjects = useCallback(
    (nodeId: string) => {
      const node = getNodes().find((item) => item.id === nodeId);
      const media = node ? getNodeSubjectMedia(node) : null;
      if (!media) return;
      if (media.kind === "video") {
        setSubjectDraft({
          video: { url: media.url, fileName: media.fileName },
          category: "video",
          name: media.fileName.slice(0, 20),
        });
        return;
      }
      if (media.kind === "audio") {
        setSubjectDraft({
          audio: { url: media.url, fileName: media.fileName },
          category: "audio",
          name: media.fileName.slice(0, 20),
        });
        return;
      }
      setSubjectDraft({
        images: [{ id: media.id, url: media.url, fileName: media.fileName }],
        name: media.fileName.slice(0, 20),
      });
    },
    [getNodes],
  );

  const updateNode = useCallback(
    (
      nodeId: string,
      updates: Partial<Node["data"]> & { width?: number; height?: number },
      options?: DispatchCommandOptions,
    ) => {
      const { width, height, ...dataUpdates } = updates;
      const patch = buildNodeDataPatch(
        dataUpdates as Record<string, unknown>,
        { width, height },
      );
      if (!patch) return;
      dispatchCommandStable(toPatchNodeCommand(projectId, nodeId, patch), options);
    },
    [dispatchCommandStable, projectId],
  );

  // auto-save/beforeunload 已迁移到 useFlowPersistence

  // ============ 禁用左右滑动返回/前进手势 ============
  const [reactFlowWrapperRect, setReactFlowWrapperRect] =
    useState<DOMRect | null>(null);
  useEffect(() => {
    const preventSwipeNavigation = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;

      const target = e.target as HTMLElement | null;
      if (!target) return;

      const inReactFlowCanvas =
        !!target.closest(".react-flow__pane") ||
        !!target.closest(".react-flow__viewport");
      if (!inReactFlowCanvas) return;
      e.preventDefault();
    };

    const wrapper = reactFlowWrapperRef.current;
    if (!wrapper) return;

    wrapper.addEventListener("wheel", preventSwipeNavigation, {
      passive: false,
    });

    return () => {
      wrapper.removeEventListener(
        "wheel",
        preventSwipeNavigation as EventListener,
      );
    };
  }, []);

  useEffect(() => {
    let rafId: number | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let cancelled = false;
    let observerBound = false;
    /** 上一次已提交到 state 的几何快照（用于去重） */
    let lastCommittedSnapshot: {
      top: number;
      left: number;
      width: number;
      height: number;
    } | null = null;
    let scrollRafId: number | null = null;

    const updateRect = () => {
      const el = reactFlowWrapperRef.current;
      if (!el) {
        if (lastCommittedSnapshot !== null) {
          lastCommittedSnapshot = null;
          setCanvasRect(null);
        }
        return;
      }

      const rect = el.getBoundingClientRect();
      const next = {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };

      if (
        lastCommittedSnapshot !== null &&
        canvasRectSnapshotsEqual(lastCommittedSnapshot, next)
      ) {
        return;
      }

      lastCommittedSnapshot = next;
      setCanvasRect(rect);
    };

    const scheduleUpdateRectFromScroll = () => {
      if (scrollRafId !== null) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = null;
        updateRect();
      });
    };

    updateRect();

    const tryBindObserver = () => {
      if (cancelled || observerBound) return;
      const wrapper = reactFlowWrapperRef.current;
      if (wrapper && typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          updateRect();
        });
        resizeObserver.observe(wrapper);
        observerBound = true;
        updateRect();
        return;
      }

      // 多帧重试，直到 ref 就绪并绑定 observer
      rafId = window.requestAnimationFrame(tryBindObserver);
    };
    rafId = window.requestAnimationFrame(tryBindObserver);

    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", scheduleUpdateRectFromScroll, {
      capture: true,
      passive: true,
    });
    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", scheduleUpdateRectFromScroll, {
        capture: true,
      });
    };
  }, []);

  // ============ 监听任务更新（Realtime + 备份轮询） ============
  useFlowTaskUpdates({
    projectId,
    nodes,
    setNodes,
    isDataReady,
    requestScope: canvasRequestScope,
    dispatchCommand: dispatchCommandStable,
  });

  // ============ 画布在线成员（仅团队项目 & 数据 ready 时订阅 Presence） ============
  const presenceEnabled =
    projectId !== "new" && isDataReady && isTeamFlow === true;
  const { onlineMembers } = useFlowPresence({
    projectId,
    enabled: presenceEnabled,
  });

  // ============ 自动设置封面 ============
  const updateProjectMutation = useUpdateFlowProject();
  const hasSetCoverRef = useRef(false);

  useEffect(() => {
    if (!canEditFlow || !isDataReady || projectId === "new" || !projectData?.project) return;
    if (projectData.project.cover_url) {
      hasSetCoverRef.current = true;
      return;
    }
    if (hasSetCoverRef.current) return;

    const completedImageNode = nodes.find((node) => {
      const nodeType = node.type;
      const status = node.data?.status as string | undefined;
      const result = node.data?.result as string | undefined;

      if (
        nodeType !== "imageNode" &&
        nodeType !== "processedImageNode" &&
        nodeType !== "uploadNode"
      ) {
        return false;
      }

      if (status !== "completed") return false;
      if (!result) return false;
      return true;
    });

    if (!completedImageNode) return;

    const imageObjects = parseMediaObjects(
      completedImageNode.data?.result as string | undefined,
    );
    const firstImageUrl = imageObjects[0]?.url;
    if (!firstImageUrl) return;

    hasSetCoverRef.current = true;
    updateProjectMutation.mutate(
      { projectId, cover_url: firstImageUrl },
      {
        onSuccess: () => {
          console.log("[auto cover] cover set:", firstImageUrl);
        },
        onError: (error) => {
          console.error("[auto cover] failed to set cover:", error);
          hasSetCoverRef.current = false;
        },
      },
    );
  }, [
    isDataReady,
    projectId,
    projectData?.project,
    nodes,
    updateProjectMutation,
    canEditFlow,
  ]);

  // ============ 节点类型注册 ============
  const nodeTypes = useMemo(
    () => ({
      textNode: TextNode,
      imageNode: ImageNode,
      videoNode: VideoNode,
      audioNode: AudioNode,
      uploadNode: UploadNode,
      processedImageNode: ProcessedImageNode,
      processedVideoNode: ProcessedVideoNode,
      processedAudioNode: ProcessedAudioNode,
      groupNode: GroupNode,
      panoramaNode: PanoramaNode,
      reversePromptNode: ReversePromptNode,
      [CLIP_TIMELINE_NODE_TYPE]: ClipTimelineNode,
    }),
    [],
  ) satisfies NodeTypes;

  // ============ 边类型 ============
  const edgeTypes = useMemo(
    () => ({
      simplebezier: DeletableSimpleBezierEdge,
    }),
    [],
  ) satisfies EdgeTypes;

  // copy/paste 已迁移到 useFlowInteractions

  // ============ Canvas Controller（页面级 UI state/handler 编排） ============
  const controller = useFlowCanvasController({
    projectId,
    getViewport,
    screenToFlowPosition,
    zoomIn,
    zoomOut,
    getNodes,
    setNodes,
    addNode,
    addNodeAtCenter,
    addNodePairWithEdge,
    addNodeWithEdge,
    addConnection,
    undo,
    redo,
    canUndo,
    canRedo,
    handleMenuOptionsByNodeType: HANDLE_MENU_OPTIONS_BY_NODE_TYPE,
    getAlignmentSnapAbs,
    dispatchCommand: dispatchCommandStable,
    submitOperation,
  });

  const handleClipTimelinePaneClick = useCallback(() => {
    if (pickingTimelineIdRef.current) stopClipTimelinePicking();
    controller.handlePaneClick();
  }, [controller, stopClipTimelinePicking]);

  const deleteKeyCode = useMemo(
    () => resolveFlowCanvasDeleteKeyCode({ hasAnyNodeInDrawingOrCropMode }),
    [hasAnyNodeInDrawingOrCropMode],
  );

  // Edge 选中节点后会把焦点自动送进刚挂载的提示词。记下用户有没有真的点进去。
  useEffect(() => {
    const tabIntoEditorRef = { current: false };
    const armFromPointer = (event: Event) => {
      if (!isPromptEditorTarget(event.target)) return;
      promptEditorArmedRef.current = true;
      armFlowPromptEditor(event.target);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      tabIntoEditorRef.current = event.key === "Tab";
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Tab") tabIntoEditorRef.current = false;
    };
    let blurringPrompt = false;
    const blurUnarmedPrompt = (target: EventTarget | null) => {
      if (blurringPrompt) return;
      const armed =
        promptEditorArmedRef.current || isFlowPromptEditorDomArmed(target);
      if (isPromptEditorTarget(target) && (tabIntoEditorRef.current || armed)) {
        promptEditorArmedRef.current = true;
        if (tabIntoEditorRef.current) armFlowPromptEditor(target);
        return;
      }
      if (
        !shouldReclaimCanvasDeleteFromPrompt({
          promptEditorArmed: armed,
          focusInsidePromptEditor: isPromptEditorTarget(target),
        })
      ) {
        return;
      }
      const editable =
        target instanceof Element
          ? target.closest<HTMLElement>("[contenteditable='true']")
          : null;
      if (!editable) return;
      blurringPrompt = true;
      editable.blur();
      blurringPrompt = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      blurUnarmedPrompt(event.target);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!isPromptEditorTarget(event.target)) return;
      if (isPromptEditorTarget(event.relatedTarget)) return;
      // 切到其他窗口时 relatedTarget 为空，回来后仍应视为正在编辑
      if (event.relatedTarget == null) return;
      promptEditorArmedRef.current = false;
      disarmFlowPromptEditor(event.target);
    };
    window.addEventListener("pointerdown", armFromPointer, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("focusin", onFocusIn, true);
    window.addEventListener("focusout", onFocusOut, true);
    return () => {
      window.removeEventListener("pointerdown", armFromPointer, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("focusin", onFocusIn, true);
      window.removeEventListener("focusout", onFocusOut, true);
    };
  }, []);

  // 单击选中的剪辑时间线：Delete / Backspace 按播放头删片段，不交给 React Flow。
  // 框选、多选沿用现有删节点。写回片段时带上改之前的 segments 和 playhead。
  // Edge 自动聚焦提示词时，这里直接删选中节点，避免 Delete 被编辑器吃掉。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFlowCanvasDeleteKey(event)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const reclaimFromPrompt = shouldReclaimCanvasDeleteFromPrompt({
        promptEditorArmed:
          promptEditorArmedRef.current || isFlowPromptEditorDomArmed(event.target),
        focusInsidePromptEditor: isPromptEditorTarget(event.target),
      });
      if (isTypingTarget(event.target) && !reclaimFromPrompt) return;
      if (!canEditFlow || deleteKeyCode == null) return;
      if (pickingTimelineIdRef.current) return;
      if (useReferencePickStore.getState().anchorNodeId) return;
      const expand = useFlowExpandInteractionStore.getState();
      if (
        expand.submittingNodeId != null ||
        (expand.expandNodeId != null && expand.blockSelection)
      ) {
        return;
      }

      const selected = getNodes().filter((node) => node.selected);
      const only = selected.length === 1 ? selected[0] : null;
      if (
        !only ||
        only.type !== CLIP_TIMELINE_NODE_TYPE ||
        clipTimelineSelectionKindRef.current !== "click"
      ) {
        if (!reclaimFromPrompt) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        const editable =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>("[contenteditable='true']")
            : null;
        editable?.blur();
        const edges = getEdges().filter((edge) => edge.selected);
        if (selected.length === 0 && edges.length === 0) return;
        void deleteElements({
          nodes: selected.map((node) => ({ id: node.id })),
          edges: edges.map((edge) => ({ id: edge.id })),
        });
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      const segments = readClipTimelineSegments(only.data?.segments);
      const savedPlayhead = readClipTimelinePlayhead(only.data?.playhead);
      const playhead = playheadForClipTimelineDelete(
        savedPlayhead,
        readClipTimelineShownPlayhead(only.id),
      );
      const next = resolveClipTimelineDelete(segments, playhead);
      if (next.deleteNode) {
        void deleteElements({ nodes: [{ id: only.id }] });
        return;
      }
      updateNode(
        only.id,
        { segments: next.segments, playhead: next.playhead },
        {
          priorNodes: [
            {
              ...only,
              data: {
                ...only.data,
                segments,
                playhead: savedPlayhead,
              },
            },
          ],
        },
      );
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [canEditFlow, deleteElements, deleteKeyCode, getEdges, getNodes, updateNode]);

  const controllerNodeDragStart = controller.handleNodeDragStart;
  const controllerNodeDragStop = controller.handleNodeDragStop;

  const handleNodeDragStart = useCallback(
    (event: ReactMouseEvent, node: Node, nodes: Node[]) => {
      const startMap = new Map<string, Node>();
      for (const current of getNodes()) {
        if (current.selected || current.id === node.id) {
          startMap.set(current.id, current);
        }
      }
      dragStartNodesRef.current = startMap;
      handleNodeAlignmentDragStart(event, node, nodes);
      controllerNodeDragStart?.(event, node);
    },
    [controllerNodeDragStart, getNodes, handleNodeAlignmentDragStart],
  );

  const handleNodeDragStop = useCallback(
    (event: ReactMouseEvent, node: Node, nodes: Node[]) => {
      handleNodeAlignmentDragStop(event, node, nodes);
      const before = [...dragStartNodesRef.current.values()];
      const afterIds = new Set(dragStartNodesRef.current.keys());
      const after = getNodes().filter((current) => afterIds.has(current.id));
      // 先让 controller 算出重挂载决策（真正的 patch 仍在 rAF 里发），
      // 它那条 patch 自带 position，这里必须跳过同一节点，否则一次拖拽两条历史
      const reparentedId = controllerNodeDragStop?.(event, node, before) ?? null;
      dispatchPatchesForNodeChanges(
        dispatchCommandsStable,
        projectId,
        before,
        reparentedId ? after.filter((current) => current.id !== reparentedId) : after,
      );
      dragStartNodesRef.current = new Map();
    },
    [
      dispatchCommandsStable,
      getNodes,
      handleNodeAlignmentDragStop,
      controllerNodeDragStop,
      projectId,
    ],
  );

  // ============ 多选节点批量连线（"+"按钮拖拽） ============
  const multiSelectHandle = useMultiSelectHandle({
    nodes,
    canvasRect,
    getViewport,
    screenToFlowPosition,
    onConnectToExistingNode: useCallback(
      (targetNodeId: string) => {
        const sourceIds = nodes.filter((n) => n.selected).map((n) => n.id);
        addEdgesFromMultipleSources(sourceIds, targetNodeId);
      },
      [nodes, addEdgesFromMultipleSources],
    ),
    onConnectToEmpty: useCallback(
      (
        screenPos: { x: number; y: number },
        flowPos: { x: number; y: number },
      ) => {
        // 弹出节点类型菜单；实际的创建逻辑在 onHandleMenuSelect 的 __multi__ 分支处理
        controller.setHandleMenuState({
          screenPosition: screenPos,
          flowPosition: flowPos,
          options: ["textNode", "imageNode", "videoNode"],
          nodeId: "__multi__",
          handleType: "source",
          showPreviewLine: false,
          onSelect: () => {},
        });
      },
      [controller],
    ),
  });

  // 仅用于“拖拽连线松到空白处”时的临时预览线：在 effect 中读取 ref，避免 render 期间访问 ref
  useEffect(() => {
    if (!controller.handleMenuState?.showPreviewLine) return;

    const updateRect = () => {
      const rect = reactFlowWrapperRef.current?.getBoundingClientRect() ?? null;
      setReactFlowWrapperRect(rect);
    };

    updateRect();
    window.addEventListener("resize", updateRect);
    return () => window.removeEventListener("resize", updateRect);
  }, [controller.handleMenuState?.showPreviewLine]);

  const canvasNodes = useMemo(
    () => nodes.map((node) => withConnectionHandles(node)),
    [nodes],
  );

  const [activeTitleTagId, setActiveTitleTagId] = useState<string | null>(null);
  const stageNodes = useMemo(() => stripTitleTagLit(canvasNodes), [canvasNodes]);
  const groupRunController = useGroupRunController({ nodes: stageNodes, edges, isReadOnly: !canEditFlow, projectId });
  useEffect(() => {
    setNodes((current) => {
      const next = stripTitleTagLit(current);
      return next === current ? current : next;
    });
  }, [setNodes]);
  const focusTitleTagNode = useCallback(
    (nodeId: string) => {
      setNodes((current) => {
        let changed = false;
        const next = current.map((node) => {
          const selected = node.id === nodeId;
          if (Boolean(node.selected) === selected) return node;
          changed = true;
          return { ...node, selected };
        });
        return changed ? next : current;
      });
      const bounds = boundsOfTitleTagNodes(
        getNodes().filter((node) => node.id === nodeId),
        getInternalNode,
      );
      if (!bounds) return;
      setCenter(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, {
        duration: 300,
        zoom: 1,
      });
    },
    [getInternalNode, getNodes, setCenter, setNodes],
  );
  const focusTitleTagColor = useCallback(
    (colorId: string | null) => {
      setActiveTitleTagId(colorId);
      if (!colorId) return;
      const bounds = boundsOfTitleTagNodes(
        getNodes().filter(
          (node) => readTitleTagColorId(node.data?.titleTagColor) === colorId,
        ),
        getInternalNode,
      );
      if (!bounds) return;
      const { width, height, minZoom } = flowStore.getState();
      if (width <= 0 || height <= 0) return;
      const viewport = getViewportForBounds(
        bounds,
        width,
        height,
        minZoom,
        1.25,
        0.2,
      );
      void setViewport(viewport, { duration: 300 });
    },
    [flowStore, getInternalNode, getNodes, setViewport],
  );

  const isEmpty = useMemo(() => {
    return isDataReady && nodes.length === 0 && edges.length === 0;
  }, [isDataReady, nodes.length, edges.length]);

  // ============ 拖拽/拖入（资产拖拽 + 文件拖入上传） ============
  const { handlePaneDragOver, handlePaneDrop } = useFlowDnD({
    projectId,
    screenToFlowPosition,
    addNode,
    setNodes,
    dispatchCommand: dispatchCommandStable,
    onDropWorkflowSnippet: (snippetId, anchor) =>
      handleInsertWorkflowSnippet(snippetId, anchor, { skipFitView: true }),
  });

  const handleAgentCanvasSelectionChange = useCallback(
    ({ nodes: selectedNodes }: { nodes: Node[] }) => {
      agentCanvasSelectionHandlerRef.current?.(selectedNodes);
    },
    [],
  );

  const handleLayoutGroupNodes = useCallback(
    (groupId: string, layout: GroupLayoutType) => {
      if (!canEditFlow) return;
      const currentNodes = getNodes();
      const currentEdges = getEdges();
      const nextNodes = applyGroupLayout(currentNodes, currentEdges, groupId, layout);
      dispatchPatchesForNodeChanges(
        dispatchCommandsStable,
        projectId,
        currentNodes,
        nextNodes,
      );
    },
    [canEditFlow, dispatchCommandsStable, getEdges, getNodes, projectId],
  );

  const handleLayoutSelection = useCallback(
    (layout: GroupLayoutType) => {
      if (!canEditFlow) return;
      const currentNodes = getNodes();
      const selectedNodes = currentNodes.filter((n) => n.selected);
      const effectiveSelectedNodes = getEffectiveSelectedNodes(selectedNodes);
      if (isSingleGroupOnlySelection(effectiveSelectedNodes)) return;
      const target = resolveSelectionLayoutTarget(
        effectiveSelectedNodes,
        currentNodes,
      );
      if (!target) return;
      const currentEdges = getEdges();
      const nextNodes = applySelectionLayout(
        currentNodes,
        currentEdges,
        target,
        layout,
      );
      dispatchPatchesForNodeChanges(
        dispatchCommandsStable,
        projectId,
        currentNodes,
        nextNodes,
      );
    },
    [canEditFlow, dispatchCommandsStable, getEdges, getNodes, projectId],
  );

  const handleInsertPrompt = useCallback(
    (item: PromptItem) => {
      if (!canEditFlow) return;
      addNodeAtCenter("textNode", {
        data: {
          name: item.title.slice(0, 60),
          result: item.prompt,
          richText: plainTextToRichTextDoc(item.prompt),
          status: "idle",
        },
      });
      toast.success(t("promptLibrary.inserted"));
    },
    [addNodeAtCenter, canEditFlow, t],
  );

  const handleAutoLayout = useCallback(() => {
    if (!canEditFlow) return;
    const currentNodes = getNodes();
    const layoutedNodes = applyCanvasLayout(currentNodes, getEdges());
    dispatchPatchesForNodeChanges(
      dispatchCommandsStable,
      projectId,
      currentNodes,
      layoutedNodes,
    );
    setNodes(
      layoutedNodes.map((n) => ({
        ...n,
        style: { ...n.style, transition: "transform 0.55s cubic-bezier(0.4, 0, 0.2, 1)" },
      })),
    );
    setTimeout(() => {
      setNodes((nds) =>
        nds.map((n) => {
          const { transition: _t, ...rest } = (n.style ?? {}) as Record<string, unknown>;
          void _t;
          return { ...n, style: rest as React.CSSProperties };
        }),
      );
      fitView({ duration: 400, padding: 0.12 });
    }, 600);
  }, [canEditFlow, dispatchCommandsStable, fitView, getEdges, getNodes, projectId, setNodes]);

  // edge selection 已迁移到 useFlowInteractions

  const defaultEdgeOptions = useMemo(() => DEFAULT_EDGE_OPTIONS, []);

  const handleDownloadSelection = useCallback(async () => {
    if (downloadSelectionLoadingRef.current) return;

    const selected = nodes.filter((n) => n.selected);
    const expanded = expandBatchCandidateNodes(nodes, selected);
    const items = extractDownloadItemsForBulk(expanded);

    if (items.length === 0) {
      toast.error(t("shellCanvas.noDownload"));
      return;
    }

    downloadSelectionLoadingRef.current = true;
    setIsDownloadSelectionLoading(true);

    try {
      await downloadMultipleFileItems(
        items.map((item) => ({
          url: item.url,
          filename: buildCanvasNodeDownloadFileName({
            folderName: canvasFolderName,
            canvasName: projectName,
            nodeName: readNodeDownloadName(item.node),
            sourceFileName: resolveDownloadFileName(item.url),
          }),
        })),
      );
    } finally {
      downloadSelectionLoadingRef.current = false;
      setIsDownloadSelectionLoading(false);
    }
  }, [canvasFolderName, nodes, projectName, t]);

  // ============ 删除节点：关闭对应导演会话，阻止迟到保存写回；同步 Agent Composer ============
  const onBeforeDelete = useCallback(
    async ({ nodes: deletingNodes, edges: deletingEdges }: { nodes: Node[]; edges: Edge[] }) => {
      if (!canEditFlow) return false;
      return confirmDeleteElements({
        projectId,
        deletingNodes,
        deletingEdges,
        allNodes: getNodes(),
        allEdges: getEdges(),
        submitOperation,
      });
    },
    [canEditFlow, getEdges, getNodes, projectId, submitOperation],
  );

  const onNodesDelete = useCallback((deleted: Node[]) => {
    agentCanvasNodesDeletedHandlerRef.current?.(deleted);
  }, []);
  const onEdgesDelete = useCallback(() => {}, []);

  // ============ 生命周期（new 创建 + 标题 + 最小时长 loading） ============
  const isExistingProjectLoading =
    projectId !== "new" && (isLoading || isRestoring);

  const lifecycle = useFlowProjectLifecycle({
    projectId,
    routerReplace: router.replace,
    isExistingProjectLoading,
    projectName,
  });

  const handleBack = useCallback(() => {
    router.push(buildScopedListUrl("/flow", workspace));
  }, [router, workspace]);

  if (loadFailed && projectId !== "new") {
    return <div className="grid h-dvh place-content-center gap-5 text-center">
      <p>画布不存在或本机数据暂时不可用</p>
      <button onClick={handleBack}>返回画布列表</button>
    </div>;
  }

  if (lifecycle.shouldShowLoadingVideo) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <CrescentSpinner size={32} label="正在打开画布" />
          <p className="text-sm">{t("shellCanvas.loading")}</p>
        </div>
      </div>
    );
  }

  return (
    <AgentPanelProvider projectId={projectId} isReadOnly={isReadOnlyFlow}>
    <div className="relative h-screen w-full bg-background">
      <FlowTopBar
        isSaving={isSaving}
        saveError={saveError}
        onRetrySave={retrySave}
        onBack={handleBack}
        titleInputRef={lifecycle.titleInputRef}
        titleValue={lifecycle.titleValue}
        onTitleChange={lifecycle.handleTitleChange}
        onTitleBlur={lifecycle.handleTitleBlur}
        onTitleKeyDown={lifecycle.handleTitleKeyDown}
        isTitleDisabled={projectId === "new" || !canEditFlow}
        isReadOnly={isReadOnlyFlow}
        readOnlyBanner={readOnlyBanner}
        onlineMembers={presenceEnabled ? onlineMembers : undefined}
        activeTitleTagId={activeTitleTagId}
        onActiveTitleTagChange={focusTitleTagColor}
        onClearTitleTags={(nodeIds) => {
          dispatchCommandsRef.current(
            nodeIds.map((nodeId) =>
              toPatchNodeCommand(projectId, nodeId, {
                data: { titleTagColor: null, titleTagColorAt: null },
              }),
            ),
          );
        }}
        onFocusTitleTagNode={focusTitleTagNode}
        projectId={projectId}
        isHistoryOpen={controller.isHistoryPanelOpen}
        onHistoryOpenChange={controller.setIsHistoryPanelOpen}
        isWorkflowOpen={isWorkflowLibraryOpen}
        onWorkflowOpenChange={setIsWorkflowLibraryOpen}
        onInsertWorkflowSnippet={handleInsertWorkflowSnippet}
        insertingWorkflowSnippetId={insertingWorkflowSnippetId}
        workflowSnippetRequestScope={canvasRequestScope}
        isTeamFlow={isTeamFlow}
      />

      <FlowSideActionsWithAgentAccess
        isMiniMapOpen={controller.isMiniMapOpen}
        onToggleMiniMapOpen={controller.toggleMiniMap}
        isSnapToGrid={controller.isSnapToGrid}
        onToggleSnapToGrid={controller.toggleSnapToGrid}
        showEdges={controller.showEdges}
        onToggleShowEdges={controller.toggleShowEdges}
        onAutoLayout={handleAutoLayout}
        canEdit={canEditFlow}
        canUndo={canUndo}
        canRedo={canRedo}
        onAddNode={addNodeAtCenter}
      />

      <FlowCanvasShellViewportBlock
        canvasRect={canvasRect}
        reactFlowWrapperRect={reactFlowWrapperRect}
        nodes={nodes}
        handleMenuState={controller.handleMenuState}
        multiSelectPreviewPaths={
          multiSelectHandle.previewPaths.length > 0
            ? multiSelectHandle.previewPaths
            : null
        }
        onMultiSelectHandlePointerDown={multiSelectHandle.handlePointerDown}
        stageProps={{
          groupRunController,
          initialViewport: projectData?.project.viewport,
          reactFlowWrapperRef,
          nodes: stageNodes,
          edges,
          nodeTypes,
          edgeTypes,
          defaultEdgeOptions,
          onNodesChange,
          onEdgesChange,
          onConnect: controller.onConnect,
          onConnectStart: controller.handleConnectStart,
          onConnectEnd: controller.handleConnectEnd,
          onBeforeDelete,
          onReconnect: controller.onReconnect,
          onNodesDelete,
          onEdgesDelete,
          onNodeDragStart: handleNodeDragStart,
          onNodeDrag: handleNodeAlignmentDrag,
          onNodeDragStop: handleNodeDragStop,
          alignmentGuides,
          deleteKeyCode,
          onlyRenderVisibleElements,
          isMiniMapOpen: controller.isMiniMapOpen,
          isSnapToGrid: controller.isSnapToGrid,
          showEdges: controller.showEdges,
          projectId,
          canvasName: projectName,
          folderName: canvasFolderName,
          workflowSnippetScope: canvasRequestScope,
          updateNode,
          activeTitleTagId,
          showHandleMenu: controller.showHandleMenu,
          onAddNodeAfter: addNodeAfter,
          onAddNodeBefore: addNodeBefore,
          onAddMultipleNodesAdjacent: addMultipleNodesAdjacent,
          onUngroupNode: controller.handleUngroupById,
          onLayoutGroupNodes: handleLayoutGroupNodes,
          dispatchCommand,
          submitOperation,
          flushCommands,
          dropPendingForCreatedNodes,
          onAddNode: controller.openAddNodeMenu,
          onUploadNode: () => controller.handleAddNode("uploadNode"),
          onOpenPromptLibrary: () => setIsPromptLibraryOpen(true),
          onUndo: controller.onUndo,
          onRedo: controller.onRedo,
          canUndo: controller.canUndo,
          canRedo: controller.canRedo,
          onCopyNodes: handleCopyNodes,
          onDuplicateNodes: handleDuplicateNodes,
          onDeleteNodes: handleDeleteNodes,
          onSaveNodeToSubjects: handleSaveNodeToSubjects,
          handlePaneContextMenu: controller.handlePaneContextMenu,
          handlePaneDoubleClick: controller.handlePaneDoubleClick,
          onPaneClick: handleClipTimelinePaneClick,
          handlePaneDragOver,
          handlePaneDrop,
          onNodeClick: handleCanvasNodeClick,
          onSelectionStart: handleCanvasSelectionStart,
          clipTimelinePicking: pickingTimelineId != null,
          clipTimelinePickNodeId: pickingTimelineId,
          startClipTimelinePick,
          onClipTimelinePickExit: stopClipTimelinePicking,
          onSelectionChange: handleAgentCanvasSelectionChange,
          canEdit: canEditFlow,
        }}
        overlayProps={{
          isEmpty,
          isNodeMenuOpen: controller.isNodeMenuOpen,
          setIsNodeMenuOpen: controller.setIsNodeMenuOpen,
          doubleClickPosition: controller.doubleClickPosition,
          onAddNode: controller.handleAddNode,
          handleMenuState: controller.handleMenuState,
          onHandleMenuOpenChange: (open) => {
            if (!open) {
              // 若菜单是由多选拖拽触发的，关闭时同步清除冻结预览线
              if (controller.handleMenuState?.nodeId === "__multi__") {
                multiSelectHandle.clearFrozenPaths();
              }
              controller.setHandleMenuState(null);
            }
          },
          onHandleMenuSelect: (nodeType) => {
            // 多选批量连线场景：跳过 controller.handleMenuSelect（它会尝试连接不存在的 __multi__ 节点），
            // 直接创建新节点并批量连线
            if (controller.handleMenuState?.nodeId === "__multi__") {
              const sourceIds = nodes
                .filter((n) => n.selected)
                .map((n) => n.id);
              const flowPos = controller.handleMenuState.flowPosition;
              addNodeWithEdgesFromMultipleSources(sourceIds, nodeType, flowPos);
              multiSelectHandle.clearFrozenPaths();
              controller.setHandleMenuState(null);
            } else {
              controller.handleMenuSelect(nodeType);
            }
          },
          onGroupSelected: controller.handleGroupOrRegroupSelected,
          onLayoutSelection: handleLayoutSelection,
          onDownloadSelection: handleDownloadSelection,
          isDownloadSelectionLoading,
          canEdit: canEditFlow,
        }}
      />

      {canEditFlow ? (
        <PromptLibraryDialog
          open={isPromptLibraryOpen}
          onOpenChange={setIsPromptLibraryOpen}
          actionLabel={t("promptLibrary.insert")}
          onAction={handleInsertPrompt}
        />
      ) : null}

      <SubjectEditorDialog
        open={subjectDraft !== null}
        onOpenChange={(open) => {
          if (!open) setSubjectDraft(null);
        }}
        initialImages={subjectDraft?.images}
        initialVideo={subjectDraft?.video}
        initialAudio={subjectDraft?.audio}
        initialCategory={subjectDraft?.category}
        initialName={subjectDraft?.name}
      />

      <CanvasAgentPanel
        runner={groupRunController}
        getEdges={getEdges}
        canEdit={canEditFlow}
        dispatchCommands={dispatchCommandsStable}
        canvasId={projectId}
        getNodes={getNodes}
        getViewport={getViewport}
        fitView={fitView}
        dispatchCommand={dispatchCommandStable}
      />
    </div>
    </AgentPanelProvider>
  );
}

function FlowSideActionsWithAgentAccess(
  props: Omit<FlowSideActionsProps, "showAgent">,
) {
  const { showAgentEntry } = useAgentPanel();
  return <FlowSideActions {...props} showAgent={showAgentEntry} />;
}

const CanvasAgentPanel = dynamic(
  () =>
    import("@canvas/components/flow/agent/CanvasAgentPanel").then((m) => ({
      default: m.CanvasAgentPanel,
    })),
  { ssr: false },
);
