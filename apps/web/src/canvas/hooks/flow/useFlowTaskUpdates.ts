/**
 * Flow 任务更新监听 Hook
 * 包含 Realtime 订阅、备份轮询和页面加载同步
 */
import { useMemo, useEffect, useLayoutEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import type { Node } from "@xyflow/react";
import { subscribeToTaskBroadcasts } from "@canvas/lib/supabase/realtime";
import { batchGetTaskStatus } from "@canvas/lib/api/tasks";
import {
  listInProgressTaskIds,
  shouldPollInProgressTasks,
  shouldSyncInProgressTasksOnConnectionChange,
} from "@canvas/lib/flow/inProgressTaskSync";
import {
  updateNodeByTaskId,
  updateNodeTaskStatus,
  updateNodesTaskStatus,
  type TaskData,
} from "@canvas/lib/flow/node-utils";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import { dispatchServerSyncForNodeDataChanges } from "@canvas/lib/flow/toCanvasCommands";
import { listGenerationTaskLinks, type GenerationTaskLink } from "@canvas/lib/idb/local-generate";

const GENERATION_INTERRUPTED = "页面刷新后生成任务已中断，请重新生成";

/** 刷新后还停在生成中的节点：对上已有任务，对不上就标成中断。 */
function recoverStuckGenerationNodes(nodes: Node[], links: readonly GenerationTaskLink[]): Node[] | null {
  const byId = new Map(links.map((link) => [link.id, link]));
  const byNode = new Map<string, GenerationTaskLink>();
  for (const link of links) {
    if (link.nodeId) byNode.set(link.nodeId, link);
  }
  let changed = false;
  const next = nodes.map((node) => {
    const status = node.data?.status;
    if (status !== "pending" && status !== "processing") return node;
    const currentId = typeof node.data?.task_id === "string" ? node.data.task_id : "";
    const link = (currentId ? byId.get(currentId) : undefined) ?? byNode.get(node.id);
    if (!link) {
      if (currentId) return node;
      changed = true;
      return {
        ...node,
        data: {
          ...node.data,
          status: "failed",
          error: GENERATION_INTERRUPTED,
        },
      };
    }
    if (link.status === "completed" || link.status === "failed") {
      const updated = updateNodeTaskStatus(
        { ...node, data: { ...node.data, task_id: link.id } },
        {
          id: link.id,
          status: link.status,
          items: link.items,
          error: link.error || GENERATION_INTERRUPTED,
        },
        "[刷新恢复]",
      );
      if (updated) {
        changed = true;
        return updated;
      }
    }
    if (currentId === link.id) return node;
    changed = true;
    return { ...node, data: { ...node.data, task_id: link.id } };
  });
  return changed ? next : null;
}

const FLOW_DEBUG_TASK_UPDATES =
  process.env.NEXT_PUBLIC_FLOW_DEBUG_TASK_UPDATES === "1" ||
  process.env.NEXT_PUBLIC_FLOW_DEBUG_TASK_UPDATES === "true";

const debugTaskUpdatesLog = (...args: unknown[]) => {
  if (!FLOW_DEBUG_TASK_UPDATES) return;
  console.log(...args);
};

interface UseFlowTaskUpdatesOptions {
  projectId: string;
  nodes: Node[];
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  isDataReady: boolean;
  pollIntervalMs?: number;
  /** 与画布 owner 一致，批量查任务状态时附带正确 X-Team-Id */
  requestScope?: FlowProjectRequestScope;
  dispatchCommand?: (action: CanvasAction, options?: { skipHistory?: boolean }) => void;
}

export function useFlowTaskUpdates({
  projectId,
  nodes,
  setNodes,
  isDataReady,
  pollIntervalMs = 10000,
  requestScope,
  dispatchCommand,
}: UseFlowTaskUpdatesOptions) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);
  const tToolsRef = useRef(tTools);
  const setNodesRef = useRef(setNodes);
  const dispatchCommandRef = useRef(dispatchCommand);
  const nodesRef = useRef(nodes);
  const requestScopeRef = useRef(requestScope);
  const applyTaskGraph = (currentNodes: Node[], nextNodes: Node[] | null) => {
    if (dispatchCommandRef.current) {
      dispatchServerSyncForNodeDataChanges(
        dispatchCommandRef.current,
        projectIdRef.current,
        currentNodes,
        nextNodes,
      );
    }
    // 必须把 nextNodes 交给 React Flow。若这里 return currentNodes，
    // setNodes updater 会把画面打回「生成中」，只在 console 里看到 completed。
    return nextNodes ?? currentNodes;
  };
  // 从「未连接」开始。第一次真正连上会补查进行中的任务。
  // 全局通知和画布共用一条广播；连上之后这里会变成 true，轮询停止。
  const isRealtimeConnectedRef = useRef(false);
  const mountedRef = useRef(true);
  const projectIdRef = useRef(projectId);
  const taskSyncGateRef = useRef({ inFlight: false, pendingPrefix: "" });
  const syncInProgressTasksRef = useRef<(logPrefix: string) => void>(() => {});

  const syncInProgressTasks = (logPrefix: string) => {
    const gate = taskSyncGateRef.current;
    if (gate.inFlight) {
      gate.pendingPrefix = logPrefix;
      return;
    }
    const taskIds = listInProgressTaskIds(nodesRef.current);
    if (taskIds.length === 0) return;
    const requestedProjectId = projectIdRef.current;
    gate.inFlight = true;
    gate.pendingPrefix = "";
    debugTaskUpdatesLog(
      `${logPrefix} 查询进行中的任务: count=${taskIds.length}, taskIds=${taskIds.join(",")}`,
    );
    const releaseGate = () => {
      gate.inFlight = false;
      if (!mountedRef.current) return;
      const nextPrefix = gate.pendingPrefix;
      if (!nextPrefix) return;
      gate.pendingPrefix = "";
      syncInProgressTasksRef.current(nextPrefix);
    };
    try {
      batchGetTaskStatus(taskIds, requestScopeRef.current)
        .then((tasksData) => {
          if (!mountedRef.current || projectIdRef.current !== requestedProjectId) return;
          debugTaskUpdatesLog(`${logPrefix} 查询成功，收到 ${tasksData.length} 个任务数据`);
          setNodesRef.current((currentNodes: Node[]) => {
            const { updatedNodes } = updateNodesTaskStatus(
              currentNodes,
              tasksData.map((task) => ({
                ...task,
                status: task.status as TaskData["status"],
              })) as TaskData[],
              logPrefix,
              tToolsRef.current,
            );
            return applyTaskGraph(currentNodes, updatedNodes);
          });
        })
        .catch((error) => {
          console.error(`${logPrefix} 批量查询任务状态失败:`, error);
        })
        .finally(releaseGate);
    } catch (error) {
      console.error(`${logPrefix} 批量查询任务状态失败:`, error);
      releaseGate();
    }
  };

  useLayoutEffect(() => {
    tToolsRef.current = tTools;
    setNodesRef.current = setNodes;
    dispatchCommandRef.current = dispatchCommand;
    nodesRef.current = nodes;
    requestScopeRef.current = requestScope;
    projectIdRef.current = projectId;
    syncInProgressTasksRef.current = syncInProgressTasks;
  });

  // ============ Realtime 订阅 + 备份轮询 ============
  useEffect(() => {
    if (projectId === "new" || !isDataReady) return;

    // 开发模式会把 effect 重放一遍。清理函数里把标记打成 false 后，重放必须重新打开，
    // 否则页面加载同步和备份轮询会一直把自己当成已卸载，结果写不回节点。
    mountedRef.current = true;
    let alive = true;
    void listGenerationTaskLinks().then((links) => {
      if (!alive) return;
      setNodesRef.current((currentNodes: Node[]) => {
        const recovered = recoverStuckGenerationNodes(currentNodes, links);
        return applyTaskGraph(currentNodes, recovered);
      });
      syncInProgressTasksRef.current("[页面加载同步]");
    });

    // ✅ 订阅任务更新
    const unsubscribe = subscribeToTaskBroadcasts(
      "local",
      (updatedTask) => {
        if (!alive) return;
        const { id: taskId, status, items, error, type } = updatedTask;

        debugTaskUpdatesLog(
          `[画布 Broadcast] 收到任务更新: taskId=${taskId}, type=${type}, status=${status}, itemsCount=${items?.length || 0}`
        );

        // 使用公共方法更新节点
        setNodesRef.current((currentNodes: Node[]) => {
          const taskData: TaskData = {
            id: taskId,
            status: status as TaskData["status"],
            items,
            error,
          };

          const updatedNodes = updateNodeByTaskId(
            currentNodes,
            taskId,
            taskData,
            "[画布 Broadcast]",
            tToolsRef.current,
          );

          return applyTaskGraph(currentNodes, updatedNodes);
        });
      },
      // 连接状态回调。初次连上、断开、恢复都会经过这里；相同状态不会重复查。
      (connected) => {
        if (!alive) return;
        const wasConnected = isRealtimeConnectedRef.current;
        isRealtimeConnectedRef.current = connected;
        debugTaskUpdatesLog(`[画布 Broadcast] 连接状态更新: ${connected}`);
        if (shouldSyncInProgressTasksOnConnectionChange(wasConnected, connected)) {
          syncInProgressTasksRef.current(connected ? "[广播恢复]" : "[广播断开]");
        }
      }
    );

    const pollIntervalRef = setInterval(() => {
      const taskIds = listInProgressTaskIds(nodesRef.current);
      const isRealtimeConnected = isRealtimeConnectedRef.current;
      debugTaskUpdatesLog(
        `[备份轮询] isRealtimeConnected: ${isRealtimeConnected}, processingTasks: ${taskIds.length}`,
      );
      if (!shouldPollInProgressTasks(isRealtimeConnected, taskIds)) return;
      syncInProgressTasksRef.current("[备份轮询]");
    }, pollIntervalMs);

    return () => {
      alive = false;
      mountedRef.current = false;
      isRealtimeConnectedRef.current = false;
      unsubscribe();
      clearInterval(pollIntervalRef);
    };
  }, [projectId, isDataReady, pollIntervalMs]);

  // ============ 页面加载时同步待处理任务 ============
  useEffect(() => {
    debugTaskUpdatesLog(
      `[页面加载同步] 检查条件: isDataReady=${isDataReady}, projectId=${projectId}, nodes.length=${nodes.length}`
    );

    // 只在数据加载完成且不是新项目时执行
    if (!isDataReady) {
      debugTaskUpdatesLog(`[页面加载同步] 数据未准备好，跳过`);
      return;
    }

    if (projectId === "new") {
      debugTaskUpdatesLog(`[页面加载同步] 新项目，跳过`);
      return;
    }

    if (nodes.length === 0) {
      debugTaskUpdatesLog(`[页面加载同步] 无节点，跳过`);
      return;
    }

    // 和广播补查走同一条查询，避免两路结果后到先写，把已完成的节点盖回生成中。
    // 只依赖节点数量：状态写回不改变数量，不会把自己再触发一遍。
    syncInProgressTasksRef.current("[页面加载同步]");
  }, [isDataReady, projectId, nodes.length, requestScope]);
}

