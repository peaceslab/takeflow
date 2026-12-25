/**
 * Flow 节点工厂
 *
 * 统一创建画布节点，保证 id、默认 data（name / prompt / status）结构一致，
 * 供画布页、拖入上传、Handle 菜单、快速组合等场景复用，避免重复手写节点结构。
 */
import type { Node } from "@xyflow/react";
import { withConnectionHandles } from "@canvas/lib/flow/nodeHandles";
import { generateNodeId } from "@canvas/lib/id";
import { getNodeTypeDefaultName, type NodeType } from "@canvas/lib/flow/constants";
import {
  CLIP_TIMELINE_NODE_TYPE,
  type ClipTimelineSegment,
} from "@canvas/lib/flow/clipTimeline";
import type { TextNodeRichTextDoc } from "@canvas/lib/flow/textNodeRichText";

/**
 * 节点 data 的默认形状，与各节点组件（TextNode、ImageNode 等）使用一致
 */
export interface FlowNodeData {
  name?: string;
  /** 标题页签颜色 token；空表示未设置，只在移入或选中时显示页签图标 */
  titleTagColor?: string | null;
  /** 该节点写上当前颜色的时间。同色取最早的一次，用来记住圆点叠放顺序 */
  titleTagColorAt?: number | null;
  prompt?: string;
  status?: string;
  result?: string;
  /** Tiptap JSON document for text node rich display; generation still uses `result`. */
  richText?: TextNodeRichTextDoc;
  error?: string;
  slashTagLabel?: string;
  /** 画布「/」指令的稳定 id；模板正文不进节点 data */
  slashPresetId?: string;
  uploadedFileType?: "image" | "video" | "audio";
  inheritLastNodeConfig?: boolean;
  /** 生成类节点使用的 provider id */
  provider?: string;
  /** 剪辑时间线片段；缺省按空列表处理 */
  segments?: ClipTimelineSegment[];
  /** 剪辑时间线播放头（秒） */
  playhead?: number;
}

/**
 * 创建节点时的可选覆盖项
 * - id：不传则自动生成（如拖入上传需固定 id 以便上传完成后更新该节点）
 * - data：覆盖默认 data，如 status: "pending"、result、status: "completed" 等
 */
export interface CreateFlowNodeOverrides {
  id?: string;
  data?: Partial<FlowNodeData>;
  width?: number;
  height?: number;
  parentId?: string;
  extent?: Node["extent"];
}

/** 组内相邻节点需要继承 parentId / extent，否则会落到画布根坐标 */
export function copyFlowNodeGrouping(
  source: Pick<Node, "parentId" | "extent">,
): {
  parentId?: string;
  /** React Flow 节点上的 extent 可为 null；继承时省略，避免传给不允许 null 的创建参数 */
  extent?: NonNullable<Node["extent"]>;
} {
  return {
    ...(source.parentId ? { parentId: source.parentId } : {}),
    ...(source.extent ? { extent: source.extent } : {}),
  };
}

/**
 * 创建标准 Flow 节点
 *
 * @param nodeType 节点类型（textNode / imageNode / videoNode / uploadNode / processedImageNode / processedVideoNode）
 * @param position 画布坐标 { x, y }
 * @param overrides 可选：自定义 id、data 覆盖（如 status: "pending"、result 等）
 * @returns 符合 React Flow 的 Node 对象，可直接加入 setNodes
 */
export function createFlowNode(
  nodeType: NodeType,
  position: { x: number; y: number },
  overrides?: CreateFlowNodeOverrides,
): Node {
  const id = overrides?.id ?? generateNodeId();
  const defaultName = getNodeTypeDefaultName(nodeType);
  const defaultData: FlowNodeData = {
    name: defaultName,
    prompt: "",
    status: "idle",
    inheritLastNodeConfig: true,
    ...(nodeType === CLIP_TIMELINE_NODE_TYPE
      ? {
          segments: [] as ClipTimelineSegment[],
          playhead: 0,
        }
      : {}),
  };
  const data = { ...defaultData, ...overrides?.data };

  return withConnectionHandles({
    id,
    type: nodeType,
    position,
    width:
      overrides?.width ??
      (nodeType === "reversePromptNode"
        ? 1100
        : nodeType === CLIP_TIMELINE_NODE_TYPE
          ? 640
          : undefined),
    height:
      overrides?.height ??
      (nodeType === "reversePromptNode"
        ? 720
        : nodeType === CLIP_TIMELINE_NODE_TYPE
          ? 88
          : undefined),
    data,
    ...copyFlowNodeGrouping({
      parentId: overrides?.parentId,
      extent: overrides?.extent,
    }),
  });
}
