"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { Connection, Edge, Node } from "@xyflow/react";
import { useStoreApi } from "@xyflow/react";
import type { NodeType } from "@canvas/lib/flow/constants";
import type { CreateFlowNodeOverrides } from "@canvas/lib/flow/nodeFactory";
import {
  resolveHandleMenuCreatePlacement,
  shouldSuppressHandleMenuForNode,
} from "@canvas/lib/flow/handleMenuDrop";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";
import { calculateCanvasCenter } from "@canvas/lib/flow/utils";
import { generateNodeId } from "@canvas/lib/id";
import type { CanvasAction, PersistedCanvasCommand } from "@canvas/lib/flow/flowCanvasCommands";
import { toPatchNodeCommand } from "@canvas/lib/flow/toCanvasCommands";
import {
  buildGroupCommand,
  buildRegroupCommand,
  buildUngroupCommand,
  toReconnectEdgeFromConnection,
} from "@canvas/lib/flow/flowStructuralCommands";
import {
  buildSnapConnection,
  getFlowUserNodeAtPointerFromLookup,
} from "@canvas/lib/flow/nodeConnectionSnap";
import { clearNodesDragging } from "@canvas/lib/flow/node-drag-state";

export type HandleMenuState = {
  screenPosition: { x: number; y: number };
  flowPosition: { x: number; y: number };
  options: NodeType[];
  nodeId: string;
  handleType: "source" | "target";
  showPreviewLine?: boolean;
  onSelect: (nodeType: NodeType) => void;
};

type ControllerDeps = {
  projectId: string;

  // 来自 ReactFlow 的能力（保持 controller 不持有 reactflow 实例）
  getViewport: () => { x: number; y: number; zoom: number };
  screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number };
  zoomIn: () => void;
  zoomOut: () => void;
  getNodes: () => Node[];
  setNodes: (updater: Node[] | ((nodes: Node[]) => Node[])) => void;

  // 领域动作：添加节点/连线
  addNode: (nodeType: NodeType, position: { x: number; y: number }) => void;
  addNodeAtCenter: (nodeType: NodeType) => void;
  addNodePairWithEdge: (
    left: NodeType,
    right: NodeType,
    options?: { horizontalOffset?: number },
  ) => void;
  addNodeWithEdge: (
    nodeId: string,
    nodeType: NodeType,
    position: { x: number; y: number },
    handleType: "source" | "target",
    overrides?: CreateFlowNodeOverrides,
  ) => void;
  addConnection: (connection: Connection) => void;

  // 交互动作：undo/redo
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;

  // handle 菜单选项表
  handleMenuOptionsByNodeType: Record<NodeType, { source: NodeType[]; target: NodeType[] }>;

  /** 对齐磁吸后的 flow 绝对坐标（松手时供分组 attach/detach 使用） */
  getAlignmentSnapAbs?: () => Map<string, { x: number; y: number }> | null;

  dispatchCommand?: (
    action: CanvasAction,
    options?: { priorNodes?: Node[] },
  ) => void;
  submitOperation?: (command: PersistedCanvasCommand) => Promise<boolean>;
};

/**
 * Canvas Controller：收敛页面级 UI state/handler（Phase 2）
 * - 不做业务逻辑改变，只做编排迁移
 */
