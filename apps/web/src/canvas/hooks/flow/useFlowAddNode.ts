/**
 * 画布添加节点/连线 Hook
 *
 * 统一封装「单节点」「画布中心加节点」「两节点+一边」「从 Handle 加节点并连线」「拖拽连线」等逻辑。
 * 添加节点/边必须 dispatch create 命令；dispatch 已本地 apply，不得再 setNodes/setEdges。
 */
import { useMemo } from "react";
import { useReactFlow, type Node, type Edge, type Connection } from "@xyflow/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useFlowContext } from "@canvas/contexts/FlowContext";
import { readSeedanceDraftFinalData } from "@canvas/lib/flow/seedanceDraft";
import {
  copyFlowNodeGrouping,
  createFlowNode,
  type CreateFlowNodeOverrides,
} from "@canvas/lib/flow/nodeFactory";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { calculateCanvasCenter } from "@canvas/lib/flow/utils";
import type { NodeType } from "@canvas/lib/flow/constants";
import { NODE_DEFAULT_WIDTH, NODE_DEFAULT_HEIGHT } from "@canvas/lib/flow/constants";
import { nodeNamesOfType, resolveSequentialNodeName } from "@canvas/lib/flow/defaultNodeName";
import type { CanvasAction, CanvasCommandCause } from "@canvas/lib/flow/flowCanvasCommands";
import {
  toCreateEdgeCommand,
  toCreateNodeCommand,
} from "@canvas/lib/flow/toCanvasCommands";

/** 两节点+一边时的可选配置 */
export interface AddNodePairWithEdgeOptions {
  /** 水平偏移（中心左右各一份），默认 250，图生视频/图生文等可用 350 */
  horizontalOffset?: number;
  /**
   * 垂直偏移（在视口 y 中心基础上叠加），默认 0
   *
   * 主要用于批量添加场景（如导演模式多相机截图），让多次调用的节点
   * 沿垂直方向均匀错开，避免堆叠在同一坐标。
   */
  verticalOffset?: number;
  /** 源节点覆盖项（可传 data/status/result 等） */
  sourceOverrides?: CreateFlowNodeOverrides;
  /** 目标节点覆盖项（可传 data/status/result 等） */
  targetOverrides?: CreateFlowNodeOverrides;
}

/** 添加多个相邻节点的配置 */
export interface AddMultipleNodesOptions {
  /** 节点数量，默认 2 */
  count?: number;
  /** 排列方向：vertical（上下）或 horizontal（左右），默认 vertical */
  direction?: "vertical" | "horizontal";
  /** 相对于现有节点的位置：before（左侧/上方）或 after（右侧/下方），默认 before */
  position?: "before" | "after";
  /** 连线方向：source（新节点 → 现有节点）或 target（现有节点 → 新节点），默认 source */
  edgeDirection?: "source" | "target";
  /** 节点间距（垂直或水平），默认 300 */
  spacing?: number;
}

/** 批量添加节点时的单项配置 */
export interface AddNodeItem {
  nodeType: NodeType;
  position: { x: number; y: number };
  overrides?: CreateFlowNodeOverrides;
  selected?: boolean;
}

/** addNodeAfter / addNodeWithEdge 返回值：仅新节点 id */
export interface AddNodeAdjacentResult {
  nodeId: string;
}

export interface CreateFlowAddNodeHandlersDeps {
  projectId: string;
  getViewport: () => { x: number; y: number; zoom: number };
  getNodes: () => Node[];
  getEdges: () => Edge[];
  dispatchCommand: (action: CanvasAction) => void;
  /** 目标节点不接受新的输入连线（Seedance 正片节点）时回调，用于提示用户 */
  onRejectIncomingEdge?: () => void;
}

/** Hook 入参：命令入口；dispatch 已本地 apply */
export interface UseFlowAddNodeOptions {
  projectId: string;
  dispatchCommand: (action: CanvasAction) => void;
}

/** 相邻节点水平间距（用于 addNodeAfter / addNodeBefore），增大以避免图片节点等宽节点重叠 */
const NODE_GAP = 120;
/** 左侧新节点预估宽度（用于 addNodeBefore 计算位置，需大于等于常见节点宽度如 480 避免重叠） */
const NODE_WIDTH_ESTIMATE = 480;

