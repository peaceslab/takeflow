import {
  videoCapabilities,
  isVideoCapabilityModeCompatible,
  type VideoModeInputCounts,
  type VideoCapabilityMode,
} from "./capabilities.js";
import {
  cleanLimits,
  inferLimits,
  billingLabels,
  type VideoLimits,
  type VideoRule,
} from "./limits.js";
import {
  genericVideoSpec,
  VIDEO_MODELS,
  type VideoResolution,
} from "./family.js";
import { token75 } from "./catalog.js";

export type VideoContext = {
  id: string;
  channel?: string;
  title?: string;
  protocol?: string;
  catalog?: VideoLimits;
  overrides?: VideoLimits;
};
export type SpecSource = "family" | "title" | "snapshot" | "catalog" | "manual";
export const sourceLabels = {
  family: "系列推测",
  title: "名称识别",
  snapshot: "内置目录",
  catalog: "渠道同步",
  manual: "手动设置",
};
export const confidence = {
  family: "低",
  title: "中",
  snapshot: "中",
  catalog: "高",
  manual: "用户指定",
};

export function resolveVideoSpec(context: VideoContext) {
  const id = context.id.trim() || VIDEO_MODELS[0].id;
  const base =
    VIDEO_MODELS.find((item) => item.id === id) ?? genericVideoSpec(id);
  const profile = videoCapabilities(
    id,
    context.protocol ??
      (context.channel === "dashscope" ? "dashscope-video" : undefined),
  );
  const limits: VideoLimits = {
    resolutions: base.resolutions,
    durations: base.durations,
    maxImages: profile.maxReferenceImages,
    maxVideos: Math.max(0, ...profile.modes.map((mode) => mode.maxVideos ?? 0)),
    maxAudios: Math.max(0, ...profile.modes.map((mode) => mode.maxAudios ?? 0)),
    sound: profile.supportsSoundToggle,
  };
  const dash =
    context.protocol === "dashscope-video" || context.channel === "dashscope";
  if (dash) {
    if (/t2v/i.test(id)) limits.maxImages = 0;
    if (/i2v/i.test(id))
      limits.maxImages = /wan2\.[7-9]|wan[3-9]/i.test(id) ? 2 : 1;
    if (/kf2v/i.test(id)) limits.maxImages = 2;
    limits.maxVideos = /r2v/i.test(id) ? 3 : 0;
    limits.maxAudios = 0;
    if (/wan2\.6-r2v/i.test(id)) {
      limits.maxImages = 5;
      limits.durations = Array.from({ length: 9 }, (_, i) => i + 2);
    }
  }
  const sources: Record<string, SpecSource> = {};
  for (const key of Object.keys(limits)) sources[key] = "family";
  function merge(input: unknown, source: SpecSource) {
    const next = cleanLimits(input);
    for (const key of Object.keys(next)) sources[key] = source;
    if (next.byResolution) {
      const combined = { ...limits.byResolution };
      for (const [size, rule] of Object.entries(next.byResolution)) {
        combined[size] = { ...combined[size], ...rule };
        for (const field of Object.keys(rule))
          sources[size + "." + field] = source;
      }
      next.byResolution = combined;
    }
    Object.assign(limits, next);
  }
  merge(inferLimits(id), "title");
  merge(inferLimits(context.title ?? ""), "title");
  if (context.channel === "token75" || context.protocol === "token75-video") {
    const key = Object.hasOwn(token75, id)
      ? id
      : Object.keys(token75).find((k) => k.toLowerCase() === id.toLowerCase());
    if (key) merge(token75[key], "snapshot");
  }
  merge(context.catalog, "catalog");
  merge(context.overrides, "manual");
  // Explicit negative SKU suffixes remain hard limits even with stale catalog or client settings.
  const denied = inferLimits(id);
  if (context.channel === "token75" || context.protocol === "token75-video") {
    if (
      denied.resolutions?.length === 1 &&
      (limits.resolutions?.length !== 1 ||
        limits.resolutions[0] !== denied.resolutions[0])
    ) {
      limits.resolutions = denied.resolutions;
      sources.resolutions = "title";
    }
    if (denied.durations?.length === 1) {
      limits.durations = denied.durations;
      sources.durations = "title";
      for (const rule of Object.values(limits.byResolution ?? {}))
        rule.durations = denied.durations;
    }
  }
  for (const key of ["maxImages", "maxVideos", "maxAudios"] as const) {
    if (denied[key] !== 0) continue;
    if (limits[key] !== 0) sources[key] = "title";
    limits[key] = 0;
    for (const [size, rule] of Object.entries(limits.byResolution ?? {})) {
      rule[key] = 0;
      sources[size + "." + key] = "title";
    }
  }
  const resolutions = limits.resolutions!.map(
    (value) =>
      base.resolutions.find(
        (size) => size.toLowerCase() === value.toLowerCase(),
      ) ?? (value as VideoResolution),
  );
  const durations = limits.durations!;
  const textResolutions = base.textResolutions?.filter((value) =>
    resolutions.includes(value),
  );
  const note = [
    resolutions.join(" / "),
    durationLabel(durations),
    limits.billing && billingLabels[limits.billing],
  ]
    .filter(Boolean)
    .join(" · ");
  const isResolutionLocked =
    resolutions.length === 1 &&
    (/(?:^|[-_.])(?:480|720|768|1080)p?|[24]k(?=[-_.]|$)/i.test(id) ||
      sources.resolutions === "title" ||
      sources.resolutions === "catalog" ||
      sources.resolutions === "snapshot");
  const omitDuration =
    limits.billing === "request" || /-fixed(?=-|$)/i.test(id);
  return {
    ...base,
    resolutions,
    durations,
    billing: limits.billing,
    limits,
    sources,
    profile,
    note: Object.values(sources).some((source) => source !== "family")
      ? note
      : base.note,
    textResolutions: textResolutions?.length ? textResolutions : undefined,
    defaultResolution: resolutions.includes(base.defaultResolution)
      ? base.defaultResolution
      : resolutions[0],
    defaultDuration: durations.includes(base.defaultDuration)
      ? base.defaultDuration
      : durations[0],
    isResolutionLocked,
    omitDuration,
  };
}
export type ResolvedVideoSpec = ReturnType<typeof resolveVideoSpec>;
export function durationLabel(list: number[]) {
  return (
    (list.length > 2 && list.at(-1)! - list[0] + 1 === list.length
      ? list[0] + "–" + list.at(-1)
      : list.join(" / ")) + " 秒"
  );
}
export function rulesFor(spec: ResolvedVideoSpec, resolution?: string) {
  const variant = Object.entries(spec.limits.byResolution ?? {}).find(
    ([key]) => key.toLowerCase() === resolution?.toLowerCase(),
  )?.[1];
  const rule: VideoRule = variant ?? {};
  return {
    durations: rule.durations ?? spec.durations,
    maxImages: rule.maxImages ?? spec.limits.maxImages!,
    maxVideos: rule.maxVideos ?? spec.limits.maxVideos!,
    maxAudios: rule.maxAudios ?? spec.limits.maxAudios!,
    sound: rule.sound ?? spec.limits.sound!,
  };
}
export function modesFor(
  spec: ResolvedVideoSpec,
  resolution?: string,
): VideoCapabilityMode[] {
  const rule = rulesFor(spec, resolution);
  const modes: VideoCapabilityMode[] = [];
  const dash = spec.profile.protocol === "dashscope-video";
  const needsFrame = dash && /(?:i2v|kf2v)/i.test(spec.id);
  const needsReference = dash && /r2v/i.test(spec.id);
  for (const original of spec.profile.modes) {
    if (needsFrame && original.value !== "image-to-video") continue;
    if (
      needsReference &&
      (original.value === "text-to-video" ||
        original.value === "image-to-video")
    )
      continue;
    if (original.value === "text-to-video") {
      modes.push(original);
      continue;
    }
    const mode = { ...original, slots: [...original.slots] };
    if (mode.value === "video-to-video" && !rule.maxVideos) continue;
    if (mode.value === "image-to-video") {
      if (!rule.maxImages) continue;
      if (dash && /kf2v/i.test(spec.id)) mode.minImages = 2;
      mode.maxImages = Math.min(2, rule.maxImages);
      if (rule.maxImages === 1) {
        mode.supportsFirstLastFrame = false;
        mode.label = "首帧";
        mode.slots = ["image.first"];
      }
    } else {
      if (
        !rule.maxImages &&
        mode.value === "multi-image-reference" &&
        !rule.maxAudios
      )
        continue;
      mode.maxImages = rule.maxImages;
      if (!rule.maxImages)
        mode.slots = mode.slots.filter((slot) => !slot.startsWith("image."));
      if (mode.supportsVideoReference) mode.maxVideos = rule.maxVideos;
      mode.supportsAudioReference = rule.maxAudios > 0;
      mode.maxAudios = rule.maxAudios;
      mode.slots = mode.slots.filter((slot) => !slot.startsWith("audio."));
      if (rule.maxAudios) mode.slots.push("audio.ref");
    }
    modes.push(mode);
  }
  if (rule.maxVideos && !modes.some((m) => m.supportsVideoReference)) {
    modes.push({
      value: "video-to-video",
      label: "参考生成",
      minImages: 0,
      maxImages: rule.maxImages,
      minVideos: 0,
      maxVideos: rule.maxVideos,
      maxAudios: rule.maxAudios,
      supportsAudioReference: !!rule.maxAudios,
      supportsVideoReference: true,
      slots: [
        "video.refs",
        ...(rule.maxImages ? ["image.refs"] : []),
        ...(rule.maxAudios ? ["audio.ref"] : []),
      ],
    });
  }
  return modes;
}

