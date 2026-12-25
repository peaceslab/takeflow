export type YouchuanV8Resolution = "hd" | "default";

export function supportsYouchuanNative2kToggle(
  provider?: { id?: string; supportsYouchuanNative2kToggle?: boolean } | null,
): boolean {
  if (!provider) return false;
  if (provider.supportsYouchuanNative2kToggle === true) return true;
  return provider.id === "midjourney-v8.1" || provider.id === "midjourney-v8.2";
}

/** Mirrors server `normalizeYouchuanV8Resolution`: only missing/empty/`hd` → hd; else default. */
export function normalizeYouchuanV8Resolution(
  raw?: string | null,
): YouchuanV8Resolution {
  if (raw === undefined || raw === null || raw === "" || raw === "hd") {
    return "hd";
  }
  if (raw === "default") {
    return "default";
  }
  return "default";
}

export function youchuanNative2kEnabledFromResolution(
  resolution?: string | null,
): boolean {
  return normalizeYouchuanV8Resolution(resolution) === "hd";
}

export function resolutionFromYouchuanNative2k(
  enabled: boolean,
): "hd" | "default" {
  return enabled ? "hd" : "default";
}
