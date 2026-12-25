import { handleBrowserFlowRequest } from "./handle-local-api";
import { ensureGenerationTasksHydrated, handleLocalGenerateRequest } from "./local-generate";
import { handleLocalStub } from "./local-stubs";

const API_PREFIX = "/api/canvas/";

let installed = false;

/** 画布的接口请求都在浏览器里处理：存储走 IndexedDB，其余返回占位结果。 */
export function installBrowserFlowStore(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith(API_PREFIX)) {
      return originalFetch(input, init);
    }
    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    const body = await readBody(input, init, method);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const contentType = headers.get("content-type") ?? "";
    const parts = url.pathname.slice(API_PREFIX.length).split("/").filter(Boolean);
    const handled =
      (await handleBrowserFlowRequest(parts, url.searchParams, method, body, contentType, headers.get("range"))) ??
      (await handleLocalGenerateRequest(parts, method, body));
    return handled ?? handleLocalStub(parts, method);
  };
  void ensureGenerationTasksHydrated();

  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker
      .register("/canvas-sw.js")
      .then(() => navigator.serviceWorker.ready)
      .catch(() => undefined);
  }
}

async function readBody(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  method: string,
): Promise<ArrayBuffer | null> {
  if (method === "GET" || method === "HEAD") return null;
  if (init?.body != null) return new Response(init.body).arrayBuffer();
  if (input instanceof Request) return input.clone().arrayBuffer();
  return null;
}
