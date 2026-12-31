/**
 * 存储后端解析：把「存储」设置翻译成实际的读写动作。
 *
 * 本地后端沿用浏览器 IndexedDB 与 `/api/canvas/local-files/*` 链路；
 * S3 兼容后端复用 `@takeflow/react/storage` 的自写 SigV4，直传对象存储。
 * 这里只做编排，签名与协议细节都在 SDK 里。
 */
import { readSetting } from "@/lib/db";
import {
  createS3StorageAdapter,
  presignS3Url,
  s3ObjectUrl,
  type S3StorageConfig,
} from "@takeflow/react/storage";
import {
  hydrateStorageSettings,
  normalizeStorageSettings,
  loadStorageSettings,
  storageBackendReady,
  type StorageSettings,
} from "@/lib/storage-settings";

/** 本地上传票据里的路径前缀；与 browser-flow-store 保持一致。 */
const LOCAL_FILE_PREFIX = "/api/canvas/local-files/";

export type StorageUploadTicket = {
  url: string;
  method: string;
  headers: Record<string, string>;
  filePath: string;
  publicUrl: string;
};

/** 设置合法时返回 SDK 需要的连接参数；否则返回 null（回落到本地后端）。 */
export function buildS3Config(settings: StorageSettings = loadStorageSettings()): S3StorageConfig | null {
  if (settings.backend !== "s3" || !storageBackendReady(settings)) return null;
  const s3 = settings.s3;
  return {
    endpoint: s3.endpoint,
    region: s3.region,
    bucket: s3.bucket,
    accessKeyId: s3.accessKeyId,
    secretAccessKey: s3.secretAccessKey,
    sessionToken: s3.sessionToken || undefined,
    forcePathStyle: s3.forcePathStyle,
    publicBaseUrl: s3.publicBaseUrl || undefined,
  };
}

function extensionOf(fileName: string): string {
  const ext = (fileName.split(".").pop() || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 8);
  return ext || "bin";
}

/** 生成对象键，带用户配置的前缀。 */
export function newObjectKey(settings: StorageSettings, fileName: string): string {
  const name = `${crypto.randomUUID()}.${extensionOf(fileName)}`;
  const prefix = settings.s3.prefix;
  return prefix ? `${prefix}/${name}` : name;
}

/** 对象地址根：绑了 CDN / 自定义域名就用它，否则按 path-style 与否拼出对象存储地址。 */
export function s3StorageRoot(settings: StorageSettings): string {
  const s3 = settings.s3;
  if (s3.publicBaseUrl) return s3.publicBaseUrl;
  const base = new URL(s3.endpoint);
  return s3.forcePathStyle
    ? `${base.protocol}//${base.host}/${s3.bucket}`
    : `${base.protocol}//${s3.bucket}.${base.host}`;
}

/** 预签名直传票据；非 S3 后端返回 null，调用方走本地的 `/local-files/reserve`。 */
export async function s3UploadTicket(
  fileName: string,
  contentType: string,
  settings?: StorageSettings,
): Promise<StorageUploadTicket | null> {
  settings ??= await currentStorage();
  const config = buildS3Config(settings);
  if (!config) return null;
  const key = newObjectKey(settings, fileName);
  return {
    url: await presignS3Url(config, { method: "PUT", key, expiresIn: 3600 }),
    method: "PUT",
    headers: { "Content-Type": contentType || "application/octet-stream" },
    filePath: key,
    publicUrl: s3ObjectUrl(config, key),
  };
}

/** 直接把 Blob 写进对象存储，返回记录用的对象地址；非 S3 后端返回 null。 */
export async function storeBlobToS3(
  fileName: string,
  contentType: string,
  blob: Blob,
  settings?: StorageSettings,
): Promise<string | null> {
  settings ??= await currentStorage();
  const config = buildS3Config(settings);
  if (!config) return null;
  const key = newObjectKey(settings, fileName);
  await createS3StorageAdapter(config).put(key, blob, { contentType });
  return s3ObjectUrl(config, key);
}

/**
 * 把记录里的对象地址转成当前可访问地址。
 * 绑定了公开域名时原样返回；私有桶按需现签 GET。不是本后端地址时返回 null。
 */
export async function readableS3Url(
  storedUrl: string,
  settings?: StorageSettings,
): Promise<string | null> {
  settings ??= await currentStorage();
  const config = buildS3Config(settings);
  if (!config || !storedUrl) return null;
  if (config.publicBaseUrl && storedUrl.startsWith(config.publicBaseUrl + "/")) return storedUrl;
  const root = s3StorageRoot(settings);
  if (!storedUrl.startsWith(root + "/")) return null;
  const key = decodeURIComponent(storedUrl.slice(root.length + 1));
  if (!key) return null;
  if (config.publicBaseUrl) return s3ObjectUrl(config, key);
  return presignS3Url(config, { method: "GET", key, expiresIn: 3600 });
}

/** 本地对象地址里的 token；不是本地地址时返回 null。 */
export function localTokenFromUrl(url: string): string | null {
  if (!url.startsWith(LOCAL_FILE_PREFIX)) return null;
  const token = url.slice(LOCAL_FILE_PREFIX.length).split(/[?#]/)[0];
  return token || null;
}

export async function currentStorage() {
  await hydrateStorageSettings();
  return loadStorageSettings();
}

// Workers have no window, so read the persisted configuration on every request.
export async function readPrivateObject(url: string, range?: string | null) {
  const settings = normalizeStorageSettings(await readSetting("storage"));
  const signed = await readableS3Url(url, settings);
  if (!signed) throw new Error("请恢复此素材的对象存储配置");
  const response = await fetch(signed, {
    headers: range ? { Range: range } : {},
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("私有素材读取失败");
  return response;
}

// A URL-only provider cannot dereference an IndexedDB, blob or data URL.
export async function videoReferenceUrl(url:string,protocol:string){
 const remote=/^https?:\/\//i.test(url) && !url.startsWith(window.location.origin+"/");
 if(remote)return new URL(url).search ? url : await readableS3Url(url)??url;
 const needsUrl=protocol==="token75-video" || protocol==="dashscope-video" || (protocol==="openrouter-video" && !url.startsWith("data:image/"));
 if(!needsUrl)return url;
 const settings=await currentStorage();
 if(!buildS3Config(settings))throw Error("此渠道要求可访问的素材链接，请在设置中配置对象存储或使用公网素材。未提交任务。");
 if(!/^(?:data:|blob:|\/(?!\/))/.test(url)&&!url.startsWith(window.location.origin+"/"))throw Error("无法读取参考素材");
 const response=await fetch(url);
 if(!response.ok)throw Error("读取参考素材失败");
 const blob=await response.blob();
 const extension=blob.type.split("/")[1]?.replace(/[^a-z0-9]/gi,"")||"bin";
 const stored=await storeBlobToS3("reference."+extension,blob.type,blob,settings);
 const signed=stored && await readableS3Url(stored,settings);
 if(!signed)throw Error("参考素材上传失败，未提交任务");
 return signed;
}
