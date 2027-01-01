import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Node } from "@xyflow/react";
import { resolveNodeOperationDraftUpdates } from "@canvas/lib/flow/nodeOperationDraft";

type UpdateNode = (
  nodeId: string,
  data: Partial<Node["data"]> & { width?: number; height?: number },
  options?: { skipHistory?: boolean },
) => void;

function asNodeDataRecord(
  data: unknown,
): Record<string, unknown> | undefined {
  if (!data || typeof data !== "object") return undefined;
  return data as Record<string, unknown>;
}

/** 自动修正字段：写 local 但不进 node.data，断开连线/重挂载后仍能回到用户原值 */
export function useNodeOperationDraftOmitKeys() {
  const [omitKeys, setOmitKeys] = useState<string[]>([]);

  const markAuto = useCallback((...keys: string[]) => {
    setOmitKeys((prev) => {
      const next = new Set(prev);
      for (const key of keys) next.add(key);
      return next.size === prev.length ? prev : [...next];
    });
  }, []);

  const markUser = useCallback((...keys: string[]) => {
    setOmitKeys((prev) => {
      const next = prev.filter((key) => !keys.includes(key));
      return next.length === prev.length ? prev : next;
    });
  }, []);

  return { omitKeys, markAuto, markUser };
}

/**
 * 把操作区草稿写回 node.data，避免虚拟化卸载后重挂载丢失用户选择。
 *
 * - 模型/属性：settled 后按增量立即写入
 * - prompt：短延迟写入（避免每个字 setNodes），卸载时再 layout flush 一次
 * - omitKeys：自动修正/连线降级字段不写回
 */
export function usePersistNodeOperationDraft(
  nodeId: string,
  updateNode: UpdateNode,
  data: unknown,
  draft: {
    provider: string | undefined;
    config: Record<string, unknown>;
    prompt: string;
    omitKeys?: readonly string[];
  },
  enabled = true,
) {
  const latestRef = useRef({
    prompt: draft.prompt,
    config: draft.config,
    provider: draft.provider,
    omitKeys: draft.omitKeys,
    data,
    enabled,
    updateNode,
  });

  useLayoutEffect(() => {
    latestRef.current = {
      prompt: draft.prompt,
      config: draft.config,
      provider: draft.provider,
      omitKeys: draft.omitKeys,
      data,
      enabled,
      updateNode,
    };
  }, [
    data,
    enabled,
    updateNode,
    draft.prompt,
    draft.provider,
    draft.config,
    draft.omitKeys,
  ]);

  const configKey = useMemo(
    () => JSON.stringify(draft.config),
    [draft.config],
  );
  const omitKey = (draft.omitKeys ?? []).join(",");

  const flushDraft = useCallback((includePrompt: boolean, skipHistory = false) => {
    const latest = latestRef.current;
    if (!latest.enabled) return;
    const patch = resolveNodeOperationDraftUpdates(asNodeDataRecord(latest.data), {
      provider: latest.provider,
      config: latest.config,
      prompt: latest.prompt,
      includePrompt,
      omitKeys: latest.omitKeys,
    });
    if (!patch) return;
    // 模型列表异步加载后补齐首个默认值，不应在创建节点和后续编辑之间插入一次撤销。
    const initialProvider = !includePrompt && !asNodeDataRecord(latest.data)?.provider &&
      Boolean(patch.provider) && Object.keys(patch).length === 1;
    latest.updateNode(nodeId, patch, skipHistory || initialProvider ? { skipHistory: true } : undefined);
  }, [nodeId]);

  useEffect(() => {
    flushDraft(false);
  }, [enabled, nodeId, draft.provider, configKey, omitKey, flushDraft]);

  // prompt 不跟每个按键同步，短延迟写入；虚拟化卸载若只靠 effect cleanup，
  // 可能被 React Flow 同一次视口更新的 setNodes 覆盖。
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => flushDraft(true), 300);
    return () => window.clearTimeout(timer);
  }, [enabled, draft.prompt, flushDraft]);

  useLayoutEffect(() => {
    return () => {
      flushDraft(true, true);
    };
  }, [flushDraft]);
}