export function useFlowCanvasController(deps: ControllerDeps) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const {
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
    handleMenuOptionsByNodeType,
    getAlignmentSnapAbs,
    dispatchCommand,
    submitOperation,
  } = deps;

  const store = useStoreApi();

  /** 清除 React Flow 多选框（react-flow__nodesselection-rect）等内部选区 UI */
  const clearMultiSelectionUi = useCallback(() => {
    store.setState({
      nodesSelectionActive: false,
      userSelectionActive: false,
      userSelectionRect: null,
    });
  }, [store]);

  const handlePaneClick = useCallback(() => {
    setNodes((current) => clearNodesDragging(current));
  }, [setNodes]);

  const getNodeMeasuredOrDefaultSize = useCallback(
    (node: Node): { width: number; height: number } => {
      const measuredWidth = (node as Node & { measured?: { width?: number } }).measured
        ?.width;
      const measuredHeight = (node as Node & { measured?: { height?: number } }).measured
        ?.height;

      const width =
        typeof measuredWidth === "number"
          ? measuredWidth
          : typeof node.width === "number"
            ? node.width
            : NODE_DEFAULT_WIDTH;

      const height =
        typeof measuredHeight === "number"
          ? measuredHeight
          : typeof node.height === "number"
            ? node.height
            : NODE_DEFAULT_HEIGHT;

      return { width, height };
    },
    [],
  );

  /**
   * 获取节点在画布坐标系下的绝对坐标：
   * 1) 优先使用 internals.positionAbsolute / positionAbsolute
   * 2) 若存在 parentId，则 abs = parentAbs + node.position（node.position 为相对坐标）
   * 3) 否则 abs = node.position
   */
  const getAbsolutePositionById = useCallback(
    (nodeId: string, nodesMap: Map<string, Node>): { x: number; y: number } => {
      const visited = new Set<string>();

      const resolve = (id: string): { x: number; y: number } => {
        if (visited.has(id)) return { x: 0, y: 0 };
        visited.add(id);

        const node = nodesMap.get(id);
        if (!node) return { x: 0, y: 0 };

        const anyNode = node as Node & {
          internals?: { positionAbsolute?: { x: number; y: number } };
          positionAbsolute?: { x: number; y: number };
        };

        const abs =
          anyNode.internals?.positionAbsolute ?? anyNode.positionAbsolute;
        if (abs) return { x: abs.x, y: abs.y };

        if (node.parentId) {
          const parentAbs = resolve(node.parentId);
          return {
            x: parentAbs.x + node.position.x,
            y: parentAbs.y + node.position.y,
          };
        }

        return { x: node.position.x, y: node.position.y };
      };

      return resolve(nodeId);
    },
    [],
  );

  const reorderNodesWithGroupsFirst = useCallback((nodes: Node[]): Node[] => {
    const groups: Node[] = [];
    const rest: Node[] = [];
    for (const n of nodes) {
      if (n.type === "groupNode") groups.push(n);
      else rest.push(n);
    }
    return [...groups, ...rest];
  }, []);

  // 拖拽偏移缓存：用于根据“指针落点”推导最终 childAbsTopLeft
  const dragOffsetRef = useRef<{
    nodeId: string;
    dx: number;
    dy: number;
  } | null>(null);

  // ============ 拖拽开始记录偏移（dragOffset） ============
  const handleNodeDragStart = useCallback(
    (_event: ReactMouseEvent, draggedNode: Node) => {
      if (draggedNode.type === "groupNode") return;

      const allNodes = getNodes();
      const nodesMap = new Map(allNodes.map((n) => [n.id, n] as const));
      const nodeAbsTopLeft = getAbsolutePositionById(
        draggedNode.id,
        nodesMap,
      );

      const pointerFlowPos = screenToFlowPosition({
        x: _event.clientX,
        y: _event.clientY,
      });

      dragOffsetRef.current = {
        nodeId: draggedNode.id,
        dx: pointerFlowPos.x - nodeAbsTopLeft.x,
        dy: pointerFlowPos.y - nodeAbsTopLeft.y,
      };
    },
    [getNodes, getAbsolutePositionById, screenToFlowPosition],
  );

  // ============ 右键/双击菜单位置 ============
  const contextMenuPositionRef = useRef<{ x: number; y: number } | null>(null);
  const rightClickScreenPositionRef = useRef<{ x: number; y: number } | null>(null);

  const [doubleClickPosition, setDoubleClickPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const [isNodeMenuOpen, setIsNodeMenuOpen] = useState(false);

  const handlePaneContextMenu = useCallback(
    (event: React.MouseEvent) => {
      const flowPosition = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      contextMenuPositionRef.current = flowPosition;
      rightClickScreenPositionRef.current = {
        x: event.clientX,
        y: event.clientY,
      };
    },
    [screenToFlowPosition],
  );

  const openAddNodeMenu = useCallback(() => {
    if (!contextMenuPositionRef.current) {
      const viewport = getViewport();
      contextMenuPositionRef.current = calculateCanvasCenter(viewport);
    }

    if (rightClickScreenPositionRef.current) {
      setDoubleClickPosition(rightClickScreenPositionRef.current);
    } else {
      setDoubleClickPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
    }

    setIsNodeMenuOpen(true);
  }, [getViewport]);

  const handlePaneDoubleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      if (target.closest(".react-flow__node")) return;

      if (
        !target.closest(".react-flow__pane") &&
        !target.closest(".react-flow__viewport")
      ) {
        return;
      }

      const flowPosition = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      contextMenuPositionRef.current = flowPosition;
      setDoubleClickPosition({ x: event.clientX, y: event.clientY });
      setIsNodeMenuOpen(true);
    },
    [screenToFlowPosition],
  );

  const handleAddNode = useCallback(
    (nodeType: NodeType) => {
      const pendingPosition = contextMenuPositionRef.current;
      contextMenuPositionRef.current = null;

      if (pendingPosition) {
        addNode(nodeType, pendingPosition);
      } else {
        addNodeAtCenter(nodeType);
      }
      setIsNodeMenuOpen(false);
    },
    [addNode, addNodeAtCenter],
  );

  // ============ 弹窗状态 ============
  const [isHistoryPanelOpen, setIsHistoryPanelOpen] = useState(false);
  const [isMiniMapOpen, setIsMiniMapOpen] = useState(false);
  const [isSnapToGrid, setIsSnapToGrid] = useState(true);
  const [showEdges, setShowEdges] = useState(true);

  // ============ 快捷创建 ============
  const handleTextToImage = useCallback(() => {
    addNodePairWithEdge("textNode", "imageNode");
  }, [addNodePairWithEdge]);

  const handleTextToVideo = useCallback(() => {
    addNodePairWithEdge("textNode", "videoNode");
  }, [addNodePairWithEdge]);

  const handleImageToVideo = useCallback(() => {
    addNodePairWithEdge("imageNode", "videoNode", { horizontalOffset: 350 });
  }, [addNodePairWithEdge]);

  const handleImageToText = useCallback(() => {
    addNodePairWithEdge("uploadNode", "textNode", { horizontalOffset: 350 });
  }, [addNodePairWithEdge]);

  const handleRegroupSelected = useCallback(() => {
    const command = buildRegroupCommand(projectId, getNodes(), generateNodeId(), tTools("names.group"));
    if (!command || !submitOperation) return;
    void submitOperation(command).then((ok) => {
      if (ok) clearMultiSelectionUi();
    });
  }, [clearMultiSelectionUi, getNodes, projectId, submitOperation, tTools]);

  const handleGroupSelected = useCallback(() => {
    const command = buildGroupCommand(projectId, getNodes(), generateNodeId(), tTools("names.group"));
    if (!command || !submitOperation) return;
    void submitOperation(command).then((ok) => {
      if (ok) clearMultiSelectionUi();
    });
  }, [clearMultiSelectionUi, getNodes, projectId, submitOperation, tTools]);

  const handleGroupOrRegroupSelected = useCallback(() => {
    const selected = getNodes().filter((n) => n.selected);
    const hasSelectedGroup = selected.some((n) => n.type === "groupNode");
    const hasSelectedGroupedChild = selected.some(
      (n) => n.type !== "groupNode" && !!n.parentId,
    );
    const shouldRegroup = hasSelectedGroup || hasSelectedGroupedChild;
    if (shouldRegroup) {
      handleRegroupSelected();
    } else {
      handleGroupSelected();
    }
  }, [getNodes, handleRegroupSelected, handleGroupSelected]);

  const handleUngroupSelected = useCallback(() => {
    const selectedGroup = getNodes().find(
      (node) => node.selected && node.type === "groupNode",
    );
    if (!selectedGroup || !submitOperation) return;
    const command = buildUngroupCommand(projectId, getNodes(), selectedGroup.id);
    if (!command) return;
    void submitOperation(command);
  }, [getNodes, projectId, submitOperation]);

  const handleUngroupById = useCallback(
    (groupId: string) => {
      if (!submitOperation) return;
      const command = buildUngroupCommand(projectId, getNodes(), groupId);
      if (!command) return;
      void submitOperation(command);
    },
    [getNodes, projectId, submitOperation],
  );

  const onReconnect = useCallback(
    (oldEdge: Edge, newConnection: Connection) => {
      if (!submitOperation || !newConnection.source || !newConnection.target) return;
      void submitOperation(
        toReconnectEdgeFromConnection(projectId, oldEdge, newConnection),
      );
    },
    [projectId, submitOperation],
  );

  // ============ 分组拖拽重挂载（可移入/移出） ============
  /**
   * 返回本次拖拽会被重挂载的节点 id（没有重挂载则为 null）。
   * 重挂载发的 patch 自带 position，调用方必须据此跳过同一节点的位置 patch，
   * 否则一次跨组拖拽会留下两条历史，要按两次 Ctrl+Z。
   *
   * priorNodes 传拖拽开始前的快照，用于算逆命令（撤销要回到拖拽前的位置）。
   */
  const handleNodeDragStop = useCallback(
    (
      _event: ReactMouseEvent,
      draggedNode: Node,
      priorNodes?: Node[],
    ): string | null => {
      // groupNode 自己移动不做“移入/移出”判断
      if (draggedNode.type === "groupNode") return null;

      const draggedId = draggedNode.id;
      const allNodes = getNodes();
      const nodesMap = new Map(allNodes.map((n) => [n.id, n] as const));
      const latestDragged = nodesMap.get(draggedId);
      if (!latestDragged) return null;

      // pointerFlowPos：用“拖拽落点”事件坐标推导最终 childAbsTopLeft
      const pointerFlowPos = screenToFlowPosition({
        x: _event.clientX,
        y: _event.clientY,
      });

      // dragOffset 优先用缓存，否则fallback为“pointerFlowPos - 当前absTopLeft”
      const cached =
        dragOffsetRef.current?.nodeId === draggedId ? dragOffsetRef.current : null;
      const latestNodeAbsTopLeft = getAbsolutePositionById(
        draggedId,
        nodesMap,
      );
      const dragDx = cached ? cached.dx : pointerFlowPos.x - latestNodeAbsTopLeft.x;
      const dragDy = cached ? cached.dy : pointerFlowPos.y - latestNodeAbsTopLeft.y;

      const pointerChildAbsTopLeft = {
        x: pointerFlowPos.x - dragDx,
        y: pointerFlowPos.y - dragDy,
      };
      const snappedAbs = getAlignmentSnapAbs?.()?.get(draggedId);
      const childAbsTopLeft = snappedAbs ?? pointerChildAbsTopLeft;

      const { width: childWidth, height: childHeight } =
        getNodeMeasuredOrDefaultSize(latestDragged);

      const draggedBounds = {
        left: childAbsTopLeft.x,
        top: childAbsTopLeft.y,
        right: childAbsTopLeft.x + childWidth,
        bottom: childAbsTopLeft.y + childHeight,
      };

      // 注意：命中判断必须使用全量节点，避免 nodesInCb 非全量导致 groupNodes 为空
      const groupNodes = allNodes.filter((n) => n.type === "groupNode");

      const getRectIntersect = (
        a: { left: number; top: number; right: number; bottom: number },
        b: { left: number; top: number; right: number; bottom: number },
      ) => {
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return { overlapX, overlapY };
      };

      let hitGroup: Node | null = null;
      for (const groupNode of groupNodes) {
        const groupAbs = getAbsolutePositionById(groupNode.id, nodesMap);
        const { width: groupWidth, height: groupHeight } =
          getNodeMeasuredOrDefaultSize(groupNode);

        const groupBounds = {
          left: groupAbs.x,
          top: groupAbs.y,
          right: groupAbs.x + groupWidth,
          bottom: groupAbs.y + groupHeight,
        };

        const { overlapX, overlapY } = getRectIntersect(
          draggedBounds,
          groupBounds,
        );

      const minOverlap = 1;
      // 矩形相交命中：只要明显交叠就视为命中（避免擦边误判）
      const intersects = overlapX >= minOverlap && overlapY >= minOverlap;
        if (!intersects) continue;

        if (!hitGroup) {
          hitGroup = groupNode;
          continue;
        }

        // 多组重叠时，优先选 zIndex 更高的组
        const hitZ = typeof hitGroup.zIndex === "number" ? hitGroup.zIndex : 0;
        const curZ = typeof groupNode.zIndex === "number" ? groupNode.zIndex : 0;
        if (curZ > hitZ) hitGroup = groupNode;
      }

      const currentParentId = latestDragged.parentId;
      const targetGroupId = hitGroup?.id;

      // 清理缓存：一次拖拽只使用一次 offset
      dragOffsetRef.current = null;

      const doUpdate = () => {
        // attach：命中某个 group 且当前不在该组
        if (targetGroupId && currentParentId !== targetGroupId) {
          const groupAbs = getAbsolutePositionById(targetGroupId, nodesMap);
          const childRel = {
            x: childAbsTopLeft.x - groupAbs.x,
            y: childAbsTopLeft.y - groupAbs.y,
          };

          if (dispatchCommand) {
            dispatchCommand(
              toPatchNodeCommand(projectId, draggedId, {
                parentId: targetGroupId,
                position: childRel,
              }),
              priorNodes ? { priorNodes } : undefined,
            );
            return;
          }

          setNodes((prev) => {
            const updated = prev.map((n) => {
              if (n.id !== draggedId) return n;
              return {
                ...n,
                parentId: targetGroupId,
                extent: undefined,
                position: childRel,
              };
            });
            return reorderNodesWithGroupsFirst(clearNodesDragging(updated));
          });

          return;
        }

        // detach：未命中任何 group 且当前在某个组内
        if (!targetGroupId && currentParentId) {
          const detachedPos = { x: childAbsTopLeft.x, y: childAbsTopLeft.y };
          if (dispatchCommand) {
            dispatchCommand(
              toPatchNodeCommand(projectId, draggedId, {
                parentId: null,
                position: detachedPos,
              }),
              priorNodes ? { priorNodes } : undefined,
            );
            return;
          }

          setNodes((prev) => {
            const updated = prev.map((n) => {
              if (n.id !== draggedId) return n;
              return {
                ...n,
                parentId: undefined,
                extent: undefined,
                position: detachedPos,
              };
            });
            return reorderNodesWithGroupsFirst(clearNodesDragging(updated));
          });
        }
      };

      const willAttach = !!targetGroupId && currentParentId !== targetGroupId;
      const willDetach = !targetGroupId && !!currentParentId;

      // requestAnimationFrame：避免最后一帧 onNodesChange 覆盖我们写回的最终 position/parentId
      requestAnimationFrame(() => doUpdate());

      // 只有走命令通道时 patch 才带 position，fallback 的 setNodes 不影响调用方
      if (!dispatchCommand) return null;
      return willAttach || willDetach ? draggedId : null;
    },
    [
      getNodeMeasuredOrDefaultSize,
      getAbsolutePositionById,
      getNodes,
      getAlignmentSnapAbs,
      reorderNodesWithGroupsFirst,
      screenToFlowPosition,
      setNodes,
      dispatchCommand,
      projectId,
    ],
  );

  // ============ Handle 菜单（从节点 Handle 触发） ============
  const [handleMenuState, setHandleMenuState] = useState<HandleMenuState | null>(null);
  const pendingConnectRef = useRef<{
    nodeId: string;
    handleType: "source" | "target";
    options: NodeType[];
  } | null>(null);
  const didConnectRef = useRef(false);

  const showHandleMenu = useCallback(
    (
      flowPosition: { x: number; y: number },
      options: NodeType[],
      nodeId: string,
      handleType: "source" | "target",
      onSelect: (nodeType: NodeType) => void,
    ) => {
      const viewport = getViewport();
      const screenX = flowPosition.x * viewport.zoom + viewport.x;
      const screenY = flowPosition.y * viewport.zoom + viewport.y;

      setHandleMenuState({
        screenPosition: { x: screenX, y: screenY },
        flowPosition,
        options,
        nodeId,
        handleType,
        showPreviewLine: false,
        onSelect,
      });
    },
    [getViewport],
  );

  const handleMenuSelect = useCallback(
    (nodeType: NodeType) => {
      if (!handleMenuState) return;

      const latestFlowPosition = screenToFlowPosition(handleMenuState.screenPosition);
      const placement = resolveHandleMenuCreatePlacement(getNodes(), latestFlowPosition);
      addNodeWithEdge(
        handleMenuState.nodeId,
        nodeType,
        placement.position,
        handleMenuState.handleType,
        placement.parentId ? { parentId: placement.parentId } : undefined,
      );
      setHandleMenuState(null);
      handleMenuState.onSelect(nodeType);
    },
    [handleMenuState, addNodeWithEdge, getNodes, screenToFlowPosition],
  );

  const handleConnectStart = useCallback(
    (
      _event: MouseEvent | TouchEvent,
      params: { nodeId: string | null; handleType: "source" | "target" | null },
    ) => {
      didConnectRef.current = false;
      if (!params.nodeId || !params.handleType) {
        pendingConnectRef.current = null;
        return;
      }

      const currentNode = getNodes().find((node) => node.id === params.nodeId);
      const nodeType = (currentNode?.type ?? "textNode") as NodeType;
      const menuOptions = handleMenuOptionsByNodeType[nodeType]?.[params.handleType] ?? [];

      pendingConnectRef.current = {
        nodeId: params.nodeId,
        handleType: params.handleType,
        options: menuOptions,
      };
    },
    [getNodes, handleMenuOptionsByNodeType],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      didConnectRef.current = true;
      addConnection(connection);
    },
    [addConnection],
  );

  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      const pendingConnect = pendingConnectRef.current;
      pendingConnectRef.current = null;

      if (!pendingConnect || didConnectRef.current) return;

      const isTouchEvent =
        "changedTouches" in event && event.changedTouches.length > 0;
      const clientX = isTouchEvent
        ? event.changedTouches[0].clientX
        : (event as MouseEvent).clientX;
      const clientY = isTouchEvent
        ? event.changedTouches[0].clientY
        : (event as MouseEvent).clientY;

      const flowPosition = screenToFlowPosition({ x: clientX, y: clientY });
      const { nodeLookup } = store.getState();
      const hitNode = getFlowUserNodeAtPointerFromLookup(
        getNodes(),
        nodeLookup,
        flowPosition,
        pendingConnect.nodeId,
      );

      if (hitNode) {
        const connection = buildSnapConnection(pendingConnect, hitNode);
        if (connection) {
          didConnectRef.current = true;
          addConnection(connection);
          return;
        }
      }

      if (pendingConnect.options.length === 0) return;

      const target =
        event.target instanceof Element ? (event.target as HTMLElement) : null;
      if (!target) return;

      if (target.closest(".react-flow__edge") || target.closest(".react-flow__handle")) {
        return;
      }
      const droppedNodeEl = target.closest(".react-flow__node");
      if (droppedNodeEl) {
        const droppedNodeId = droppedNodeEl.getAttribute("data-id");
        const droppedNode = droppedNodeId
          ? getNodes().find((node) => node.id === droppedNodeId)
          : undefined;
        if (shouldSuppressHandleMenuForNode(droppedNode?.type)) return;
      }
      if (
        !target.closest(".react-flow__pane") &&
        !target.closest(".react-flow__viewport")
      ) {
        return;
      }

      setHandleMenuState({
        screenPosition: { x: clientX, y: clientY },
        flowPosition,
        options: pendingConnect.options,
        nodeId: pendingConnect.nodeId,
        handleType: pendingConnect.handleType,
        showPreviewLine: true,
        onSelect: () => {},
      });
    },
    [addConnection, getNodes, screenToFlowPosition, store],
  );

  // ============ 缩放快捷键 ============
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        (event.key === "+" || event.key === "=")
      ) {
        event.preventDefault();
        zoomIn();
      } else if ((event.ctrlKey || event.metaKey) && event.key === "-") {
        event.preventDefault();
        zoomOut();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") {
        event.preventDefault();
        if (event.shiftKey) {
          handleUngroupSelected();
        } else {
          handleGroupOrRegroupSelected();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [zoomIn, zoomOut, handleGroupOrRegroupSelected, handleUngroupSelected]);

  // ============ 空画布判定（controller 只做组合，不读数据源细节） ============
  const onUndo = useCallback(() => undo(), [undo]);
  const onRedo = useCallback(() => redo(), [redo]);

  const toggleMiniMap = useCallback(
    () => setIsMiniMapOpen((prev) => !prev),
    [],
  );

  const toggleSnapToGrid = useCallback(
    () => setIsSnapToGrid((prev) => !prev),
    [],
  );

  const toggleShowEdges = useCallback(
    () => setShowEdges((prev) => !prev),
    [],
  );

  const controller = useMemo(() => {
    return {
      // UI state
      isHistoryPanelOpen,
      isMiniMapOpen,
      isSnapToGrid,
      showEdges,
      isNodeMenuOpen,
      doubleClickPosition,
      handleMenuState,

      // setters
      setIsHistoryPanelOpen,
      setIsNodeMenuOpen,
      setHandleMenuState,

      // handlers
      handlePaneContextMenu,
      handlePaneDoubleClick,
      handlePaneClick,
      handleAddNode,
      openAddNodeMenu,

      showHandleMenu,
      handleMenuSelect,
      handleConnectStart,
      handleConnectEnd,
      onConnect,
      onReconnect,

      onUndo,
      onRedo,
      canUndo,
      canRedo,

      toggleMiniMap,
      toggleSnapToGrid,
      toggleShowEdges,

      // quick create
      handleTextToImage,
      handleTextToVideo,
      handleImageToVideo,
      handleImageToText,
      handleGroupOrRegroupSelected,
      handleUngroupSelected,
      handleUngroupById,
      handleNodeDragStart,
      handleNodeDragStop,
    };
  }, [
    isHistoryPanelOpen,
    isMiniMapOpen,
    isSnapToGrid,
    showEdges,
    isNodeMenuOpen,
    doubleClickPosition,
    handleMenuState,
    handlePaneContextMenu,
    handlePaneDoubleClick,
    handlePaneClick,
    handleAddNode,
    openAddNodeMenu,
    showHandleMenu,
    handleMenuSelect,
    handleConnectStart,
    handleConnectEnd,
    onConnect,
    onReconnect,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    toggleMiniMap,
    toggleSnapToGrid,
    toggleShowEdges,
    handleTextToImage,
    handleTextToVideo,
    handleImageToVideo,
    handleImageToText,
    handleGroupOrRegroupSelected,
    handleUngroupSelected,
    handleUngroupById,
    handleNodeDragStart,
    handleNodeDragStop,
  ]);

  return controller;
}

