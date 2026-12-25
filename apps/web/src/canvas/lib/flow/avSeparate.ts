import { canvasText, type CanvasToolsT } from "@canvas/lib/flow/canvasToolsI18n";
import { NODE_DEFAULT_HEIGHT, NODE_DEFAULT_WIDTH } from "@canvas/lib/flow/constants";

export const AV_SEPARATE_AUDIO_SUFFIX = "_音轨" as const;
export const AV_SEPARATE_SILENT_VIDEO_SUFFIX = "_无声" as const;
export const AV_SEPARATE_AUDIO_NODE_TYPE = "processedAudioNode" as const;
export const AV_SEPARATE_SILENT_VIDEO_NODE_TYPE = "processedVideoNode" as const;

const NODE_GAP_X = 120;
const NODE_GAP_Y = 40;

export function buildAvSeparateNodeNames(sourceDisplayName: string, t?: CanvasToolsT) {
  const base = sourceDisplayName.trim() || canvasText(t, "names.video", "视频");
  const silentSuffix = t
    ? canvasText(t, "av.silentSuffix", AV_SEPARATE_SILENT_VIDEO_SUFFIX)
    : AV_SEPARATE_SILENT_VIDEO_SUFFIX;
  const audioSuffix = t
    ? canvasText(t, "av.audioSuffix", AV_SEPARATE_AUDIO_SUFFIX)
    : AV_SEPARATE_AUDIO_SUFFIX;
  return {
    silentVideoName: `${base}${silentSuffix}`,
    audioName: `${base}${audioSuffix}`,
  };
}

/**
 * 有 `result` 时直接建成 completed 节点：结果节点在上传成功后才创建，
 * 避免刷新/关页留下无 task_id 的永久 pending 幽灵节点。
 */
export function createAvSeparateSilentVideoNodeData(
  name: string,
  result?: string,
) {
  if (result) return { name, status: "completed" as const, result };
  return { name, status: "pending" as const };
}

export function createAvSeparateAudioNodeData(name: string, result?: string) {
  if (result) return { name, status: "completed" as const, result };
  return { name, status: "pending" as const };
}

export function resolveAvSeparateResultPositions(source: {
  x: number;
  y: number;
  width: number;
  height: number;
}) {
  const width = source.width > 0 ? source.width : NODE_DEFAULT_WIDTH;
  const height = source.height > 0 ? source.height : NODE_DEFAULT_HEIGHT;
  const x = source.x + width + NODE_GAP_X;
  return {
    silent: { x, y: source.y },
    audio: { x, y: source.y + height + NODE_GAP_Y },
  };
}

export function planAvSeparateSettledResults(input: {
  silentOk: boolean;
  audioOk: boolean;
  hadAudioTrack: boolean;
  t?: CanvasToolsT;
}): {
  createSilent: boolean;
  createAudio: boolean;
  toastKind:
    | "success"
    | "audio_only_ok"
    | "silent_only_ok"
    | "no_audio_silent_ok"
    | "all_failed";
  toastMessage: string;
} {
  const createSilent = input.silentOk;
  const createAudio = input.audioOk;
  if (!createSilent && !createAudio) {
    return {
      createSilent: false,
      createAudio: false,
      toastKind: "all_failed",
      toastMessage: canvasText(input.t, "av.bothFailed", "未能分离：音轨与无声视频导出均失败"),
    };
  }
  if (createSilent && createAudio) {
    return {
      createSilent: true,
      createAudio: true,
      toastKind: "success",
      toastMessage: canvasText(input.t, "av.bothOk", "已创建无声视频与音频结果节点"),
    };
  }
  if (createSilent && !createAudio) {
    if (!input.hadAudioTrack) {
      return {
        createSilent: true,
        createAudio: false,
        toastKind: "no_audio_silent_ok",
        toastMessage: canvasText(input.t, "av.noAudioSilent", "当前视频无音轨，已仅导出无声视频"),
      };
    }
    return {
      createSilent: true,
      createAudio: false,
      toastKind: "silent_only_ok",
      toastMessage: canvasText(input.t, "av.audioMissingSilent", "未提取到音轨；已仅导出无声视频"),
    };
  }
  return {
    createSilent: false,
    createAudio: true,
    toastKind: "audio_only_ok",
    toastMessage: canvasText(input.t, "av.silentFailedAudioOk", "无声视频导出失败；已仅创建音轨结果节点"),
  };
}

export const AV_SEPARATE_NO_AUDIO_HINT = "当前视频无音轨，无法分离";

/** 工具栏入口显隐：有主视频 URL、单选、非只读、且当前未在分离中。 */
export function resolveCanAvSeparate(input: {
  isReadOnly?: boolean;
  selectedSingle: boolean;
  hasPrimaryVideoUrl: boolean;
  isSeparating: boolean;
}): boolean {
  return (
    !input.isReadOnly &&
    input.selectedSingle &&
    input.hasPrimaryVideoUrl &&
    !input.isSeparating
  );
}

/**
 * 无音轨时仍展示入口但禁用，避免工具栏跳动。
 * `hasAudioTrack === null` 表示尚未探测或探测失败，保持可点（失败时点击路径会再校验）。
 */
export function resolveAvSeparateDisabled(input: {
  isSeparating: boolean;
  hasAudioTrack: boolean | null;
}): boolean {
  return input.isSeparating || input.hasAudioTrack === false;
}

export function resolveAvSeparateDisableHint(
  hasAudioTrack: boolean | null,
  t?: CanvasToolsT,
): string | undefined {
  return hasAudioTrack === false
    ? canvasText(t, "av.noAudio", AV_SEPARATE_NO_AUDIO_HINT)
    : undefined;
}

/**
 * 上传/建节点阶段可能只成功一侧：已完成的一侧必须保留，toast 需如实反映实际产出。
 */
export function resolveAvSeparateOutcomeToast(input: {
  plan: { createSilent: boolean; createAudio: boolean; toastMessage: string };
  silentCreated: boolean;
  audioCreated: boolean;
  t?: CanvasToolsT;
}): { level: "success" | "warning" | "error"; message: string } {
  const { plan, silentCreated, audioCreated } = input;
  if (!silentCreated && !audioCreated) {
    return {
      level: "error",
      message: canvasText(input.t, "av.uploadFailed", "未能分离：结果上传失败，请稍后重试"),
    };
  }
  if (
    silentCreated === plan.createSilent &&
    audioCreated === plan.createAudio
  ) {
    return { level: "success", message: plan.toastMessage };
  }
  if (plan.createSilent && !silentCreated) {
    return {
      level: "warning",
      message: canvasText(input.t, "av.silentUploadFailed", "无声视频上传失败；已仅创建音轨结果节点"),
    };
  }
  return {
    level: "warning",
    message: canvasText(input.t, "av.audioUploadFailed", "音轨上传失败；已仅创建无声视频节点"),
  };
}
