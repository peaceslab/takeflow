"use client";

/**
 * 画布节点「生成中」态：mutation 进行中，或任务已在队列/处理中。
 * 勿用 status !== "completed" 排除——二次生成时节点 status 常为 completed，会误判为 idle。
 */
export function useNodeGenerateLoading(
  isMutationPending: boolean,
  status?: string,
): boolean {
  return (
    isMutationPending ||
    status === "pending" ||
    status === "processing" ||
    status === "queued"
  );
}
