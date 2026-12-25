"use client";

import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";

import { useLayoutEffect, useMemo, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { getTask } from "@canvas/lib/api/tasks";
import { useCanvasOptimizeSeedancePrompt } from "@canvas/hooks/flow/useCanvasGenerateMutations";
import { extractOptimizedPromptFromTask } from "@canvas/lib/flow/seedance25PromptOptimize";

const OPTIMIZE_POLL_INTERVAL_MS = 1000;
/** 仅提示「仍在处理」，不结束等待、不当作失败（避免任务完成后已扣积分但没回写）。 */
const OPTIMIZE_SLOW_HINT_MS = 60_000;

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => resolve(), ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export type SeedancePromptOptimizeContext = {
  videoMode?: string;
  aspectRatio?: string;
  duration?: number;
  resolution?: string;
  hasSound?: boolean;
  outputFormat?: string;
  mentionLabels?: string[];
  projectId?: string;
  sourceNodeId?: string;
};

export function useSeedancePromptOptimize(options: {
  onApply: (prompt: string) => void;
}) {
  const canvasMessages = useTranslations("canvasTools");
  const tTools = useMemo(() => bindCanvasTools(canvasMessages), [canvasMessages]);

  const optimizeMutation = useCanvasOptimizeSeedancePrompt();
  const [isOptimizing, setIsOptimizing] = useState(false);
  const lockRef = useRef(false);
  const previousPromptRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onApplyRef = useRef(options.onApply);
  useLayoutEffect(() => {
    onApplyRef.current = options.onApply;
  }, [options.onApply]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const restorePrevious = useCallback(() => {
    const previous = previousPromptRef.current;
    if (previous == null) return;
    previousPromptRef.current = null;
    onApplyRef.current(previous);
  }, []);

  const optimize = useCallback(
    async (prompt: string, context: SeedancePromptOptimizeContext) => {
      const trimmed = prompt.trim();
      if (!trimmed) {
        toast.error(tTools("toast.promptRequired"));
        return;
      }
      if (lockRef.current || optimizeMutation.isPending) {
        return;
      }

      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;

      lockRef.current = true;
      setIsOptimizing(true);

      try {
        const { taskId } = await optimizeMutation.mutateAsync({
          prompt: trimmed,
          ...context,
        });
        if (abort.signal.aborted) {
          return;
        }

        const startedAt = Date.now();
        let slowHintShown = false;
        while (!abort.signal.aborted) {
          const task = await getTask(taskId, { signal: abort.signal });
          if (abort.signal.aborted) {
            return;
          }
          if (task.status === "completed") {
            const nextPrompt = extractOptimizedPromptFromTask(
              task,
              context.mentionLabels,
            );
            if (!nextPrompt) {
              throw new Error(tTools("toast.optimizeEmpty"));
            }
            previousPromptRef.current = trimmed;
            onApplyRef.current(nextPrompt);
            toast.success(tTools("toast.optimizeOk"), {
              action: {
                label: tTools("toast.optimizeUndo"),
                onClick: restorePrevious,
              },
            });
            return;
          }
          if (task.status === "failed") {
            throw new Error(task.error || tTools("toast.optimizeFailed"));
          }
          if (!slowHintShown && Date.now() - startedAt >= OPTIMIZE_SLOW_HINT_MS) {
            slowHintShown = true;
            toast.info(tTools("toast.optimizeSlow"));
          }
          await sleep(OPTIMIZE_POLL_INTERVAL_MS, abort.signal);
        }
      } catch (error) {
        if (abort.signal.aborted || isAbortError(error)) {
          return;
        }
        const message = error instanceof Error ? error.message : tTools("toast.optimizeFailed");
        toast.error(message);
      } finally {
        if (abortRef.current === abort) {
          abortRef.current = null;
          lockRef.current = false;
          setIsOptimizing(false);
        }
      }
    },
    [optimizeMutation, restorePrevious, tTools],
  );

  return {
    optimize,
    isOptimizing,
  };
}