function dispatchCreate(
  dispatchCommand: (action: CanvasAction) => void,
  projectId: string,
  node: Node | null,
  edge: Edge | null,
  cause: CanvasCommandCause,
): void {
  if (node) {
    dispatchCommand(toCreateNodeCommand(projectId, node, cause));
  }
  if (edge) {
    dispatchCommand(toCreateEdgeCommand(projectId, edge, cause));
  }
}

/** Hook 返回值：各类添加节点/连线方法 */
export interface UseFlowAddNodeReturn {
  /** 在指定位置添加一个节点（如右键菜单位置、拖入图片）；overrides 可传 id（如拖入上传需固定 id 以便后续更新）、data */
  addNode: (
    nodeType: NodeType,
    position: { x: number; y: number },
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => void;
  /** 批量在指定位置添加节点，返回创建后的节点 id 列表 */
  addNodes: (items: AddNodeItem[], cause?: CanvasCommandCause) => string[];
  /** 在画布中心添加一个节点（如侧边栏按钮、截图节点）；overrides 可传 data 等 */
  addNodeAtCenter: (
    nodeType: NodeType,
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => void;
  /** 在画布中心添加两个节点并连一条边（如文生图、文生视频、图生视频、图生文） */
  addNodePairWithEdge: (
    sourceType: NodeType,
    targetType: NodeType,
    options?: AddNodePairWithEdgeOptions,
    cause?: CanvasCommandCause,
  ) => void;
  /** 在指定位置添加新节点并与已有节点连一条边（Handle 菜单选择节点类型后调用）；可选 overrides，返回新节点 id */
  addNodeWithEdge: (
    existingNodeId: string,
    newNodeType: NodeType,
    newPosition: { x: number; y: number },
    handleType: "source" | "target",
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => AddNodeAdjacentResult | undefined;
  /** 拖拽连接两个节点时的回调，可直接作为 ReactFlow 的 onConnect */
  addConnection: (connection: Connection, cause?: CanvasCommandCause) => void;
  /** 在指定节点右侧添加新节点并连线（当前节点 → 新节点）；可选 overrides，返回新节点 id */
  addNodeAfter: (
    existingNodeId: string,
    newNodeType: NodeType,
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => AddNodeAdjacentResult | undefined;
  /** 在指定节点左侧添加新节点并连线（新节点 → 当前节点）；可选 overrides，返回新节点 id */
  addNodeBefore: (
    existingNodeId: string,
    newNodeType: NodeType,
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => AddNodeAdjacentResult | undefined;
  /** 添加多个相邻节点并连线（通用方法，支持自定义数量、方向、位置、连线方向） */
  addMultipleNodesAdjacent: (
    existingNodeId: string,
    newNodeType: NodeType,
    options?: AddMultipleNodesOptions,
    cause?: CanvasCommandCause,
  ) => void;
  /** 从多个源节点批量连线到同一目标节点（多选框选后批量连接） */
  addEdgesFromMultipleSources: (
    sourceNodeIds: string[],
    targetNodeId: string,
    cause?: CanvasCommandCause,
  ) => void;
  /** 在指定位置创建新节点，并从多个源节点批量连线到该新节点 */
  addNodeWithEdgesFromMultipleSources: (
    sourceNodeIds: string[],
    newNodeType: NodeType,
    newPosition: { x: number; y: number },
    overrides?: CreateFlowNodeOverrides,
    cause?: CanvasCommandCause,
  ) => string | undefined;
}

export function createFlowAddNodeHandlers({
  projectId,
  getViewport,
  getNodes,
  dispatchCommand,
  onRejectIncomingEdge,
}: CreateFlowAddNodeHandlersDeps): UseFlowAddNodeReturn {
  /** 正片沿用样片素材：拒绝连到正片节点的新输入边 */
  const rejectsIncomingEdge = (targetNodeId: string): boolean => {
    const target = getNodes().find((n) => n.id === targetNodeId);
    if (!target || !readSeedanceDraftFinalData(target.data)) return false;
    onRejectIncomingEdge?.();
    return true;
  };

  const createNameAssigner = () => {
    const pending = new Map<string, string[]>();
    return (nodeType: NodeType, overrides?: CreateFlowNodeOverrides) => {
      const queued = pending.get(nodeType) ?? [];
      const explicit =
        typeof overrides?.data?.name === "string" ? overrides.data.name.trim() : "";
      const nextName = resolveSequentialNodeName(nodeType, overrides?.data?.name, [
        ...nodeNamesOfType(getNodes(), nodeType),
        ...queued,
      ]);
      // 同一批里已经指定的名称也要占号，避免后面的默认名又生成一个相同序号。
      const reserved = nextName ?? (explicit || null);
      if (reserved) pending.set(nodeType, [...queued, reserved]);
      if (!nextName) return overrides;
      return {
        ...overrides,
        data: { ...overrides?.data, name: nextName },
      };
    };
  };

  const addNode: UseFlowAddNodeReturn["addNode"] = (
    nodeType,
    position,
    overrides,
    cause = "user",
  ) => {
    const assignName = createNameAssigner();
    const newNode = createFlowNode(nodeType, position, assignName(nodeType, overrides));
    dispatchCreate(dispatchCommand, projectId, newNode, null, cause);
  };

  const addNodes: UseFlowAddNodeReturn["addNodes"] = (items, cause = "user") => {
    if (items.length === 0) return [];
    const assignName = createNameAssigner();
    const createdNodes = items.map((item) => {
      const node = createFlowNode(
        item.nodeType,
        item.position,
        assignName(item.nodeType, item.overrides),
      );
      return item.selected ? { ...node, selected: true } : node;
    });
    for (const node of createdNodes) {
      dispatchCreate(dispatchCommand, projectId, node, null, cause);
    }
    return createdNodes.map((node) => node.id);
  };

  const addNodeAtCenter: UseFlowAddNodeReturn["addNodeAtCenter"] = (
    nodeType,
    overrides,
    cause = "user",
  ) => {
    const position = calculateCanvasCenter(getViewport());
    addNode(nodeType, position, overrides, cause);
  };

  const addNodePairWithEdge: UseFlowAddNodeReturn["addNodePairWithEdge"] = (
    sourceType,
    targetType,
    options,
    cause = "user",
  ) => {
    const center = calculateCanvasCenter(getViewport());
    const offset = options?.horizontalOffset ?? 250;
    const yOffset = options?.verticalOffset ?? 0;

    const assignName = createNameAssigner();
    const sourceNode = createFlowNode(
      sourceType,
      { x: center.x - offset, y: center.y + yOffset },
      assignName(sourceType, options?.sourceOverrides),
    );
    const targetNode = createFlowNode(
      targetType,
      { x: center.x + offset, y: center.y + yOffset },
      assignName(targetType, options?.targetOverrides),
    );
    const edge = createFlowEdge(sourceNode.id, targetNode.id);
    dispatchCreate(dispatchCommand, projectId, sourceNode, null, cause);
    dispatchCreate(dispatchCommand, projectId, targetNode, edge, cause);
  };

  const addNodeWithEdge: UseFlowAddNodeReturn["addNodeWithEdge"] = (
    existingNodeId,
    newNodeType,
    newPosition,
    handleType,
    overrides,
    cause = "user",
  ) => {
    if (handleType === "target" && rejectsIncomingEdge(existingNodeId)) return undefined;
    const assignName = createNameAssigner();
    const newNode = createFlowNode(newNodeType, newPosition, assignName(newNodeType, overrides));
    const newEdge = createFlowEdge(
      handleType === "source" ? existingNodeId : newNode.id,
      handleType === "source" ? newNode.id : existingNodeId,
    );
    dispatchCreate(dispatchCommand, projectId, newNode, newEdge, cause);
    return { nodeId: newNode.id };
  };

  const addConnection: UseFlowAddNodeReturn["addConnection"] = (
    connection,
    cause = "user",
  ) => {
    if (!connection.source || !connection.target) return;
    if (rejectsIncomingEdge(connection.target)) return;
    const currentNodes = getNodes();
    const sourceNode = currentNodes.find((n) => n.id === connection.source);
    const targetNode = currentNodes.find((n) => n.id === connection.target);
    const shouldSelect = Boolean(sourceNode?.selected || targetNode?.selected);
    const edge = createFlowEdge(connection.source, connection.target, {
      sourceHandle: connection.sourceHandle ?? "out",
      targetHandle: connection.targetHandle ?? "in",
      selected: shouldSelect,
    });
    dispatchCreate(dispatchCommand, projectId, null, edge, cause);
  };

  const addNodeAfter: UseFlowAddNodeReturn["addNodeAfter"] = (
    existingNodeId,
    newNodeType,
    overrides,
    cause = "user",
  ) => {
    const node = getNodes().find((n) => n.id === existingNodeId);
    if (!node) return undefined;
    const existingWidth =
      typeof node.width === "number"
        ? node.width
        : node.type === "textNode"
          ? NODE_DEFAULT_HEIGHT
          : NODE_DEFAULT_WIDTH;
    const newPosition = {
      x: node.position.x + existingWidth + NODE_GAP,
      y: node.position.y,
    };
    return addNodeWithEdge(existingNodeId, newNodeType, newPosition, "source", {
      ...copyFlowNodeGrouping(node),
      ...overrides,
    }, cause);
  };

  const addNodeBefore: UseFlowAddNodeReturn["addNodeBefore"] = (
    existingNodeId,
    newNodeType,
    overrides,
    cause = "user",
  ) => {
    const node = getNodes().find((n) => n.id === existingNodeId);
    if (!node) return undefined;
    const newPosition = {
      x: node.position.x - NODE_WIDTH_ESTIMATE - NODE_GAP,
      y: node.position.y,
    };
    return addNodeWithEdge(existingNodeId, newNodeType, newPosition, "target", {
      ...copyFlowNodeGrouping(node),
      ...overrides,
    }, cause);
  };

  const addMultipleNodesAdjacent: UseFlowAddNodeReturn["addMultipleNodesAdjacent"] = (
    existingNodeId,
    newNodeType,
    options,
    cause = "user",
  ) => {
    const {
      count = 2,
      direction = "vertical",
      position = "before",
      edgeDirection = "source",
      spacing = 300,
    } = options || {};

    const node = getNodes().find((n) => n.id === existingNodeId);
    if (!node) return;
    if (edgeDirection === "source" && rejectsIncomingEdge(existingNodeId)) return;

    const nodeWidth =
      typeof node.width === "number"
        ? node.width
        : node.type === "textNode"
          ? NODE_DEFAULT_HEIGHT
          : NODE_DEFAULT_WIDTH;
    const nodeHeight =
      typeof node.height === "number" ? node.height : NODE_DEFAULT_HEIGHT;
    const centerX = node.position.x + nodeWidth / 2;
    const centerY = node.position.y + nodeHeight / 2;

    let baseX: number;
    let baseY: number;
    let offsetX: number;
    let offsetY: number;

    if (position === "before") {
      if (direction === "vertical") {
        baseX = node.position.x - NODE_WIDTH_ESTIMATE - NODE_GAP;
        baseY = centerY;
        offsetX = 0;
        offsetY = spacing;
      } else {
        baseX = centerX;
        baseY = node.position.y - NODE_DEFAULT_HEIGHT - NODE_GAP;
        offsetX = spacing;
        offsetY = 0;
      }
    } else if (direction === "vertical") {
      baseX = node.position.x + nodeWidth + NODE_GAP;
      baseY = centerY;
      offsetX = 0;
      offsetY = spacing;
    } else {
      baseX = centerX;
      baseY = node.position.y + nodeHeight + NODE_GAP;
      offsetX = spacing;
      offsetY = 0;
    }

    const totalSpan = (count - 1) * (direction === "vertical" ? offsetY : offsetX);
    const startX = baseX - (direction === "horizontal" ? totalSpan / 2 : 0);
    const startY = baseY - (direction === "vertical" ? totalSpan / 2 : 0);
    const assignName = createNameAssigner();

    for (let i = 0; i < count; i++) {
      const newNode = createFlowNode(
        newNodeType,
        {
          x: startX + offsetX * i,
          y: startY + offsetY * i,
        },
        assignName(newNodeType),
      );
      const edge =
        edgeDirection === "source"
          ? createFlowEdge(newNode.id, existingNodeId)
          : createFlowEdge(existingNodeId, newNode.id);
      dispatchCreate(dispatchCommand, projectId, newNode, edge, cause);
    }
  };

  const addEdgesFromMultipleSources: UseFlowAddNodeReturn["addEdgesFromMultipleSources"] = (
    sourceNodeIds,
    targetNodeId,
    cause = "user",
  ) => {
    if (sourceNodeIds.length === 0) return;
    if (rejectsIncomingEdge(targetNodeId)) return;
    for (const sourceId of sourceNodeIds) {
      dispatchCreate(
        dispatchCommand,
        projectId,
        null,
        createFlowEdge(sourceId, targetNodeId),
        cause,
      );
    }
  };

  const addNodeWithEdgesFromMultipleSources: UseFlowAddNodeReturn["addNodeWithEdgesFromMultipleSources"] = (
    sourceNodeIds,
    newNodeType,
    newPosition,
    overrides,
    cause = "user",
  ) => {
    if (sourceNodeIds.length === 0) return undefined;
    const assignName = createNameAssigner();
    const newNode = createFlowNode(newNodeType, newPosition, assignName(newNodeType, overrides));
    dispatchCreate(dispatchCommand, projectId, newNode, null, cause);
    for (const sourceId of sourceNodeIds) {
      dispatchCreate(
        dispatchCommand,
        projectId,
        null,
        createFlowEdge(sourceId, newNode.id),
        cause,
      );
    }
    return newNode.id;
  };

  return {
    addNode,
    addNodes,
    addNodeAtCenter,
    addNodePairWithEdge,
    addNodeWithEdge,
    addConnection,
    addNodeAfter,
    addNodeBefore,
    addMultipleNodesAdjacent,
    addEdgesFromMultipleSources,
    addNodeWithEdgesFromMultipleSources,
  };
}

/**
 * 画布添加节点/连线
 *
 * 必须在 ReactFlowProvider 内使用。dispatchCommand 已本地 apply，不要再 setNodes。
 */
export function useFlowAddNode({
  projectId,
  dispatchCommand,
}: UseFlowAddNodeOptions): UseFlowAddNodeReturn {
  const { getViewport, getNodes, getEdges } = useReactFlow();
  const t = useTranslations("flow");

  return useMemo(
    () =>
      createFlowAddNodeHandlers({
        projectId,
        getViewport,
        getNodes,
        getEdges,
        dispatchCommand,
        onRejectIncomingEdge: () => toast.error(t("seedanceDraft.final.noInput")),
      }),
    [projectId, getViewport, getNodes, getEdges, dispatchCommand, t],
  );
}

const noopDispatch = () => {};

/** 从 FlowContext 取 projectId / dispatchCommand，供节点组件使用 */
export function useFlowAddNodeFromContext(): UseFlowAddNodeReturn {
  const { projectId, dispatchCommand } = useFlowContext();
  return useFlowAddNode({
    projectId,
    dispatchCommand: dispatchCommand ?? noopDispatch,
  });
}

/** 工具创建下游节点时固定 cause=tool */
export function withToolCause(
  addNodeAfter: UseFlowAddNodeReturn["addNodeAfter"],
): UseFlowAddNodeReturn["addNodeAfter"] {
  return (existingNodeId, newNodeType, overrides) =>
    addNodeAfter(existingNodeId, newNodeType, overrides, "tool");
}

export function withToolCauseEdge(
  addNodeWithEdge: UseFlowAddNodeReturn["addNodeWithEdge"],
): UseFlowAddNodeReturn["addNodeWithEdge"] {
  return (existingNodeId, newNodeType, newPosition, handleType, overrides) =>
    addNodeWithEdge(
      existingNodeId,
      newNodeType,
      newPosition,
      handleType,
      overrides,
      "tool",
    );
}
