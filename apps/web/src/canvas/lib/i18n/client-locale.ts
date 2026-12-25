import type { AppLocale } from "@canvas/i18n/routing";

export function readClientLocale(_pathname?: string): AppLocale {
  return "zh";
}

export function applyClientLocaleHeader(headers: Headers, _pathname?: string): void {
  if (!headers.has("X-Locale")) {
    headers.set("X-Locale", "zh");
  }
}
