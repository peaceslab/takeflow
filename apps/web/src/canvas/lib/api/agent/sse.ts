import type { AgentSseEvent } from "./types";

export interface SseHandlers {
  onEvent: (event: AgentSseEvent) => void;
  onComment?: (comment: string) => void;
  onError?: (error: Error) => void;
}

/**
 * Parse a fetch ReadableStream as SSE (id/event/data frames).
 * Dedup is the caller's responsibility via sequence.
 */
export async function consumeAgentSseStream(
  body: ReadableStream<Uint8Array>,
  handlers: SseHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const abort = () => {
    try {
      reader.cancel();
    } catch {
      /* ignore */
    }
  };
  signal?.addEventListener("abort", abort, { once: true });

  try {
    while (true) {
      if (signal?.aborted) break;
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      buffer = flushSseBuffer(buffer, handlers);
    }
    buffer += decoder.decode();
    flushSseBuffer(buffer, handlers, true);
  } catch (err) {
    if (signal?.aborted) return;
    const error = err instanceof Error ? err : new Error(String(err));
    handlers.onError?.(error);
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

function flushSseBuffer(buffer: string, handlers: SseHandlers, flushAll = false): string {
  const parts = buffer.split("\n\n");
  const rest = flushAll ? "" : (parts.pop() ?? "");
  for (const chunk of parts) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith(":")) {
      handlers.onComment?.(trimmed.slice(1).trim());
      continue;
    }
    const event = parseSseChunk(trimmed);
    if (event) handlers.onEvent(event);
  }
  return rest;
}

export function parseSseChunk(chunk: string): AgentSseEvent | null {
  let id: string | undefined;
  let eventType: string | undefined;
  const dataLines: string[] = [];

  for (const line of chunk.split("\n")) {
    if (line.startsWith("id:")) id = line.slice(3).trim();
    else if (line.startsWith("event:")) eventType = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }

  if (!dataLines.length) return null;
  try {
    const parsed = JSON.parse(dataLines.join("\n")) as Record<string, unknown>;
    const sequence =
      typeof parsed.sequence === "number"
        ? parsed.sequence
        : id
          ? Number(id)
          : NaN;
    if (!Number.isFinite(sequence)) return null;
    return {
      ...parsed,
      sequence,
      type: (eventType ?? parsed.type ?? "message") as AgentSseEvent["type"],
      payload:
        parsed.payload && typeof parsed.payload === "object"
          ? (parsed.payload as Record<string, unknown>)
          : {},
    };
  } catch {
    return null;
  }
}

/** Merge streaming deltas for one assistant message; ignore duplicate sequences. */
export function applyMessageDelta(
  current: string,
  payload: Record<string, unknown>,
): string {
  const delta =
    typeof payload.delta === "string"
      ? payload.delta
      : typeof payload.content === "string"
        ? payload.content
        : "";
  if (!delta) return current;
  return current + delta;
}

export function isTerminalSseType(type: string): boolean {
  return (
    type === "run.completed" ||
    type === "run.failed" ||
    type === "run.cancelled" ||
    type === "confirmation.required"
  );
}

/** @deprecated Prefer shouldCloseSseOnEvent(event) from run-stream-state. */
export function shouldCloseSseOnEvent(type: string): boolean {
  return (
    type === "run.completed" ||
    type === "run.failed" ||
    type === "run.cancelled" ||
    type === "confirmation.required"
  );
}
