import {
  cleanLimits,
  suggestVideoLimits,
  type VideoLimits,
} from "@takeflow/models";
import type { CatalogModel } from "./model-catalog";

export type VideoRevision = {
  at: number;
  limits: VideoLimits;
  catalog: VideoLimits;
};

export function historyOf(value: unknown): VideoRevision[] {
  return Array.isArray(value)
    ? value
        .filter((row) => Number.isFinite(row?.at))
        .slice(0, 10)
        .map((row) => ({
          at: row.at,
          limits: cleanLimits(row.limits),
          catalog: cleanLimits(row.catalog),
        }))
    : [];
}
export function reviseVideo(
  model: CatalogModel,
  limits?: VideoLimits,
  catalog?: VideoLimits,
): CatalogModel {
  const prior = {
    limits: cleanLimits(model.videoLimits),
    catalog: cleanLimits(model.videoCatalog),
  };
  const next = {
    limits: cleanLimits(limits ?? prior.limits),
    catalog: cleanLimits(catalog ?? prior.catalog),
  };
  if (JSON.stringify(prior) === JSON.stringify(next)) return model;
  const now = Date.now();
  return {
    ...model,
    videoLimits: next.limits,
    videoCatalog: next.catalog,
    videoUpdatedAt: now,
    videoHistory: [
      { ...prior, at: model.videoUpdatedAt ?? now },
      ...historyOf(model.videoHistory),
    ].slice(0, 10),
  };
}

const keyFor = (channel: string, id: string) =>
  "takeflow:spec-hint:" + JSON.stringify([channel, id]);
export function recordVideoHint(channel: string, id: string, message: string) {
  if (typeof window === "undefined" || !channel || !id) return message;
  const hint = suggestVideoLimits(message);
  if (!hint) return message;
  try {
    localStorage.setItem(
      keyFor(channel, id),
      JSON.stringify({ at: Date.now(), hint }),
    );
    return message + "。已记录规格建议，请在渠道设置中核对后应用。未自动重试。";
  } catch {
    return message;
  }
}
export function videoHint(channel: string, id: string, clear = false) {
  try {
    const key = keyFor(channel, id);
    if (clear) {
      localStorage.removeItem(key);
      return;
    }
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    if (raw?.at > Date.now() - 7 * 86400000) return cleanLimits(raw.hint);
  } catch {
    /* restricted storage */
  }
}
