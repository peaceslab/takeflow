"use client";

import type { NodeType } from "@canvas/lib/flow/constants";

/**
 * 前置节点数据（canonical 类型源）
 *
 * 说明：该类型用于节点间“前置输入”聚合，保持与现网字段一致。
 */
export interface PredecessorNodeData {
  nodeId: string;
  nodeType: NodeType;
  nodeName: string;
  result: unknown;
  status: string;
}

