/**
 * S3 兼容对象存储适配器：自写 AWS Signature V4，不引入 aws-sdk。
 *
 * 一套适配器覆盖 AWS S3、阿里云 OSS、Cloudflare R2、MinIO、腾讯 COS、Backblaze B2
 * 等所有说 S3 协议的后端，避免绑定单一厂商。依赖浏览器 / Node 的 WebCrypto。
 *
 * 本文件是纯函数 + 纯实现，不引用任何应用侧模块，宿主接入方可直接复用。
 */

import type {
  StorageAdapter,
  StorageCapabilities,
  StorageEntry,
} from "./contracts.js";

/** S3 兼容存储的连接参数。密钥留存在宿主侧，不写入文档。 */
export type S3StorageConfig = {
  /** 服务地址，例如 https://s3.us-east-1.amazonaws.com 或 https://<account>.r2.cloudflarestorage.com。 */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** STS 临时凭证会带上，普通长期密钥留空。 */
  sessionToken?: string;
  /** true 走 path-style（MinIO、自建网关），false 走 virtual-hosted（S3、R2）。 */
  forcePathStyle?: boolean;
  /** 公共读取前缀（自定义域名 / CDN）。私有桶留空，读取时改用签名 URL。 */
  publicBaseUrl?: string;
  /** 对象键前缀，便于同一桶里做隔离。 */
  prefix?: string;
  /** 签名服务名；默认按 endpoint 推断：阿里云 OSS 用 oss，其余用 s3。 */
  service?: string;
  /** 覆盖 fetch，便于测试注入。 */
  fetch?: typeof fetch;
  /** 覆盖时间源，便于测试签名的确定性。 */
  now?: () => Date;
};

type ResolvedS3Config = {
  host: string;
  origin: string;
  basePath: string;
  region: string;
  service: string;
  prefix: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  publicBaseUrl?: string;
  request: typeof fetch;
  clock: () => Date;
};

const UNRESERVED = /[A-Za-z0-9\-_.~]/;

/** 显式绑定到 ArrayBuffer，满足 WebCrypto 的 BufferSource 约束。 */
type Bytes = Uint8Array<ArrayBuffer>;

function utf8(value: string): Bytes {
  return new Uint8Array(new TextEncoder().encode(value));
}

/** AWS 规范的 URI 编码：只放行 unreserved，其余按 UTF-8 逐字节 %XX。 */
export function awsUriEncode(value: string, encodeSlash = true): string {
  let out = "";
  for (const char of value) {
    if (UNRESERVED.test(char)) out += char;
    else if (char === "/" && !encodeSlash) out += char;
    else
      for (const byte of utf8(char))
        out += "%" + byte.toString(16).toUpperCase().padStart(2, "0");
  }
  return out;
}

function encodeKeyPath(key: string): string {
  return key
    .split("/")
    .map((segment) => awsUriEncode(segment))
    .join("/");
}

function hex(bytes: Bytes): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

async function sha256Hex(input: string | ArrayBuffer | Bytes): Promise<string> {
  const bytes: Bytes =
    typeof input === "string"
      ? utf8(input)
      : input instanceof Uint8Array
        ? new Uint8Array(input)
        : new Uint8Array(input);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

async function hmac(key: Bytes, data: string): Promise<Bytes> {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, utf8(data)));
}

/** 生成 AWS V4 派生签名密钥。 */
async function signingKey(
  secret: string,
  dateStamp: string,
  region: string,
  service: string,
): Promise<Bytes> {
  const date = await hmac(utf8("AWS4" + secret), dateStamp);
  const regionKey = await hmac(date, region);
  const serviceKey = await hmac(regionKey, service);
  return hmac(serviceKey, "aws4_request");
}

/** Date → `YYYYMMDDTHHMMSSZ`（UTC）。 */
function amzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, "");
}

