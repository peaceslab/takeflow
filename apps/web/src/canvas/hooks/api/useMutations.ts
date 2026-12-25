import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  generateImage,
  generateVideo,
  generateAudio,
  generateText,
  generateReversePrompt,
  optimizeSeedancePrompt,
  createTopazHdTask,
  createMultiAngleTask,
  createSubtitleEraseTask,
  createVideoEnhanceTask,
  createVideoInterpolationTask,
  deleteAsset,
  deleteTaskItem,
} from "@canvas/lib/api/client";
import type {
  SubtitleEraseRequest,
  VideoEnhanceRequest,
  VideoInterpolationRequest,
  SeedancePromptOptimizeRequest,
} from "@canvas/lib/api/client";
import type { FlowProjectRequestScope } from "@canvas/lib/flow/flowProjectRequestScope";
import type { AssetListScope } from "@canvas/types/asset";

function invalidateGenerationQueries(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["tasks"] });
  queryClient.invalidateQueries({ queryKey: ["assets"] });
  queryClient.invalidateQueries({ queryKey: ["credits"] });
}

type GenerateTopazHdVariables = {
  imageUrl: string;
  projectId?: string;
  nodeId?: string;
  inputAssetIds?: string[];
  model?: "Standard V2" | "Low Resolution V2" | "CGI" | "High Fidelity V2" | "Text Refine";
  resolution?: "2K" | "4K";
  outputWidth?: number;
  outputHeight?: number;
  provider?: string;
  taskId?: string;
};

type GenerateReversePromptVariables = {
  imageUrl: string;
  provider?: string;
  projectId?: string;
  nodeId?: string;
  taskId?: string;
};

/**
 * 生成图片 Mutation
 */
export function useGenerateImage(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof generateImage>[0]) =>
      generateImage(params, requestScope),
    onSuccess: () => {
      // 生成成功后，刷新任务列表、资产列表和积分余额
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      // 积分不足时刷新余额显示
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 生成视频 Mutation
 */
export function useGenerateVideo(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof generateVideo>[0]) =>
      generateVideo(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 生成音频 Mutation
 */
export function useGenerateAudio(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof generateAudio>[0]) =>
      generateAudio(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 生成文本 Mutation
 */
export function useGenerateText(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof generateText>[0]) =>
      generateText(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 创建 Topaz HD 增强任务 Mutation
 */
export function useGenerateTopazHd(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: GenerateTopazHdVariables) =>
      createTopazHdTask(
        variables.imageUrl,
        variables.projectId,
        variables.inputAssetIds,
        variables.model,
        variables.resolution,
        variables.outputWidth,
        variables.outputHeight,
        variables.nodeId,
        variables.provider,
        variables.taskId,
        requestScope,
      ),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 创建画布多角度任务 Mutation
 */
export function useGenerateMultiAngle(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: Parameters<typeof createMultiAngleTask>[0]) =>
      createMultiAngleTask(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 创建字幕擦除任务 Mutation
 */
export function useSubtitleErase(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: SubtitleEraseRequest) =>
      createSubtitleEraseTask(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 创建画质增强任务 Mutation
 */
export function useVideoEnhance(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: VideoEnhanceRequest) =>
      createVideoEnhanceTask(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 创建视频插帧任务 Mutation
 */
export function useVideoInterpolation(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (params: VideoInterpolationRequest) =>
      createVideoInterpolationTask(params, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 提示词反推 Mutation
 */
export function useGenerateReversePrompt(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: GenerateReversePromptVariables) =>
      generateReversePrompt(variables, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * Seedance 2.5 提示词优化 Mutation
 */
export function useOptimizeSeedancePrompt(requestScope?: FlowProjectRequestScope) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: SeedancePromptOptimizeRequest) =>
      optimizeSeedancePrompt(variables, requestScope),
    onSuccess: () => {
      invalidateGenerationQueries(queryClient);
    },
    onError: (error) => {
      if (error instanceof Error && error.message?.includes("积分不足")) {
        queryClient.invalidateQueries({ queryKey: ["credits"] });
      }
    },
  });
}

/**
 * 删除资产 Mutation（会自动从关联的任务中移除该项）
 */
export function useDeleteAsset() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      assetId,
      scope,
      teamId,
      ownerType,
      ownerId,
    }: {
      assetId: string;
      scope?: AssetListScope;
      teamId?: string | null;
      ownerType?: string | null;
      ownerId?: string | null;
    }) => deleteAsset(assetId, { scope, teamId, ownerType, ownerId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["assets"] });
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
    },
  });
}

/**
 * 删除任务项 Mutation（会自动删除对应的资产）
 */
export function useDeleteTaskItem() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ taskId, assetId }: { taskId: string; assetId: string }) =>
      deleteTaskItem(taskId, assetId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["tasks"] });
      queryClient.invalidateQueries({ queryKey: ["assets"] });
    },
  });
}
