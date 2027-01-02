"use client";

import { parseSelection } from "@/lib/model-catalog";
import {
  specForVideoModel,
  rulesFor,
  modesFor,
  allowedResolutions,
} from "@/lib/video-models";
import { useMemo, useEffect } from "react";
import { getProviderDiscountBadge } from "@canvas/lib/flow/providerDiscountBadges";
import {
  isVideoEditMode,
  isVideoExtendMode,
  pickCompatibleVideoMode,
  resolveVideoModeSelectorLayout,
} from "@canvas/lib/videoModeBehavior";
import {
  getSupportedImageAspectRatiosForResolution,
  resolveImageGenerationSelection,
} from "@canvas/lib/generation/imageConstraints";
import { supportsYouchuanNative2kToggle } from "@canvas/lib/generation/youchuanNative2k";
import { filterVideoAspectRatiosForProvider } from "@canvas/lib/videoAspectRatioFilters";
import { SEEDANCE_DRAFT_RESOLUTION } from "@canvas/lib/flow/seedanceDraft";
import {
  resolveDefaultVideoDuration,
  resolveDefaultVideoResolution,
  resolveDefaultVideoOutputFormat,
} from "@canvas/lib/flow/nodeConfigDefaults";
import {
  isWan30OutputDurationDisabled,
  isWan30VideoProvider,
  resolveWan30MaxOutputDuration,
} from "@canvas/lib/flow/wan30VideoLimits";
import type { NodeOperationPanelProps } from "./NodeOperationPanel";