/** 规范查询串：编码后按 key、value 排序。 */
function canonicalQuery(pairs: Array<[string, string]>): string {
  return pairs
    .map(([k, v]) => [awsUriEncode(k), awsUriEncode(v)] as const)
    .sort((a, b) =>
      a[0] < b[0]
        ? -1
        : a[0] > b[0]
          ? 1
          : a[1] < b[1]
            ? -1
            : a[1] > b[1]
              ? 1
              : 0,
    )
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

export type AwsV4SignInput = {
  method: string;
  /** 已编码的路径，例如 `/bucket/key.txt`。 */
  canonicalUri: string;
  /** 已编码并排序的查询串，不含前导 `?`。 */
  canonicalQuery?: string;
  headers: Record<string, string>;
  payloadHash: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  service: string;
  amzDate: string;
};

export type AwsV4Signature = {
  authorization: string;
  signedHeaders: string;
  signature: string;
};

/**
 * 计算 ==AWS4-HMAC-SHA256== 请求签名（header 授权）。
 * 抽出为纯函数，方便用 AWS 官方向量做单元测试。
 */
export async function signAwsV4(
  input: AwsV4SignInput,
): Promise<AwsV4Signature> {
  const dateStamp = input.amzDate.slice(0, 8);
  const entries = Object.entries(input.headers)
    .map(
      ([name, value]) =>
        [
          name.toLowerCase(),
          String(value).trim().replace(/\s+/g, " "),
        ] as const,
    )
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const signedHeaders = entries.map(([name]) => name).join(";");
  const canonicalHeaders = entries
    .map(([name, value]) => `${name}:${value}\n`)
    .join("");
  const canonicalRequest = [
    input.method,
    input.canonicalUri,
    input.canonicalQuery ?? "",
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    input.amzDate,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const key = await signingKey(
    input.secretAccessKey,
    dateStamp,
    input.region,
    input.service,
  );
  const signature = hex(await hmac(key, stringToSign));
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    signedHeaders,
    signature,
  };
}

function resolveConfig(config: S3StorageConfig): ResolvedS3Config {
  const endpoint = config.endpoint.trim();
  const base = new URL(endpoint);
  const forcePathStyle = config.forcePathStyle ?? false;
  const host = forcePathStyle ? base.host : `${config.bucket}.${base.host}`;
  return {
    host,
    origin: `${base.protocol}//${host}`,
    basePath: forcePathStyle ? `/${config.bucket}` : "",
    region: config.region.trim() || "us-east-1",
    service:
      config.service?.trim() ||
      (/aliyuncs\.com/i.test(endpoint) ? "oss" : "s3"),
    prefix: (config.prefix ?? "").replace(/^\/+|\/+$/g, ""),
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    sessionToken: config.sessionToken,
    publicBaseUrl: config.publicBaseUrl?.trim() || undefined,
    request: config.fetch ?? ((input, init) => fetch(input, init)),
    clock: config.now ?? (() => new Date()),
  };
}

function objectPath(cfg: ResolvedS3Config, key: string): string {
  const path = key ? "/" + encodeKeyPath(key) : "";
  return cfg.basePath + path || "/";
}

/** 公共读取地址；未配置 publicBaseUrl 时回退到命令式对象地址。 */
export function s3ObjectUrl(config: S3StorageConfig, key: string): string {
  const cfg = resolveConfig(config);
  const prefix =
    cfg.publicBaseUrl?.replace(/\/$/, "") ?? cfg.origin + cfg.basePath;
  return `${prefix}/${encodeKeyPath(key)}`;
}

type ObjectRequest = {
  method: string;
  headers: Record<string, string>;
  body?: Bytes;
  /** 追加到 URL 与签名的查询参数。 */
  query?: Array<[string, string]>;
  payloadHash: string;
};

async function signedObjectRequest(
  cfg: ResolvedS3Config,
  key: string,
  request: ObjectRequest,
) {
  const date = cfg.clock();
  const stamp = amzDate(date);
  const query = request.query ? canonicalQuery(request.query) : "";
  const headers: Record<string, string> = {
    host: cfg.host,
    "x-amz-content-sha256": request.payloadHash,
    "x-amz-date": stamp,
    ...request.headers,
    ...(cfg.sessionToken ? { "x-amz-security-token": cfg.sessionToken } : {}),
  };
  const { authorization } = await signAwsV4({
    method: request.method,
    canonicalUri: objectPath(cfg, key),
    canonicalQuery: query,
    headers,
    payloadHash: request.payloadHash,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    region: cfg.region,
    service: cfg.service,
    amzDate: stamp,
  });
  const url = cfg.origin + objectPath(cfg, key) + (query ? `?${query}` : "");
  return { url, headers: { ...headers, authorization } };
}

/**
 * 生成预签名 URL（query 授权），用于前端直传 / 私有对象读取。
 * `key` 为完整对象键，不叠加 config.prefix。
 */
export async function presignS3Url(
  config: S3StorageConfig,
  options: {
    method: string;
    key: string;
    expiresIn?: number;
    query?: Array<[string, string]>;
  },
): Promise<string> {
  const cfg = resolveConfig(config);
  const date = cfg.clock();
  const stamp = amzDate(date);
  const dateStamp = stamp.slice(0, 8);
  const scope = `${dateStamp}/${cfg.region}/${cfg.service}/aws4_request`;
  const params: Array<[string, string]> = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    [
      "X-Amz-Expires",
      String(Math.max(1, Math.floor(options.expiresIn ?? 3600))),
    ],
    ["X-Amz-SignedHeaders", "host"],
    ...(options.query ?? []),
  ];
  if (cfg.sessionToken) params.push(["X-Amz-Security-Token", cfg.sessionToken]);
  const query = canonicalQuery(params);
  const payloadHash = "UNSIGNED-PAYLOAD";
  const canonicalHeaders = `host:${cfg.host}\n`;
  const canonicalRequest = [
    options.method,
    objectPath(cfg, options.key),
    query,
    canonicalHeaders,
    "host",
    payloadHash,
  ].join("\n");
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    stamp,
    scope,
    await sha256Hex(canonicalRequest),
  ].join("\n");
  const key = await signingKey(
    cfg.secretAccessKey,
    dateStamp,
    cfg.region,
    cfg.service,
  );
  const signature = hex(await hmac(key, stringToSign));
  return `${cfg.origin}${objectPath(cfg, options.key)}?${query}&X-Amz-Signature=${signature}`;
}

