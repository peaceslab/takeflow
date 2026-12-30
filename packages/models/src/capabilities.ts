/**
 * 视频生成能力表：输入槽位、模式与模型能力矩阵的唯一真相源。
 *
 * 画布、聊天参数栏、服务端视频路由和提交前校验都从这里派生，
 * 避免「模式定义」「参考图上限」「音视频参考开关」散落在多处各写一份而漂移。
 *
 * 本文件是纯数据 + 纯函数，不引用任何应用侧模块，宿主接入方可以直接复用。
 */

export type VideoCapabilityModeValue =
  | "text-to-video"
  | "image-to-video"
  | "multi-image-reference"
  | "video-to-video"
  | "video-edit"
  | "video-extend";

export type VideoInputMediaKind = "image" | "video" | "audio";

/** 素材角色词汇与画布 agent 的 video-request-builder 保持一致。 */
export type VideoInputRole =
  | "first_frame"
  | "last_frame"
  | "reference_image"
  | "reference_video"
  | "input_video"
  | "reference_audio";

export type VideoInputSlot = {
  id: string;
  kind: VideoInputMediaKind;
  role: VideoInputRole;
  label: string;
  min: number;
  max: number;
  /** 依赖的其它槽位：尾帧必须搭配首帧。 */
  requires?: string[];
};

export type VideoCapabilityMode = {
  value: VideoCapabilityModeValue;
  label: string;
  description?: string;
  minImages?: number;
  maxImages?: number;
  minVideos?: number;
  maxVideos?: number;
  maxAudios?: number;
  supportsFirstLastFrame?: boolean;
  supportsVideoReference?: boolean;
  supportsAudioReference?: boolean;
  /** 该模式可以消费的输入槽位 id。UI 的显隐与提示都从这里派生。 */
  slots: string[];
  /** 同一模式内不能同时使用的槽位对。 */
  mutex?: Array<[string, string]>;
};

export type VideoCapabilityProfile = {
  model: string;
  protocol?: string;
  /** 参考图上限（含首尾帧）。 */
  maxReferenceImages: number;
  supportsSoundToggle: boolean;
  slots: VideoInputSlot[];
  modes: VideoCapabilityMode[];
};

/** 全部输入槽位模板；图片参考上限随模型覆盖。 */
const SLOT_TEMPLATES: VideoInputSlot[] = [
  {
    id: "image.first",
    kind: "image",
    role: "first_frame",
    label: "首帧",
    min: 0,
    max: 1,
  },
  {
    id: "image.last",
    kind: "image",
    role: "last_frame",
    label: "尾帧",
    min: 0,
    max: 1,
    requires: ["image.first"],
  },
  {
    id: "image.refs",
    kind: "image",
    role: "reference_image",
    label: "参考图",
    min: 0,
    max: 1,
  },
  {
    id: "video.refs",
    kind: "video",
    role: "reference_video",
    label: "参考视频",
    min: 0,
    max: 1,
  },
  {
    id: "video.input",
    kind: "video",
    role: "input_video",
    label: "输入视频",
    min: 1,
    max: 1,
  },
  {
    id: "audio.ref",
    kind: "audio",
    role: "reference_audio",
    label: "参考音频",
    min: 0,
    max: 1,
  },
];

type VideoCapabilityFamily = {
  /** 命中即采用该族矩阵；按数组顺序先匹配先赢。 */
  test: RegExp;
  maxReferenceImages: number;
  /** 参考视频上限；0 表示不支持参考视频。 */
  maxVideos: number;
  supportsAudioReference: boolean;
};