type Inputs = {
  localMedia: NodeOperationPanelProps["predecessorMedia"];
  draftModeOn?: boolean;
  predecessorVideosDuration: number;
  connectedVideoInputCounts: {
    imageCount: number;
    videoCount: number;
    audioCount: number;
  };
};
export function usePanelModelSettings(
  props: NodeOperationPanelProps,
  {
    localMedia,
    draftModeOn,
    predecessorVideosDuration,
    connectedVideoInputCounts,
  }: Inputs,
) {
  const {
    provider,
    providers,
    aspectRatio,
    onAspectRatioChange,
    resolution,
    onResolutionChange,
    imageCount,
    onImageCountChange,
    quality,
    onQualityChange,
    background,
    onBackgroundChange,
    videoAspectRatio,
    onVideoAspectRatioChange,
    videoDuration,
    onVideoDurationChange,
    videoResolution,
    onVideoResolutionChange,
    videoMode,
    onVideoModeChange,
    videoHasSound,
    onVideoHasSoundChange,
    videoOutputFormat,
    onVideoOutputFormatChange,
    videoConnectedImageCount,
    videoConnectedVideoCount,
    videoConnectedAudioCount,
    audioGenre,
    onAudioGenreChange,
  } = props;
  // 当前选择的 provider 对象
  const activeVideoSpec = useMemo(() => {
    const selected = provider && parseSelection(provider);
    if (
      !selected ||
      !providers.find((p) => p.id === provider)?.supportedVideoDurations
    )
      return;
    return specForVideoModel(selected.modelId, selected.channelId);
  }, [provider, providers]);
  const currentProvider = useMemo(() => {
    const current = providers.find((p) => p.id === provider);
    if (!current || !activeVideoSpec) return current;
    const rule = rulesFor(activeVideoSpec, videoResolution);
    return {
      ...current,
      supportedVideoDurations: rule.durations.map((value) => ({
        value,
        label: value + " 秒" + (rule.durations.length === 1 ? "（固定）" : ""),
      })),
      supportedVideoModes: modesFor(activeVideoSpec, videoResolution),
      supportsVideoSoundToggle: rule.sound,
      defaultVideoDuration: rule.durations.includes(
        activeVideoSpec.defaultDuration,
      )
        ? activeVideoSpec.defaultDuration
        : rule.durations[0],
    };
  }, [providers, provider, videoResolution, activeVideoSpec]);
  const selectedDiscountBadge = getProviderDiscountBadge(currentProvider?.id);

  const selectableVideoAspectRatios = useMemo(
    () =>
      filterVideoAspectRatiosForProvider(
        currentProvider?.supportedVideoAspectRatios,
        provider,
        videoMode,
      ),
    [currentProvider?.supportedVideoAspectRatios, provider, videoMode],
  );
  const selectableVideoResolutions = useMemo(() => {
    const list = currentProvider?.supportedVideoResolutions;
    if (!list?.length || !activeVideoSpec) return list;
    const allowed = new Set<string>(
      allowedResolutions(activeVideoSpec, {
        imageCount: Math.max(
          connectedVideoInputCounts.imageCount,
          localMedia?.images?.length ?? 0,
        ),
        videoCount: Math.max(
          connectedVideoInputCounts.videoCount,
          localMedia?.videos?.length ?? 0,
        ),
        audioCount: Math.max(
          connectedVideoInputCounts.audioCount,
          localMedia?.audios?.length ?? 0,
        ),
      }),
    );
    const result = list.filter((item) => allowed.has(item.value));
    return result.length === 1
      ? [{ ...result[0], label: result[0].value + "（固定）" }]
      : result;
  }, [currentProvider, activeVideoSpec, connectedVideoInputCounts, localMedia]);
  const videoEditMode = isVideoEditMode(videoMode);
  const videoExtendMode = isVideoExtendMode(videoMode);
  const ratioFollowsVideo = videoEditMode || videoExtendMode;
  const videoModeSelectorLayout = resolveVideoModeSelectorLayout(
    currentProvider?.supportedVideoModes?.length ?? 0,
  );
  const videoDurationSelectorLayout = resolveVideoModeSelectorLayout(
    currentProvider?.supportedVideoDurations?.length ?? 0,
  );

  const imageAspectRatiosForResolution = useMemo(() => {
    if (!currentProvider) return [];
    return getSupportedImageAspectRatiosForResolution(
      currentProvider,
      resolution,
    );
  }, [currentProvider, resolution]);

  // 当切换提供商时，自动更新相关属性为第一个可用值。
  // source: "auto"：只改当前节点草稿，不写入「上一次有效配置」缓存。
  // 用户选择必须先落到 node.data（见 usePersistNodeOperationDraft），
  // 否则虚拟化重挂载会把空属性当成非法值，这里会再次填成默认第一项。
  useEffect(() => {
    if (!currentProvider) return;

    // 图片属性
    if (onAspectRatioChange || onResolutionChange) {
      if (supportsYouchuanNative2kToggle(currentProvider)) {
        // 8.x 不走 supportedImageResolutions；缺省/非法值归一为 hd
        if (
          onResolutionChange &&
          resolution !== "hd" &&
          resolution !== "default"
        ) {
          onResolutionChange("hd", { source: "auto" });
        }
        const nextSelection = resolveImageGenerationSelection(currentProvider, {
          resolution: "",
          aspectRatio,
        });
        if (
          onAspectRatioChange &&
          nextSelection.aspectRatio &&
          nextSelection.aspectRatio !== (aspectRatio || "")
        ) {
          onAspectRatioChange(nextSelection.aspectRatio, { source: "auto" });
        }
      } else {
        const nextSelection = resolveImageGenerationSelection(currentProvider, {
          resolution,
          aspectRatio,
        });

        if (
          onResolutionChange &&
          nextSelection.resolution !== (resolution || "")
        ) {
          onResolutionChange(nextSelection.resolution, { source: "auto" });
        }

        if (
          onAspectRatioChange &&
          nextSelection.aspectRatio &&
          nextSelection.aspectRatio !== (aspectRatio || "")
        ) {
          onAspectRatioChange(nextSelection.aspectRatio, { source: "auto" });
        }
      }
    }

    if (currentProvider.supportedImageCounts && onImageCountChange) {
      const validCount = currentProvider.supportedImageCounts.find(
        (c) => c.value === imageCount,
      );
      if (!validCount) {
        onImageCountChange(currentProvider.supportedImageCounts[0].value, {
          source: "auto",
        });
      }
    }

    if (currentProvider.supportedImageQualities && onQualityChange) {
      const validQuality = currentProvider.supportedImageQualities.find(
        (q) => q.value === quality,
      );
      if (!validQuality) {
        const preferredValue = currentProvider.defaultImageQuality || "medium";
        const preferred = currentProvider.supportedImageQualities.find(
          (q) => q.value === preferredValue,
        );
        onQualityChange(
          (preferred || currentProvider.supportedImageQualities[0]).value,
          { source: "auto" },
        );
      }
    }

    if (currentProvider.supportedImageBackgrounds && onBackgroundChange) {
      const validBackground = currentProvider.supportedImageBackgrounds.find(
        (item) => item.value === background,
      );
      if (!validBackground) {
        const preferredValue = currentProvider.defaultImageBackground || "auto";
        const preferred = currentProvider.supportedImageBackgrounds.find(
          (item) => item.value === preferredValue,
        );
        onBackgroundChange(
          (preferred || currentProvider.supportedImageBackgrounds[0]).value,
          { source: "auto" },
        );
      }
    }

    // 视频属性（按 provider + mode 过滤后的可选比例，如 MiniMax H3 文生禁 adaptive）
    if (
      !ratioFollowsVideo &&
      selectableVideoAspectRatios?.length &&
      onVideoAspectRatioChange
    ) {
      const validVideoAspectRatio = selectableVideoAspectRatios.find(
        (ar) => ar.value === videoAspectRatio,
      );
      if (!validVideoAspectRatio) {
        onVideoAspectRatioChange(selectableVideoAspectRatios[0].value, {
          source: "auto",
        });
      }
    }

    if (
      !videoEditMode &&
      !(videoExtendMode && videoDuration === -1) &&
      currentProvider.supportedVideoDurations &&
      onVideoDurationChange
    ) {
      const supportedDurations = currentProvider.supportedVideoDurations;
      const validDuration = supportedDurations.find(
        (d) => d.value === videoDuration,
      );
      const inputSeconds = predecessorVideosDuration ?? 0;
      const durationDisabled =
        isWan30VideoProvider(provider) &&
        inputSeconds > 0 &&
        typeof videoDuration === "number" &&
        videoDuration !== -1 &&
        isWan30OutputDurationDisabled(videoDuration, inputSeconds);

      if (!validDuration || durationDisabled) {
        const defaultDuration = resolveDefaultVideoDuration(currentProvider);
        let fallbackDuration: number | undefined;

        if (isWan30VideoProvider(provider) && inputSeconds > 0) {
          const maxAllowed = resolveWan30MaxOutputDuration(inputSeconds);
          const defaultCandidate = defaultDuration ?? 5;
          const supportedValues = new Set(
            supportedDurations.map((d) => d.value),
          );
          const candidates = [maxAllowed, defaultCandidate].filter(
            (value) =>
              value !== -1 &&
              supportedValues.has(value) &&
              !isWan30OutputDurationDisabled(value, inputSeconds),
          );
          if (candidates.length > 0) {
            fallbackDuration = Math.max(...candidates);
          }
        }

        if (fallbackDuration == null && !durationDisabled) {
          fallbackDuration = defaultDuration ?? supportedDurations[0].value;
        }

        if (
          fallbackDuration != null &&
          fallbackDuration !== -1 &&
          fallbackDuration !== videoDuration
        ) {
          onVideoDurationChange(fallbackDuration, {
            source: "auto",
          });
        }
      }
    }

    if (draftModeOn && onVideoResolutionChange) {
      // 样片只能 480p：不按 Provider 默认值纠正
      if (videoResolution !== SEEDANCE_DRAFT_RESOLUTION) {
        onVideoResolutionChange(SEEDANCE_DRAFT_RESOLUTION, { source: "auto" });
      }
    } else if (selectableVideoResolutions?.length && onVideoResolutionChange) {
      const validVideoResolution = selectableVideoResolutions.find(
        (r) => r.value === videoResolution,
      );
      if (!validVideoResolution) {
        const preferred = resolveDefaultVideoResolution(currentProvider);
        const fallback =
          selectableVideoResolutions.find((r) => r.value === preferred) ??
          selectableVideoResolutions[0];
        onVideoResolutionChange(fallback.value, { source: "auto" });
      }
    }

    if (currentProvider.supportedVideoModes && onVideoModeChange) {
      const validMode = currentProvider.supportedVideoModes.find(
        (m) => m.value === videoMode,
      );

      const isVideoContext =
        typeof videoConnectedImageCount === "number" &&
        typeof videoConnectedVideoCount === "number";
      const { imageCount, videoCount, audioCount } = connectedVideoInputCounts;

      if (!validMode) {
        const targetMode =
          (isVideoContext
            ? pickCompatibleVideoMode(
                currentProvider.supportedVideoModes,
                { imageCount, videoCount, audioCount },
                videoMode,
              )
            : undefined) ?? currentProvider.supportedVideoModes[0].value;
        onVideoModeChange(targetMode, { source: "auto" });
      }
    }

    if (
      activeVideoSpec &&
      !currentProvider.supportsVideoSoundToggle &&
      videoHasSound &&
      onVideoHasSoundChange
    )
      onVideoHasSoundChange(false, { source: "auto" });
    if (currentProvider.supportsVideoSoundToggle && onVideoHasSoundChange) {
      onVideoHasSoundChange(
        typeof videoHasSound === "boolean"
          ? videoHasSound
          : currentProvider.defaultHasSound === true,
        { source: "auto" },
      );
    }

    if (
      currentProvider.supportedVideoOutputFormats?.length &&
      onVideoOutputFormatChange
    ) {
      const validFormat = currentProvider.supportedVideoOutputFormats.find(
        (item) => item.value === videoOutputFormat,
      );
      if (!validFormat) {
        onVideoOutputFormatChange(
          resolveDefaultVideoOutputFormat(currentProvider) ??
            currentProvider.supportedVideoOutputFormats[0].value,
          { source: "auto" },
        );
      }
    }

    if (currentProvider.supportedAudioGenres?.length && onAudioGenreChange) {
      const validGenre = currentProvider.supportedAudioGenres.find(
        (g) => g.value === audioGenre,
      );
      if (!validGenre) {
        onAudioGenreChange(currentProvider.supportedAudioGenres[0].value, {
          source: "auto",
        });
      }
    }
  }, [
    currentProvider,
    selectableVideoAspectRatios,
    aspectRatio,
    onAspectRatioChange,
    resolution,
    onResolutionChange,
    imageCount,
    onImageCountChange,
    quality,
    onQualityChange,
    background,
    onBackgroundChange,
    videoAspectRatio,
    onVideoAspectRatioChange,
    videoDuration,
    onVideoDurationChange,
    predecessorVideosDuration,
    provider,
    videoEditMode,
    videoExtendMode,
    ratioFollowsVideo,
    videoResolution,
    onVideoResolutionChange,
    selectableVideoResolutions,
    activeVideoSpec,
    draftModeOn,
    videoMode,
    onVideoModeChange,
    videoHasSound,
    onVideoHasSoundChange,
    videoOutputFormat,
    onVideoOutputFormatChange,
    videoConnectedImageCount,
    videoConnectedVideoCount,
    videoConnectedAudioCount,
    connectedVideoInputCounts,
    audioGenre,
    onAudioGenreChange,
  ]);

  return {
    activeVideoSpec,
    currentProvider,
    selectedDiscountBadge,
    selectableVideoAspectRatios,
    selectableVideoResolutions,
    videoEditMode,
    videoExtendMode,
    ratioFollowsVideo,
    videoModeSelectorLayout,
    videoDurationSelectorLayout,
    imageAspectRatiosForResolution,
  };
}
