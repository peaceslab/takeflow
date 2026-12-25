/**
 * Flow 数据恢复 Hook
 * 专门处理数据加载和恢复逻辑，避免与命令队列冲突
 */
import { useEffect, useRef, useState } from "react";
import type { Node, Edge, Viewport } from "@xyflow/react";
import type { FlowNodeDb, FlowEdgeDb, FlowProject } from "@canvas/lib/api/flow";

interface UseFlowDataRestoreOptions {
  projectId: string;
  projectData:
    | {
        project: FlowProject & { viewport?: Viewport };
        nodes: FlowNodeDb[];
        edges: FlowEdgeDb[];
      }
    | undefined;
  isLoading: boolean;
  hydrateProject: (
    projectId: string,
    nodes: Node[],
    edges: Edge[],
  ) => Promise<boolean>;
  setViewport: (viewport: Viewport) => void;
  convertDbNodesToFlowNodes: (nodes: FlowNodeDb[]) => Node[];
  convertDbEdgesToFlowEdges: (edges: FlowEdgeDb[]) => Edge[];
  /** 队列空闲（无 error、无 pending）后，hydrate 失败才会再试一次。 */
  queueIdle?: boolean;
}

export function useFlowDataRestore({
  projectId,
  projectData,
  isLoading,
  hydrateProject,
  setViewport,
  convertDbNodesToFlowNodes,
  convertDbEdgesToFlowEdges,
  queueIdle = true,
}: UseFlowDataRestoreOptions) {
  const [isRestoring, setIsRestoring] = useState(false);
  const [isDataReady, setIsDataReady] = useState(false);
  const hasRestoredRef = useRef(false);
  const restoreGenRef = useRef(0);

  useEffect(() => {
    if (isLoading) {
      const gen = ++restoreGenRef.current;
      hasRestoredRef.current = false;
      requestAnimationFrame(() => {
        if (gen !== restoreGenRef.current) return;
        setIsRestoring(true);
        setIsDataReady(false);
      });
      return;
    }

    if (projectId === "new" || !projectData) {
      const gen = ++restoreGenRef.current;
      hasRestoredRef.current = false;
      requestAnimationFrame(() => {
        if (gen !== restoreGenRef.current) return;
        setIsRestoring(false);
        setIsDataReady(false);
      });
      return;
    }

    if (hasRestoredRef.current) {
      return;
    }

    if (!queueIdle) {
      return;
    }

    const gen = ++restoreGenRef.current;
    hasRestoredRef.current = true;
    const nodes = convertDbNodesToFlowNodes(projectData.nodes);
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = convertDbEdgesToFlowEdges(projectData.edges).filter(
      (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
    );

    requestAnimationFrame(() => {
      if (gen !== restoreGenRef.current) return;
      setIsRestoring(true);
    });

    void hydrateProject(projectId, nodes, edges).then((ok) => {
      if (gen !== restoreGenRef.current) return;
      if (!ok) {
        hasRestoredRef.current = false;
        requestAnimationFrame(() => {
          if (gen !== restoreGenRef.current) return;
          setIsRestoring(false);
          setIsDataReady(false);
        });
        return;
      }
      requestAnimationFrame(() => {
        if (gen !== restoreGenRef.current) return;
        setIsRestoring(false);
        setIsDataReady(true);
      });
    }).catch(() => {
      if (gen !== restoreGenRef.current) return;
      hasRestoredRef.current = false;
      requestAnimationFrame(() => {
        if (gen !== restoreGenRef.current) return;
        setIsRestoring(false);
        setIsDataReady(false);
      });
    });
  }, [
    projectData,
    projectId,
    isLoading,
    hydrateProject,
    setViewport,
    convertDbNodesToFlowNodes,
    convertDbEdgesToFlowEdges,
    queueIdle,
  ]);

  return {
    isRestoring,
    isDataReady,
  };
}
