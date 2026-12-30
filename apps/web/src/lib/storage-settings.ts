import { persistedSetting } from "./persisted-setting";

const LEGACY_STORAGE_KEY = "takeflow.storage";
export const STORAGE_CHANGED_EVENT = "takeflow-storage-changed";

/** 媒体文件落在哪里：浏览器本地，还是自建对象存储。 */
export type StorageBackendKind = "local" | "s3";

/**
 * S3 兼容后端的连接参数。同一套字段覆盖阿里云 OSS、Cloudflare R2、MinIO、
 * 腾讯 COS、Backblaze B2 等服务；密钥只留在本机浏览器，不写入画布文档。
 */
export type S3StorageSettings = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** STS 临时凭证需要，普通长期密钥留空。 */
  sessionToken: string;
  /** MinIO、自建网关走 path-style；S3 / R2 关闭。 */
  forcePathStyle: boolean;
  /** 绑定自定义域名 / CDN 时填，私有桶留空。 */
  publicBaseUrl: string;
  /** 对象键前缀，便于同一个桶里隔离。 */
  prefix: string;
};

export type StorageSettings = {
  backend: StorageBackendKind;
  s3: S3StorageSettings;
  /** 生成缓存软阈值（占配额比例），超过后提示清理。 */
  softLimitRatio: number;
};

export const DEFAULT_STORAGE_SETTINGS: StorageSettings = {
  backend: "local",
  s3: {
    endpoint: "",
    region: "auto",
    bucket: "",
    accessKeyId: "",
    secretAccessKey: "",
    sessionToken: "",
    forcePathStyle: false,
    publicBaseUrl: "",
    prefix: "",
  },
  softLimitRatio: 0.8,
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeS3(raw: unknown): S3StorageSettings {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    endpoint: text(source.endpoint),
    region: text(source.region) || DEFAULT_STORAGE_SETTINGS.s3.region,
    bucket: text(source.bucket),
    accessKeyId: text(source.accessKeyId),
    secretAccessKey: typeof source.secretAccessKey === "string" ? source.secretAccessKey : "",
    sessionToken: typeof source.sessionToken === "string" ? source.sessionToken : "",
    forcePathStyle: source.forcePathStyle === true,
    publicBaseUrl: text(source.publicBaseUrl).replace(/\/+$/, ""),
    prefix: text(source.prefix).replace(/^\/+|\/+$/g, ""),
  };
}

export function normalizeStorageSettings(raw: unknown): StorageSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_STORAGE_SETTINGS;
  const source = raw as Partial<StorageSettings>;
  const ratio = Number(source.softLimitRatio);
  return {
    backend: source.backend === "s3" ? "s3" : "local",
    s3: normalizeS3(source.s3),
    softLimitRatio: Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : DEFAULT_STORAGE_SETTINGS.softLimitRatio,
  };
}

const storageSettings = persistedSetting({
  key: "storage",
  legacyKey: LEGACY_STORAGE_KEY,
  changedEvent: STORAGE_CHANGED_EVENT,
  normalize: normalizeStorageSettings,
});

export const hydrateStorageSettings = storageSettings.hydrate;

export function loadStorageSettings(): StorageSettings {
  return storageSettings.get();
}

export function saveStorageSettings(next: StorageSettings) {
  return storageSettings.set(next);
}

/** S3 后端是否填全了必填项；本地后端始终可用。 */
export function storageBackendReady(settings: StorageSettings = loadStorageSettings()): boolean {
  if (settings.backend !== "s3") return true;
  const s3 = settings.s3;
  return Boolean(
    s3.endpoint && s3.bucket && s3.accessKeyId && s3.secretAccessKey && s3.region,
  );
}