/** 内置默认矩阵（按模型名匹配）。可在宿主侧按渠道文档覆盖。 */
const FAMILIES: VideoCapabilityFamily[] = [
  {
    test: /seedance[-_.]?2[-.](?:5|6)|sd[-_.]?2[-.](?:5|6)/i,
    maxReferenceImages: 30,
    maxVideos: 3,
    supportsAudioReference: true,
  },
  {
    test: /seedance[-_.]?2|sd[-_.]?2/i,
    maxReferenceImages: 9,
    maxVideos: 3,
    supportsAudioReference: true,
  },
  {
    test: /happywan|happy-wan|wan2\.[6-9]|wan[3-9]/i,
    maxReferenceImages: 9,
    maxVideos: 3,
    supportsAudioReference: true,
  },
  {
    test: /kling/i,
    maxReferenceImages: 2,
    maxVideos: 2,
    supportsAudioReference: true,
  },
  {
    test: /minimax[-_]?h3/i,
    maxReferenceImages: 9,
    maxVideos: 0,
    supportsAudioReference: false,
  },
  {
    test: /seedance[-_]?1|sora/i,
    maxReferenceImages: 2,
    maxVideos: 0,
    supportsAudioReference: false,
  },
];

/** 未命中的模型按通用矩阵：只放开图片与参考视频，音频参考保持保守。 */
const GENERIC_FAMILY: VideoCapabilityFamily = {
  test: /.*/,
  maxReferenceImages: 9,
  maxVideos: 3,
  supportsAudioReference: false,
};

/** Seedance 1.x 只认首尾帧，且不占多图额度。 */
function maxReferenceImagesFor(model: string, family: VideoCapabilityFamily) {
  if (/seedance[-_]?1|sora/i.test(model)) return /sora/i.test(model) ? 1 : 2;
  return family.maxReferenceImages;
}

/** 宿主可下发的能力覆盖，三级来源里最靠后的一级。 */
export type VideoCapabilityOverride = Partial<
  Pick<
    VideoCapabilityProfile,
    "maxReferenceImages" | "supportsSoundToggle" | "slots" | "modes"
  >
>;

function cloneSlots(slots: VideoInputSlot[], imageRefMax: number): VideoInputSlot[] {
  return slots.map((slot) =>
    slot.id === "image.refs"
      ? { ...slot, max: Math.max(1, imageRefMax) }
      : { ...slot },
  );
}

function buildModes(family: VideoCapabilityFamily, imageRefMax: number): VideoCapabilityMode[] {
  // 两张图即按首尾帧使用，与既有行为保持一致。
  const firstLastFrame = imageRefMax > 1;

  const modes: VideoCapabilityMode[] = [
    {
      value: "text-to-video",
      label: "文生视频",
      minImages: 0,
      maxImages: 0,
      slots: [],
    },
  ];

  if (imageRefMax >= 1) {
    modes.push({
      value: "image-to-video",
      label: firstLastFrame ? "首尾帧" : "首帧",
      minImages: 1,
      maxImages: Math.min(2, imageRefMax),
      supportsFirstLastFrame: firstLastFrame,
      slots: firstLastFrame ? ["image.first", "image.last"] : ["image.first"],
    });
  }

  if (imageRefMax > 2) {
    modes.push({
      value: "multi-image-reference",
      label: "参考图",
      minImages: 1,
      maxImages: imageRefMax,
      ...(family.supportsAudioReference
        ? { maxAudios: 1, supportsAudioReference: true }
        : {}),
      slots: ["image.refs", ...(family.supportsAudioReference ? ["audio.ref"] : [])],
    });
  }

  if (family.maxVideos > 0) {
    modes.push({
      value: "video-to-video",
      label: "参考生成",
      description: "用参考视频 / 图片 / 音频约束运动与主体。",
      minImages: 0,
      maxImages: imageRefMax,
      minVideos: 0,
      maxVideos: family.maxVideos,
      ...(family.supportsAudioReference
        ? { maxAudios: 1, supportsAudioReference: true }
        : {}),
      supportsVideoReference: true,
      slots: [
        "video.refs",
        "image.refs",
        ...(family.supportsAudioReference ? ["audio.ref"] : []),
      ],
    });
  }

  return modes;
}

/**
 * 解析某个视频模型的能力矩阵。
 * @param modelId 模型 id（渠道返回的原始 id）
 * @param protocol 渠道协议，用于判定有声开关等协议级能力
 * @param override 宿主下发的能力覆盖（设置页 / 服务端目录），优先级最高
 */
