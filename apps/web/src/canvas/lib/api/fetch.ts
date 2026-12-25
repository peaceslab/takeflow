/**
 * 画布接口的 fetch 封装。
 * 请求都发往 /api/canvas，由 lib/idb/install.ts 在浏览器内处理（IndexedDB），不经过服务端。
 */

import { installBrowserFlowStore } from "@canvas/lib/idb/install";
import { notice } from "@canvas/lib/i18n/notices";
import type { ApiResponse } from "@canvas/types/shared";

export const CANVAS_API_BASE = "/api/canvas";

export function getApiBaseUrl(): string {
  return CANVAS_API_BASE;
}

installBrowserFlowStore();

/** Structured API error — prefer instanceof over message string matching. */
export type ServerApiErrorKind =
  | "http"
  | "timeout"
  | "network"
  | "parse"
  | "aborted"
  | "unknown";

export class ServerApiError extends Error {
  readonly name = "ServerApiError";
  constructor(
    message: string,
    public readonly httpStatus: number | null,
    public readonly kind: ServerApiErrorKind,
    public readonly businessCode?: number | string | null,
  ) {
    super(message);
  }

  get isClientError(): boolean {
    return typeof this.httpStatus === "number" && this.httpStatus >= 400 && this.httpStatus < 500;
  }
}

export function isServerApiError(err: unknown): err is ServerApiError {
  return err instanceof ServerApiError;
}

type QueryParams = Record<string, string | number | boolean | undefined | null>;

function buildUrlWithParams(baseUrl: string, params?: QueryParams): string {
  if (!params) return baseUrl;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) query.append(key, String(value));
  }
  const queryString = query.toString();
  if (!queryString) return baseUrl;
  return `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}${queryString}`;
}

function isRawBody(body: unknown): boolean {
  return (
    typeof body === "string" ||
    (typeof FormData !== "undefined" && body instanceof FormData) ||
    (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    (typeof ArrayBuffer !== "undefined" && (body instanceof ArrayBuffer || ArrayBuffer.isView(body))) ||
    (typeof ReadableStream !== "undefined" && body instanceof ReadableStream)
  );
}

function buildRequestPayload(
  body: unknown,
  headers: HeadersInit | undefined,
): { headers: Headers; body: BodyInit | undefined } {
  const normalizedHeaders = new Headers(headers);
  if (body === undefined || body === null) {
    return { headers: normalizedHeaders, body: undefined };
  }
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    normalizedHeaders.delete("Content-Type");
    return { headers: normalizedHeaders, body };
  }
  if (isRawBody(body)) {
    return { headers: normalizedHeaders, body: body as BodyInit };
  }
  if (!normalizedHeaders.has("Content-Type")) {
    normalizedHeaders.set("Content-Type", "application/json");
  }
  return { headers: normalizedHeaders, body: JSON.stringify(body) };
}

async function extractErrorMessage(response: Response): Promise<string> {
  const httpMessage = `HTTP ${response.status}: ${response.statusText}`;
  try {
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const json = (await response.clone().json()) as { message?: string; error?: string } | undefined;
      return json?.message || json?.error || httpMessage;
    }
    const text = await response.clone().text();
    return text?.trim() || httpMessage;
  } catch {
    return httpMessage || notice("requestFailed");
  }
}

interface FetchOptions extends Omit<RequestInit, "body" | "signal"> {
  /** 请求体（对象会序列化为 JSON） */
  body?: unknown;
  params?: QueryParams;
  /** 原项目的登录开关，本地版忽略 */
  requireAuth?: boolean;
  /** 返回整个 { code, data, message } */
  raw?: boolean;
  /** 返回 Blob（文件下载） */
  blob?: boolean;
  /** 与 blob 一起使用时，额外返回响应头 */
  blobMeta?: boolean;
  timeout?: number;
  signal?: AbortSignal;
  /** 原项目的团队上下文开关，本地版忽略 */
  omitTeamContext?: boolean;
  teamIdHeaderOverride?: string;
  accessTokenOverride?: string;
}

export async function $fetch<T = unknown>(url: string, options: FetchOptions = {}): Promise<T> {
  const {
    method = "GET",
    body,
    params,
    raw = false,
    blob = false,
    blobMeta = false,
    headers = {},
    timeout,
    signal: userSignal,
    requireAuth: _requireAuth,
    omitTeamContext: _omitTeamContext,
    teamIdHeaderOverride: _teamIdHeaderOverride,
    accessTokenOverride: _accessTokenOverride,
    ...restOptions
  } = options;

  const fullUrl = buildUrlWithParams(url.startsWith("http") ? url : `${CANVAS_API_BASE}${url}`, params);
  const payload = buildRequestPayload(body, headers);

  const abortController = new AbortController();
  let didTimeout = false;
  const timeoutId = timeout
    ? setTimeout(() => {
        didTimeout = true;
        abortController.abort();
      }, timeout)
    : null;
  userSignal?.addEventListener("abort", () => abortController.abort());

  try {
    const response = await fetch(fullUrl, {
      ...restOptions,
      method,
      headers: payload.headers,
      body: payload.body,
      signal: abortController.signal,
    });

    if (blob) {
      if (!response.ok) {
        throw new ServerApiError(await extractErrorMessage(response), response.status, "http");
      }
      if (blobMeta) return { blob: await response.blob(), headers: response.headers } as T;
      return (await response.blob()) as T;
    }

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      if (response.ok) return undefined as T;
      throw new ServerApiError(await extractErrorMessage(response), response.status, "http");
    }

    let responseData: ApiResponse<T>;
    try {
      responseData = await response.json();
    } catch {
      throw new ServerApiError("响应数据格式错误，无法解析 JSON", response.status, "parse");
    }

    if (raw) return responseData as unknown as T;

    if (!response.ok || responseData.code !== 200) {
      throw new ServerApiError(
        responseData.message || `HTTP ${response.status}: ${response.statusText}`,
        response.status,
        "http",
        responseData.code,
      );
    }
    return responseData.data as T;
  } catch (error) {
    if (error instanceof ServerApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new ServerApiError(didTimeout ? "请求超时，请稍后重试" : "请求已取消", null, didTimeout ? "timeout" : "aborted");
    }
    if (error instanceof Error) throw error;
    throw new Error(String(error));
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

export function $get<T = unknown>(url: string, options?: Omit<FetchOptions, "method" | "body">): Promise<T> {
  return $fetch<T>(url, { ...options, method: "GET" });
}

export function $post<T = unknown>(
  url: string,
  body?: unknown,
  options?: Omit<FetchOptions, "method" | "body">,
): Promise<T> {
  return $fetch<T>(url, { ...options, method: "POST", body });
}

export function $put<T = unknown>(
  url: string,
  body?: unknown,
  options?: Omit<FetchOptions, "method" | "body">,
): Promise<T> {
  return $fetch<T>(url, { ...options, method: "PUT", body });
}

export function $patch<T = unknown>(
  url: string,
  body?: unknown,
  options?: Omit<FetchOptions, "method" | "body">,
): Promise<T> {
  return $fetch<T>(url, { ...options, method: "PATCH", body });
}

export function $delete<T = unknown>(url: string, options?: Omit<FetchOptions, "method" | "body">): Promise<T> {
  return $fetch<T>(url, { ...options, method: "DELETE" });
}

export type { FetchOptions, ApiResponse };
