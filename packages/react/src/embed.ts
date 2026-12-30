import type { Asset, GenerationTask } from "./contracts.js";
import type { TakeFlowConfig } from "./index.js";
import { check, validId, TakeFlowError } from "./document.js";
const protocol = "takeflow/1";
export const capabilities = [
  "open",
  "save",
  "import",
  "export",
  "theme",
  "brand",
  "selection",
  "insert",
  "task",
] as const;
type Method = (typeof capabilities)[number];
type Calls = {
  init: [Method[], Method[]];
  open: [string, void];
  save: [undefined, void];
  import: [string, string];
  export: [undefined, string];
  theme: [TakeFlowConfig["theme"], void];
  brand: [TakeFlowConfig["brand"], void];
  selection: [undefined, string[]];
  insert: [Asset, string];
  task: [string, GenerationTask | undefined];
};
type Packet = {
  protocol: string;
  type: "request" | "response" | "event";
  id: string;
  method: keyof Calls;
  value: unknown;
  error?: { code: string };
};
function valid(data: Packet) {
  return (
    data?.protocol === protocol &&
    validId(data.id) &&
    typeof data.method === "string" &&
    ["request", "response", "event"].includes(data.type)
  );
}
export function connectFrame(
  frame: HTMLIFrameElement,
  origin: string,
  timeout = 8000,
) {
  check(
    new URL(origin).origin === origin && origin === new URL(frame.src).origin,
    "ORIGIN",
  );
  const pending = new Map<
      string,
      {
        method: string;
        resolve: (v: unknown) => void;
        reject: (e: Error) => void;
        timer: number;
        retry?: number;
      }
    >(),
    listeners = new Set<(name: string, value: unknown) => void>();
  let closed = false;
  function receive(event: MessageEvent<Packet>) {
    const d = event.data;
    if (
      event.origin !== origin ||
      event.source !== frame.contentWindow ||
      !valid(d)
    )
      return;
    if (d.type === "event") {
      listeners.forEach((fn) => fn(d.method, d.value));
      return;
    }
    const p = pending.get(d.id);
    if (!p || d.type !== "response" || d.method !== p.method) return;
    pending.delete(d.id);
    clearTimeout(p.timer);
    clearInterval(p.retry);
    if (d.error) p.reject(new TakeFlowError(d.error.code));
    else p.resolve(d.value);
  }
  window.addEventListener("message", receive);
  function call<K extends keyof Calls>(
    method: K,
    value: Calls[K][0],
  ): Promise<Calls[K][1]> {
    return new Promise((resolve, reject) => {
      check(!closed && frame.contentWindow, "CLOSED");
      const id = crypto.randomUUID(),
        timer = window.setTimeout(() => {
          clearInterval(pending.get(id)?.retry);
          pending.delete(id);
          reject(new TakeFlowError("TIMEOUT"));
        }, timeout);
      const send = () =>
        frame.contentWindow?.postMessage(
          { protocol, type: "request", id, method, value },
          origin,
        );
      pending.set(id, {
        retry: method === "init" ? window.setInterval(send, 200) : undefined,
        method,
        resolve: (v) => resolve(v as Calls[K][1]),
        reject,
        timer,
      });
      frame.contentWindow.postMessage(
        { protocol, type: "request", id, method, value },
        origin,
      );
    });
  }
  return {
    call,
    init: (requested: Method[] = [...capabilities]) => call("init", requested),
    on(fn: (name: string, value: unknown) => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy() {
      closed = true;
      window.removeEventListener("message", receive);
      listeners.clear();
      pending.forEach((p) => {
        clearTimeout(p.timer);
        clearInterval(p.retry);
        p.reject(new TakeFlowError("CLOSED"));
      });
      pending.clear();
      frame.remove();
    },
  };
}
export function serveFrame(
  origins: string[],
  allowed: readonly Method[],
  execute: (method: Method, value: unknown) => Promise<unknown>,
) {
  origins = origins.filter((value) => {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) && url.origin === value;
    } catch {
      return false;
    }
  });
  let origin = "",
    grants: Method[] = [];
  async function receive(e: MessageEvent<Packet>) {
    const d = e.data;
    if (
      parent === window ||
      e.source !== parent ||
      !origins.includes(e.origin) ||
      !valid(d) ||
      d.type !== "request"
    )
      return;
    const response = { protocol, type: "response", id: d.id, method: d.method };
    try {
      let value;
      if (d.method === "init") {
        check(
          Array.isArray(d.value) && (!origin || origin === e.origin),
          "INIT",
        );
        origin = e.origin;
        grants = allowed.filter((k) => (d.value as unknown[]).includes(k));
        value = grants;
      } else {
        check(origin === e.origin && grants.includes(d.method), "FORBIDDEN");
        if (d.method === "open" || d.method === "task")
          check(validId(d.value), "INVALID_ID");
        if (d.method === "import")
          check(typeof d.value === "string", "INVALID_IMPORT");
        if (d.method === "insert") {
          const a = d.value as Asset;
          check(
            validId(a?.id) &&
              typeof a.kind === "string" &&
              typeof a.name === "string",
            "INVALID_ASSET",
          );
        }
        if (d.method === "theme" || d.method === "brand")
          check(
            d.value &&
              typeof d.value === "object" &&
              !Array.isArray(d.value) &&
              Object.values(d.value).every(
                (x) => typeof x === "string" || typeof x === "boolean",
              ),
            "INVALID_CONFIG",
          );
        value = await execute(d.method, d.value);
      }
      parent.postMessage({ ...response, value }, e.origin);
    } catch (error) {
      parent.postMessage(
        {
          ...response,
          error: {
            code:
              error instanceof TakeFlowError ? error.code : "REQUEST_FAILED",
          },
        },
        e.origin,
      );
    }
  }
  window.addEventListener("message", receive);
  if (parent !== window)
    for (const target of origins)
      if (target !== "*" && target !== "null")
        parent.postMessage(
          { protocol, type: "event", method: "ready", id: crypto.randomUUID() },
          target,
        );
  return {
    emit(method: string, value: unknown) {
      if (origin)
        parent.postMessage(
          { protocol, type: "event", id: crypto.randomUUID(), method, value },
          origin,
        );
    },
    destroy() {
      window.removeEventListener("message", receive);
    },
  };
}
