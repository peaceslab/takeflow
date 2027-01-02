import { useTranslations } from "next-intl";
import { bindCanvasTools } from "@canvas/lib/flow/canvasToolsI18n";
import { isWan30VideoProvider } from "@canvas/lib/flow/wan30VideoLimits";
import {
  WHITECLOUD_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_20_PROVIDER_ID,
  JIMENG_SEEDANCE_20_FAST_PROVIDER_ID,
  JIMENG_SEEDANCE_20_MINI_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_20_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID,
  DAWNLOAD_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_PROVIDER_ID,
  JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID,
} from "@canvas/lib/flow/constants";
import {
  isVideoEditMode,
  isVideoExtendMode,
} from "@canvas/lib/videoModeBehavior";
/** MiniMax H3 / Seedance 2.0 / 2.5：官方参考音视频单段下限 / 总时长上限（秒），与后端一致 */
const REF_MEDIA_CLIP_MIN_SECONDS = 2;
const VIDEO_EDIT_CLIP_MIN_SECONDS = 4;
const REF_MEDIA_TOTAL_MAX_SECONDS: Record<string, number> = {
  "minimax-h3": 15,
  [JIMENG_SEEDANCE_20_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_20_FAST_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_20_MINI_PROVIDER_ID]: 15,
  [DAWNLOAD_SEEDANCE_20_PROVIDER_ID]: 15,
  [DAWNLOAD_SEEDANCE_25_PROVIDER_ID]: 30,
  [DAWNLOAD_SEEDANCE_25_FLASH_PROVIDER_ID]: 30,
  [WHITECLOUD_SEEDANCE_20_PROVIDER_ID]: 15,
  [JIMENG_SEEDANCE_25_PROVIDER_ID]: 30,
  [JIMENG_SEEDANCE_25_FLASH_PROVIDER_ID]: 30,
};