export function videoCapabilities(
  modelId?: string,
  protocol?: string,
  override?: VideoCapabilityOverride,
): VideoCapabilityProfile {
  const model = modelId?.trim() || "";
  const family = FAMILIES.find((item) => item.test.test(model)) ?? GENERIC_FAMILY;
  const textOnly = /仅文生|纯文生|(?:^|[-_ ])text[-_]?only(?:$|[-_ ])/i.test(model);
  const imageRefMax = textOnly ? 0 : maxReferenceImagesFor(model, family);
  const restricted = {
    ...family,
    maxVideos: textOnly || /no[-_ ]?video|不支持参考视频/i.test(model) ? 0 : family.maxVideos,
    supportsAudioReference: !textOnly && !/no[-_ ]?audio|不支持参考音频/i.test(model) && family.supportsAudioReference,
  };

  const profile: VideoCapabilityProfile = {
    model,
    protocol,
    maxReferenceImages: imageRefMax,
    supportsSoundToggle: protocol === "ark-video" && !/seedance-1/i.test(model),
    slots: cloneSlots(SLOT_TEMPLATES, imageRefMax).filter(slot => !textOnly && (slot.kind !== "video" || restricted.maxVideos > 0) && (slot.kind !== "audio" || restricted.supportsAudioReference)),
    modes: buildModes(restricted, imageRefMax),
  };

  if (!override) return profile;
  return {
    ...profile,
    ...override,
    slots: override.slots ?? profile.slots,
    modes: override.modes ?? profile.modes,
  };
}

/** 参考图上限的便捷读取，避免调用方每次解构整个 profile。 */
export function videoMaxReferenceImages(modelId?: string, protocol?: string): number {
  return videoCapabilities(modelId, protocol).maxReferenceImages;
}

/** 只关心图片模式的场景（聊天参数栏）：按参考图数量即可判定兼容。 */
export function videoImageModes(
  modelId?: string,
  protocol?: string,
): Array<{ value: VideoCapabilityModeValue; label: string; minImages: number; maxImages: number }> {
  return videoCapabilities(modelId, protocol)
    .modes.filter(
      (mode) =>
        mode.value === "text-to-video" ||
        mode.value === "image-to-video" ||
        mode.value === "multi-image-reference",
    )
    .map((mode) => ({
      value: mode.value,
      label: mode.label,
      minImages: mode.minImages ?? 0,
      maxImages: mode.maxImages ?? 0,
    }));
}

export function isVideoImageModeCompatible(
  mode: string,
  imageCount: number,
  modelId?: string,
  protocol?: string,
): boolean {
  const spec = videoImageModes(modelId, protocol).find((item) => item.value === mode);
  if (!spec) return false;
  return imageCount >= spec.minImages && imageCount <= spec.maxImages;
}

/** 按参考图数量推断图片模式；参考视频 / 音频存在时由调用方另判。 */
export function inferVideoImageMode(
  imageCount: number,
  modelId?: string,
  protocol?: string,
): VideoCapabilityModeValue {
  if (imageCount <= 0) return "text-to-video";
  if (imageCount <= 2 && isVideoImageModeCompatible("image-to-video", imageCount, modelId, protocol)) {
    return "image-to-video";
  }
  if (isVideoImageModeCompatible("multi-image-reference", imageCount, modelId, protocol)) {
    return "multi-image-reference";
  }
  return "image-to-video";
}

export type VideoModeInputCounts = {
  imageCount: number;
  videoCount: number;
  audioCount: number;
};

/** 判定兼容所需的最小字段集：VideoCapabilityMode 与宿主下发的模式配置都能直接传入。 */
export type VideoModeCompatibilityInput = {
  value: VideoCapabilityModeValue;
  minImages?: number;
  maxImages?: number;
  minVideos?: number;
  maxVideos?: number;
  maxAudios?: number;
  supportsFirstLastFrame?: boolean;
  supportsVideoReference?: boolean;
  supportsAudioReference?: boolean;
};