function parseListKeys(
  xml: string,
): Array<{ key: string; size: number; updatedAt?: number }> {
  const items: Array<{ key: string; size: number; updatedAt?: number }> = [];
  const blocks = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? [];
  for (const block of blocks) {
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(block)?.[1];
    if (key == null) continue;
    const size = Number(/<Size>(\d+)<\/Size>/.exec(block)?.[1] ?? 0);
    const lastModified = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(
      block,
    )?.[1];
    const updatedAt = lastModified ? Date.parse(lastModified) : undefined;
    items.push({
      key: key
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, "&"),
      size: Number.isFinite(size) ? size : 0,
      updatedAt:
        updatedAt != null && !Number.isNaN(updatedAt) ? updatedAt : undefined,
    });
  }
  return items;
}

async function assertOk(response: Response, action: string): Promise<Response> {
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `S3 ${action} 失败：${response.status} ${response.statusText}${detail ? ` · ${detail.slice(0, 200)}` : ""}`,
    );
  }
  return response;
}

/**
 * 创建 S3 兼容存储适配器。
 *
 * 注意：浏览器直连对象存储需要在桶上配置 CORS（允许 PUT/GET/HEAD/DELETE 与对应头）。
 */
export function createS3StorageAdapter(
  config: S3StorageConfig,
): StorageAdapter {
  const cfg = resolveConfig(config);
  const keyFor = (id: string) => (cfg.prefix ? `${cfg.prefix}/${id}` : id);

  const capabilities: StorageCapabilities = {
    publicUrl: Boolean(cfg.publicBaseUrl),
    signedUrl: true,
    transform: false,
    listable: true,
    persistent: true,
  };

  return {
    capabilities,
    async put(id, file, options) {
      const body = new Uint8Array(await file.arrayBuffer());
      const contentType = options?.contentType ?? (file.type || undefined);
      const { url, headers } = await signedObjectRequest(cfg, keyFor(id), {
        method: "PUT",
        headers: contentType ? { "content-type": contentType } : {},
        payloadHash: await sha256Hex(body),
      });
      await assertOk(
        await cfg.request(url, { method: "PUT", headers, body }),
        "PUT",
      );
    },
    async get(id) {
      const { url, headers } = await signedObjectRequest(cfg, keyFor(id), {
        method: "GET",
        headers: {},
        payloadHash: await sha256Hex(""),
      });
      const response = await assertOk(
        await cfg.request(url, { method: "GET", headers }),
        "GET",
      );
      return response.blob();
    },
    async delete(id) {
      const { url, headers } = await signedObjectRequest(cfg, keyFor(id), {
        method: "DELETE",
        headers: {},
        payloadHash: await sha256Hex(""),
      });
      const response = await cfg.request(url, { method: "DELETE", headers });
      if (!response.ok && response.status !== 404) {
        await assertOk(response, "DELETE");
      }
    },
    async head(id): Promise<StorageEntry | null> {
      const { url, headers } = await signedObjectRequest(cfg, keyFor(id), {
        method: "HEAD",
        headers: {},
        payloadHash: await sha256Hex(""),
      });
      const response = await cfg.request(url, { method: "HEAD", headers });
      if (response.status === 404) return null;
      if (!response.ok) return null;
      const size = Number(response.headers.get("content-length") ?? 0);
      const lastModified = response.headers.get("last-modified");
      const updatedAt = lastModified ? Date.parse(lastModified) : undefined;
      return {
        id,
        size: Number.isFinite(size) ? size : 0,
        updatedAt:
          updatedAt != null && !Number.isNaN(updatedAt) ? updatedAt : undefined,
      };
    },
    async list(prefix): Promise<StorageEntry[]> {
      const fullPrefix = cfg.prefix
        ? `${cfg.prefix}/${prefix ?? ""}`
        : (prefix ?? "");
      const { url, headers } = await signedObjectRequest(cfg, "", {
        method: "GET",
        headers: {},
        query: [
          ["list-type", "2"],
          ["prefix", fullPrefix],
        ],
        payloadHash: await sha256Hex(""),
      });
      const response = await assertOk(
        await cfg.request(url, { method: "GET", headers }),
        "LIST",
      );
      const strip = cfg.prefix ? `${cfg.prefix}/` : "";
      return parseListKeys(await response.text()).map((item) => ({
        id:
          strip && item.key.startsWith(strip)
            ? item.key.slice(strip.length)
            : item.key,
        size: item.size,
        updatedAt: item.updatedAt,
      }));
    },
    async url(id) {
      if (cfg.publicBaseUrl) return s3ObjectUrl(config, keyFor(id));
      return presignS3Url(config, { method: "GET", key: keyFor(id) });
    },
  };
}

/** Resolve host storage on first use. Only the required read/write operations are exposed. */
export function createLazyStorage(
  load: () => Promise<StorageAdapter>,
): StorageAdapter {
  let pending: Promise<StorageAdapter> | undefined;
  function ready() {
    return (pending ??= Promise.resolve()
      .then(load)
      .catch((error) => {
        pending = undefined;
        throw error;
      }));
  }
  return {
    async get(id) {
      return (await ready()).get(id);
    },
    async put(id, file, options) {
      return (await ready()).put(id, file, options);
    },
  };
}