export function validateVideoReferences({
  localProvider,
  localVideoMode,
  localVideoDuration,
  videos,
  audios,
  predecessorMedia,
  referenceCaps,
  t,
  tTools,
}: {
  localProvider: string;
  localVideoMode: string;
  localVideoDuration: number;
  videos: string[];
  audios: string[];
  predecessorMedia: {
    videoDurations?: Record<string, number>;
    audioDurations?: Record<string, number>;
  };
  referenceCaps: { video: boolean; audio: boolean };
  t: ReturnType<typeof useTranslations<"flow">>;
  tTools: ReturnType<typeof bindCanvasTools>;
}) {
  // 时长 map 的 key 始终是原始 OSS URL；勿用 ark/whitecloud 替换后的 asset:// 查表
  const collectClipDurations = (
    urls: string[],
    durMap: Record<string, number> | undefined,
  ): number[] | undefined => {
    if (urls.length === 0) return undefined;
    const clips: number[] = [];
    for (const url of urls) {
      const d = durMap?.[url];
      if (!(typeof d === "number" && d > 0)) return undefined;
      clips.push(d);
    }
    return clips;
  };

  const refMediaTotalMax = REF_MEDIA_TOTAL_MAX_SECONDS[localProvider];
  const isWan30 = isWan30VideoProvider(localProvider);

  // 视频输入模式：从已存储的 videoDurations map 同步计算输入视频时长
  let inputVideoDuration: number | undefined;
  let inputVideoDurations: number[] | undefined;
  const isVideoInputMode =
    localVideoMode === "video-to-video" ||
    isVideoEditMode(localVideoMode) ||
    isVideoExtendMode(localVideoMode);
  if (isVideoInputMode && videos.length > 0) {
    inputVideoDurations = collectClipDurations(
      videos,
      predecessorMedia.videoDurations,
    );
    if (inputVideoDurations == null) {
      return {
        error: isWan30
          ? tTools("toast.wanVideoPending")
          : t("videoNode.videoDuration"),
      } as const;
    }
    if (isWan30) {
      if (inputVideoDurations.some((d) => d < 1 || d > 15)) {
        return { error: tTools("toast.wanVideoClip") } as const;
      }
      inputVideoDuration = inputVideoDurations.reduce((a, b) => a + b, 0);
      if (inputVideoDuration > 15) {
        return { error: tTools("toast.wanVideoTotal") } as const;
      }
    } else if (localProvider === "kling-v4-video") {
      const total = inputVideoDurations.reduce((sum, clip) => sum + clip, 0);
      if (
        inputVideoDurations.some((clip) => clip < 3 || clip > 30) ||
        total > 30
      ) {
        return { error: t("videoNode.klingClip") } as const;
      }
      inputVideoDuration = total;
    } else {
      const clipMinimum = isVideoEditMode(localVideoMode)
        ? VIDEO_EDIT_CLIP_MIN_SECONDS
        : REF_MEDIA_CLIP_MIN_SECONDS;
      if (
        (isVideoEditMode(localVideoMode) || refMediaTotalMax != null) &&
        inputVideoDurations.some((d) => d < clipMinimum)
      ) {
        return {
          error: t(
            isVideoEditMode(localVideoMode)
              ? "videoNode.editClipMin"
              : "videoNode.refClipMin",
            { min: clipMinimum },
          ),
        } as const;
      }
      inputVideoDuration = inputVideoDurations.reduce((a, b) => a + b, 0);
      if (refMediaTotalMax != null && inputVideoDuration > refMediaTotalMax) {
        return {
          error: t("videoNode.refTotal", { max: refMediaTotalMax }),
        } as const;
      }
    }
  }

  // 有参考音频时汇总时长（MiniMax H3 / Seedance 2.5 官方上下限校验）
  let inputAudioDuration: number | undefined;
  let inputAudioDurations: number[] | undefined;
  if (audios.length > 0) {
    inputAudioDurations = collectClipDurations(
      audios,
      predecessorMedia.audioDurations,
    );
    if (inputAudioDurations == null) {
      return {
        error: isWan30
          ? tTools("toast.wanAudioPending")
          : t("videoNode.audioDuration"),
      } as const;
    }
    if (isWan30) {
      if (inputAudioDurations.some((d) => d < 1 || d > 15)) {
        return { error: tTools("toast.wanAudioClip") } as const;
      }
      inputAudioDuration = inputAudioDurations.reduce((a, b) => a + b, 0);
      if (inputAudioDuration > 15) {
        return { error: tTools("toast.wanAudioTotal") } as const;
      }
    } else {
      if (
        refMediaTotalMax != null &&
        inputAudioDurations.some((d) => d < REF_MEDIA_CLIP_MIN_SECONDS)
      ) {
        return {
          error: t("videoNode.audioClipMin", {
            min: REF_MEDIA_CLIP_MIN_SECONDS,
          }),
        } as const;
      }
      inputAudioDuration = inputAudioDurations.reduce((a, b) => a + b, 0);
      if (refMediaTotalMax != null && inputAudioDuration > refMediaTotalMax) {
        return {
          error: t("videoNode.audioTotal", { max: refMediaTotalMax }),
        } as const;
      }
    }
  }

  if (
    isWan30 &&
    (inputVideoDuration ?? 0) > 0 &&
    localVideoDuration + Math.ceil(inputVideoDuration ?? 0) > 30
  ) {
    return { error: tTools("toast.wanInOut") } as const;
  }

  if (
    isWan30 &&
    localVideoMode === "image-to-video" &&
    (videos.length > 0 || audios.length > 0)
  ) {
    return { error: tTools("toast.wanMix") } as const;
  }

  // 提交前用能力表兜底：当前模式不吃这类参考时明确提示，避免连线了却被静默忽略。
  if (videos.length > 0 && !referenceCaps.video) {
    return { error: tTools("toast.modeVideoRefUnsupported") } as const;
  }
  if (audios.length > 0 && !referenceCaps.audio) {
    return { error: tTools("toast.modeAudioRefUnsupported") } as const;
  }

  return {
    inputVideoDuration,
    inputAudioDuration,
    inputVideoDurations,
    inputAudioDurations,
    isWan30,
  };
}
