import { clampImageParams, DEFAULT_IMAGE_PARAMS, type ImageGenParams } from "./image-models";
import { persistedSetting } from "./persisted-setting";
import { clampVideoParams, DEFAULT_VIDEO_PARAMS, type VideoGenParams } from "./video-models";

export const GENERATE_IMAGE_TOOL_ID = "generate_image";
export const GENERATE_VIDEO_TOOL_ID = "generate_video";
export const TOOLS_CHANGED_EVENT = "takeflow-tools-changed";

const LEGACY_STORAGE_KEY = "takeflow.tools";

export type GenerateImageToolSettings = {
  params: ImageGenParams;
};

export type GenerateVideoToolSettings = {
  params: VideoGenParams;
};

export type ToolSettingsState = {
  generate_image: GenerateImageToolSettings;
  generate_video: GenerateVideoToolSettings;
};

export const DEFAULT_TOOL_SETTINGS: ToolSettingsState = {
  generate_image: { params: DEFAULT_IMAGE_PARAMS },
  generate_video: { params: DEFAULT_VIDEO_PARAMS },
};

function normalizeToolSettings(raw: unknown): ToolSettingsState {
  if (!raw || typeof raw !== "object") return DEFAULT_TOOL_SETTINGS;
  const parsed = raw as Partial<ToolSettingsState>;
  return {
    generate_image: {
      params: clampImageParams(parsed.generate_image?.params || DEFAULT_IMAGE_PARAMS),
    },
    generate_video: {
      params: clampVideoParams(parsed.generate_video?.params || DEFAULT_VIDEO_PARAMS),
    },
  };
}

const toolSettings = persistedSetting({
  key: "tools",
  legacyKey: LEGACY_STORAGE_KEY,
  changedEvent: TOOLS_CHANGED_EVENT,
  normalize: normalizeToolSettings,
});

export const hydrateToolSettings = toolSettings.hydrate;

export function loadToolSettings(): ToolSettingsState {
  return toolSettings.get();
}

export function saveToolSettings(next: ToolSettingsState) {
  toolSettings.set(next);
}

export function loadGenerateImageParams(): ImageGenParams {
  return loadToolSettings().generate_image.params;
}

export function patchGenerateImageTool(patch: Partial<ImageGenParams>) {
  const current = loadToolSettings();
  const next: ToolSettingsState = {
    ...current,
    generate_image: {
      params: clampImageParams({ ...current.generate_image.params, ...patch }),
    },
  };
  saveToolSettings(next);
  return next.generate_image;
}

export function loadGenerateVideoParams(): VideoGenParams {
  return loadToolSettings().generate_video.params;
}

export function patchGenerateVideoTool(patch: Partial<VideoGenParams>) {
  const current = loadToolSettings();
  const next: ToolSettingsState = {
    ...current,
    generate_video: {
      params: clampVideoParams({ ...current.generate_video.params, ...patch }),
    },
  };
  saveToolSettings(next);
  return next.generate_video;
}