export function allowedResolutions(
  spec: ResolvedVideoSpec,
  counts: Partial<VideoModeInputCounts> = {},
) {
  return (
    (!counts.imageCount && spec.textResolutions) ||
    spec.resolutions
  ).filter((size) => {
    const rule = rulesFor(spec, size);
    return (
      (counts.imageCount ?? 0) <= rule.maxImages &&
      (counts.videoCount ?? 0) <= rule.maxVideos &&
      (counts.audioCount ?? 0) <= rule.maxAudios
    );
  });
}
export type VideoSelection = Partial<VideoModeInputCounts> & {
  resolution?: string;
  duration?: number;
  hasSound?: boolean;
  mode?: string;
};
export function videoConstraintError(
  spec: ResolvedVideoSpec,
  input: VideoSelection,
): string | undefined {
  const size = input.resolution ?? spec.defaultResolution;
  if (typeof size !== "string") return "分辨率格式错误";
  if (
    !spec.resolutions.some(
      (value) => value.toLowerCase() === size.toLowerCase(),
    )
  )
    return "该模型仅支持分辨率 " + spec.resolutions.join(" / ");
  const rule = rulesFor(spec, size);
  const counts = {
    imageCount: input.imageCount ?? 0,
    videoCount: input.videoCount ?? 0,
    audioCount: input.audioCount ?? 0,
  };
  if (
    spec.profile.protocol === "dashscope-video" &&
    /wan2\.6-r2v/i.test(spec.id) &&
    (counts.imageCount + counts.videoCount < 1 ||
      counts.imageCount + counts.videoCount > 5)
  )
    return "万相 2.6 参考生成需要 1–5 个参考素材";
  for (const [n, max, label] of [
    [counts.imageCount, rule.maxImages, "图片"],
    [counts.videoCount, rule.maxVideos, "视频"],
    [counts.audioCount, rule.maxAudios, "音频"],
  ] as const) {
    if (!Number.isInteger(n) || n < 0) return "素材数量无效";
    if (n > max)
      return max === 0
        ? "当前规格不支持参考" + label
        : "当前规格最多支持 " + max + " 个参考" + label;
  }
  if (
    !allowedResolutions(spec, counts).some(
      (v) => v.toLowerCase() === size.toLowerCase(),
    )
  )
    return "当前参考素材不支持该分辨率";
  if (
    !spec.omitDuration &&
    input.duration != null &&
    !rule.durations.includes(input.duration)
  )
    return "当前规格支持的时长为 " + durationLabel(rule.durations);
  if (
    input.hasSound &&
    !rule.sound &&
    (spec.sources.sound !== "family" ||
      Object.keys(spec.sources).some(
        (field) => field.toLowerCase() === size.toLowerCase() + ".sound",
      ))
  )
    return "当前规格不支持生成声音";
  if (
    !modesFor(spec, size).some(
      (mode) =>
        (!input.mode || mode.value === input.mode) &&
        isVideoCapabilityModeCompatible(mode, counts),
    )
  )
    return "当前参考素材和所选生成模式不匹配";
}

// Only return candidate facts. No provider calls, no automatic retries or raw error persistence.
export function suggestVideoLimits(message: string): VideoLimits | undefined {
  if (
    !message ||
    message.length > 2048 ||
    /timeout|timed out|network|quota|balance|billing|token|auth|forbidden|rate limit|超时|余额|限流|鉴权|审核|\b(?:401|403|429|5\d\d)\b/i.test(
      message,
    )
  )
    return;
  const match =
    /(?:only supports?|only accepts?|must be|仅支持|只支持|必须为)\s*(?:resolution|duration|分辨率|时长)?\s*[:：=]?\s*((?:480p|720p|768p|1080p|2k|4k|\d{1,3}\s*(?:seconds?|s|秒)))\s*[.。!！]?$/i.exec(
      message.trim(),
    );
  if (!match) return;
  const value = match[1].replace(/seconds?/i, "s").replace(/\s/g, "");
  const result = inferLimits(value);
  return Object.keys(result).length ? result : undefined;
}
