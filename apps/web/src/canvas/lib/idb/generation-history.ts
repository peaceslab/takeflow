/**
 * 生成历史：每次模型出图 / 出视频成功后，把结果连同提示词和参数记进本地资产表，
 * 画布的「生成历史」和首页「资产」都从这里读。
 */
import { openDb, requestOf, txDone, browserFlowStore, GENERATED_ORIGIN } from "./browser-flow-store";
import { currentStorage, storeBlobToS3 } from "@canvas/lib/api/storage-backend";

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

/** 上游地址可能过期，优先写入对象存储，失败则保留本地副本用于重试。 */
export async function keepLocally(url: string, fileName: string, fallbackType: string): Promise<StoredMedia> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("下载失败");
    const blob = await response.blob();
    if (url.startsWith(LOCAL_FILE_PREFIX)) return { url, blob };
    const type = blob.type || fallbackType;
    let failed = false;
    try {
      const settings = await currentStorage();
      const remoteUrl = await storeBlobToS3(fileName, type, blob, settings);
      if (remoteUrl) {
        const stored = settings.s3.publicBaseUrl ? remoteUrl : await browserFlowStore.storePrivatePointer(fileName, type, remoteUrl);
        return { url: stored, blob };
      }
      failed = settings.backend === "s3";
    } catch {
      failed = true;
    }
    const file = await browserFlowStore.reserveFile(fileName, type);
    const token = file.publicUrl.slice(LOCAL_FILE_PREFIX.length);
    const db = await openDb();
    const tx = db.transaction(["blobs", "meta"], "readwrite");
    tx.objectStore("blobs").put(blob, token);
    if (failed) tx.objectStore("meta").put({ token, fileName, type }, "retry:" + token);
    await txDone(tx);
    if (failed) warn("对象存储上传失败，已保存到本机。可在设置的存储页重试。");
    return { url: file.publicUrl, blob };
  } catch {
    warn("生成文件未能保存，请在临时链接失效前下载。");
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

function warn(message: string) {
  window.dispatchEvent(new CustomEvent("takeflow:storage-warning", { detail: message }));
}

export async function pendingUploads() {
  const db = await openDb();
  const keys = await requestOf(db.transaction("meta").objectStore("meta").getAllKeys());
  return keys.filter(key => String(key).startsWith("retry:"));
}

export async function retryUploads() {
  const db = await openDb();
  const settings = await currentStorage();
  for (const key of await pendingUploads()) {
    const item = await requestOf(db.transaction("meta").objectStore("meta").get(key));
    if (!item) continue;
    const blob = await requestOf(db.transaction("blobs").objectStore("blobs").get(item.token));
    if (!(blob instanceof Blob)) continue;
    const s3Url = await storeBlobToS3(item.fileName, item.type, blob, settings);
    if (!s3Url) throw new Error("请先保存有效的对象存储配置");
    const tx = db.transaction(["meta", "blobs"], "readwrite");
    const meta = tx.objectStore("meta");
    if (await requestOf(meta.get(key))) {
      tx.objectStore("blobs").put({ s3Url }, item.token);
      meta.delete(key);
    }
    await txDone(tx);
  }
}
