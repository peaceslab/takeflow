"use client";

import {
  useGenerateAudio,
  useGenerateImage,
  useGenerateReversePrompt,
  useGenerateText,
  useGenerateTopazHd,
  useGenerateMultiAngle,
  useGenerateVideo,
  useOptimizeSeedancePrompt,
  useSubtitleErase,
  useVideoEnhance,
  useVideoInterpolation,
} from "@canvas/hooks/api/useMutations";
import { useFlowCanvasRequestScope } from "@canvas/hooks/flow/useFlowCanvasRequestScope";

/** 画布内生成类 Mutation：请求头跟随 project.owner，而非全局 workspace */
export function useCanvasGenerateImage() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateImage(scope);
}

export function useCanvasGenerateVideo() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateVideo(scope);
}

export function useCanvasGenerateAudio() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateAudio(scope);
}

export function useCanvasGenerateText() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateText(scope);
}

export function useCanvasGenerateTopazHd() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateTopazHd(scope);
}

export function useCanvasGenerateMultiAngle() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateMultiAngle(scope);
}

export function useCanvasGenerateReversePrompt() {
  const scope = useFlowCanvasRequestScope();
  return useGenerateReversePrompt(scope);
}

export function useCanvasOptimizeSeedancePrompt() {
  const scope = useFlowCanvasRequestScope();
  return useOptimizeSeedancePrompt(scope);
}

export function useCanvasSubtitleErase() {
  const scope = useFlowCanvasRequestScope();
  return useSubtitleErase(scope);
}

export function useCanvasVideoEnhance() {
  const scope = useFlowCanvasRequestScope();
  return useVideoEnhance(scope);
}

export function useCanvasVideoInterpolation() {
  const scope = useFlowCanvasRequestScope();
  return useVideoInterpolation(scope);
}
