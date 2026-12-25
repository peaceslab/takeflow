/** next-intl translator for the canvasTools namespace. Lib helpers stay callable without it. */
export type CanvasToolsT = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export function bindCanvasTools(t: unknown): CanvasToolsT {
  const translate = t as CanvasToolsT;
  return (key, values) => translate(key, values);
}

/** Keep the Chinese fallback when callers (tests, out-of-scope pages) omit `t`. */
export function canvasText(
  t: CanvasToolsT | undefined,
  key: string,
  fallback: string,
  values?: Record<string, string | number>,
): string {
  if (!t) return fallback;
  return t(key, values);
}

/** Map a stable Chinese error string to a canvasTools key at display time. */
export function canvasKnown(
  t: CanvasToolsT | undefined,
  message: string,
  pairs: ReadonlyArray<readonly [string, string]>,
): string {
  const hit = pairs.find(([source]) => source === message);
  if (!hit || !t) return message;
  return t(hit[1]);
}