/** 模式是否声明了某类输入槽位。UI 显隐与参考点选都从这里派生。 */
export function videoModeHasInputKind(
  mode: Pick<VideoCapabilityMode, "slots"> | undefined,
  kind: VideoInputMediaKind,
): boolean {
  return Boolean(mode?.slots?.some((id) => id.startsWith(`${kind}.`)));
}

/**
 * 当前素材数量能不能撑起这个模式。
 * 图片走 fail-closed（模式没写范围就按 0 算）；音视频只有模式显式声明了能力才放行。
 */
export function isVideoCapabilityModeCompatible(
  mode: VideoModeCompatibilityInput,
  counts: VideoModeInputCounts,
): boolean {
  const { imageCount, videoCount, audioCount } = counts;

  if (mode.maxAudios !== undefined && audioCount > mode.maxAudios) return false;
  if (audioCount > 0 && !mode.supportsAudioReference) {
    return false;
  }

  if (mode.value === "multi-image-reference" && imageCount === 0) {
    return (
      mode.supportsAudioReference === true &&
      audioCount > 0 &&
      videoCount === 0
    );
  }

  const minImages = mode.minImages ?? 0;
  const maxImages = mode.maxImages ?? 0;
  if (imageCount < minImages || imageCount > maxImages) {
    return false;
  }

  if (
    mode.value === "image-to-video" &&
    imageCount === 2 &&
    !mode.supportsFirstLastFrame
  ) {
    return false;
  }

  const hasVideoCapability =
    mode.supportsVideoReference === true ||
    mode.minVideos !== undefined ||
    mode.maxVideos !== undefined;
  if (
    (!hasVideoCapability && videoCount !== 0) ||
    (mode.minVideos !== undefined && videoCount < mode.minVideos) ||
    (mode.maxVideos !== undefined && videoCount > mode.maxVideos)
  ) {
    return false;
  }

  if (mode.maxAudios !== undefined && audioCount > mode.maxAudios) {
    return false;
  }

  // 视频延长必须有参考视频，不能只靠图片或音频。
  if (mode.value === "video-extend" && videoCount < 1) {
    return false;
  }

  // 参考生（video-to-video）必须有至少一类参考素材。
  // Wan 3.0 的 minVideos=0 是为了允许「只连图 / 只连音频」，不是允许空画布纯 prompt。
  if (
    mode.value === "video-to-video" &&
    imageCount === 0 &&
    videoCount === 0 &&
    audioCount === 0
  ) {
    return false;
  }

  return true;
}

/**
 * 在当前连线兼容的模式里做选择：先保住用户 / 上次习惯，再按素材给默认值。
 * 两张图且没有视频、音频时默认首尾帧；有参考视频时默认参考生。
 */
export function pickCompatibleVideoCapabilityMode(
  modes: readonly VideoModeCompatibilityInput[],
  counts: VideoModeInputCounts,
  preferred?: string,
): VideoCapabilityModeValue | undefined {
  const compatible = modes.filter((mode) => isVideoCapabilityModeCompatible(mode, counts));
  if (!compatible.length) return undefined;
  if (preferred && compatible.some((mode) => mode.value === preferred)) {
    return preferred as VideoCapabilityModeValue;
  }
  if (counts.videoCount > 0) {
    const videoToVideo = compatible.find((mode) => mode.value === "video-to-video");
    if (videoToVideo) return videoToVideo.value;
  }
  if (
    counts.imageCount === 2 &&
    counts.videoCount === 0 &&
    counts.audioCount === 0
  ) {
    const imageToVideo = compatible.find((mode) => mode.value === "image-to-video");
    if (imageToVideo) return imageToVideo.value;
  }
  if (
    counts.imageCount === 0 &&
    counts.videoCount === 0 &&
    counts.audioCount === 0
  ) {
    const textToVideo = compatible.find((mode) => mode.value === "text-to-video");
    if (textToVideo) return textToVideo.value;
  }
  if (counts.imageCount === 1 && counts.videoCount === 0) {
    const imageToVideo = compatible.find((mode) => mode.value === "image-to-video");
    if (imageToVideo) return imageToVideo.value;
  }
  return compatible[0]?.value;
}
