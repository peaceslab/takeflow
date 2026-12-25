import type { NodeType } from '@canvas/lib/flow/constants';

export const HANDLE_MENU_OPTIONS_BY_NODE_TYPE: Record<
  NodeType,
  { source: NodeType[]; target: NodeType[] }
> = {
  textNode: {
    source: ['textNode', 'imageNode', 'videoNode'],
    target: ['textNode', 'imageNode', 'uploadNode'],
  },
  imageNode: {
    source: ['textNode', 'imageNode', 'videoNode', 'panoramaNode'],
    target: ['textNode', 'imageNode', 'uploadNode'],
  },
  videoNode: {
    source: ['videoNode'],
    target: ['textNode', 'imageNode', 'videoNode', 'uploadNode'],
  },
  audioNode: {
    source: ['audioNode'],
    target: ['textNode', 'uploadNode', 'audioNode'],
  },
  uploadNode: {
    source: ['textNode', 'imageNode', 'videoNode', 'audioNode', 'panoramaNode'],
    target: [],
  },
  processedImageNode: {
    source: ['textNode', 'imageNode', 'videoNode', 'panoramaNode'],
    target: [],
  },
  processedVideoNode: {
    source: ['videoNode'],
    target: [],
  },
  processedAudioNode: {
    source: ['audioNode', 'videoNode'],
    target: [],
  },
  panoramaNode: {
    // 右侧输出：不展示「从 Handle 快捷添加节点」菜单，仅保留连线能力
    source: [],
    target: ['uploadNode', 'textNode', 'imageNode'],
  },
  reversePromptNode: {
    source: [],
    target: [],
  },
  clipTimelineNode: {
    source: [],
    target: [],
  },
};

export function getHandleMenuOptions(
  nodeType: NodeType,
  handleType: 'source' | 'target',
): NodeType[] {
  return HANDLE_MENU_OPTIONS_BY_NODE_TYPE[nodeType][handleType];
}

