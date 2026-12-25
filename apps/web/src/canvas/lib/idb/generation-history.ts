/**
 * 生成历史：每次模型出图 / 出视频成功后，把结果连同提示词和参数记进本地资产表，
 * 画布的「生成历史」和首页「资产」都从这里读。
 */
import { browserFlowStore, GENERATED_ORIGIN } from "./browser-flow-store";

export type GenerationKind = "image" | "video" | "audio";

export type GenerationParams = {
  count?: number;
  quality?: string;
  duration?: number;
  hasSound?: boolean;
  referenceCount?: number;
  /** 出自哪里：画布节点或首页创作。 */
  source?: "canvas" | "create";
};

export type GenerationRecord = {
  kind: GenerationKind;
  prompt: string;
  /** 节点里的模型选择值（渠道::模型），拖回画布时原样还给节点。 */
  provider?: string;
  modelName?: string;
  projectId?: string;
  nodeId?: string;
  mode?: string;
  aspectRatio?: string;
  resolution?: string;
  slashPresetId?: string;
  params?: GenerationParams;
};

export type StoredMedia = { url: string; blob: Blob | null };

const LOCAL_FILE_PREFIX = "/api/canvas/local-files/";

const SOURCE_NODE_TYPE: Record<GenerationKind, string> = {
  image: "imageNode",
  video: "videoNode",
  audio: "audioNode",
};

const DEFAULT_MIME: Record<GenerationKind, string> = {
  image: "image/png",
  video: "video/mp4",
  audio: "audio/mpeg",
};

const EXTENSION: Record<GenerationKind, string> = {
  image: "png",
  video: "mp4",
  audio: "mp3",
};

/** 上游给的链接大多一两天就过期，尽量把结果存进本地；跨域读不到时保留原链接。 */
export async function keepLocally(url: string, fileName: string, fallbackType: string): Promise<StoredMedia> {
  try {
    const response = await fetch(url);
    if (!response.ok) return { url, blob: null };
    const blob = await response.blob();
    if (url.startsWith(LOCAL_FILE_PREFIX)) return { url, blob };
    const type = blob.type || fallbackType;
    const file = await browserFlowStore.reserveFile(fileName, type);
    const token = file.publicUrl.split("/").pop() || "";
    const wrote = await browserFlowStore.writeReservedFile(token, await blob.arrayBuffer(), type);
    return { url: wrote ? file.publicUrl : url, blob };
  } catch {
    return { url, blob: null };
  }
}

export function storeGeneratedMedia(kind: GenerationKind, urls: string[], namePrefix: string) {
  return Promise.all(
    urls.map((url, index) =>
      keepLocally(url, `${namePrefix}-${index}.${EXTENSION[kind]}`, DEFAULT_MIME[kind]),
    ),
  );
}

async function imageSize(blob: Blob | null) {
  if (!blob || typeof createImageBitmap !== "function") return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** 写入失败只影响历史，不影响这次生成，所以吞掉错误。 */
export async function recordGeneration(record: GenerationRecord, media: StoredMedia[]) {
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  for (const [index, item] of media.entries()) {
    try {
      const size = record.kind === "image" ? await imageSize(item.blob) : null;
      await browserFlowStore.createAsset({
        fileName: `${record.kind}-${stamp}-${index + 1}.${EXTENSION[record.kind]}`,
        ossUrl: item.url,
        fileSize: item.blob?.size ?? 0,
        projectId: record.projectId,
        metadata: {
          origin: GENERATED_ORIGIN,
          fileType: record.kind,
          width: size?.width,
          height: size?.height,
          sourceNodeType: SOURCE_NODE_TYPE[record.kind],
          prompt: record.prompt,
          slashPresetId: record.slashPresetId,
          provider: record.provider,
          modelName: record.modelName,
          nodeId: record.nodeId,
          generationMode: record.mode,
          aspectRatio: record.aspectRatio,
          resolution: record.resolution,
          generationParams: record.params,
        },
      });
    } catch (error) {
      console.warn("生成历史写入失败", error);
    }
  }
}
