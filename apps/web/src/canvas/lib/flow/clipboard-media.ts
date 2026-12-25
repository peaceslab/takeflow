import { resolveAssetFileType } from "@canvas/lib/file-meta";

export type CanvasPasteAction = "files" | "nodes" | "none";

type ClipboardFileItem = {
  kind: string;
  getAsFile: () => File | null;
};

function collectMediaFiles(files?: ArrayLike<File> | null): File[] {
  if (!files) return [];
  return Array.from(files).filter((file) => Boolean(resolveAssetFileType(file)));
}

/**
 * 从粘贴事件收集可上传的图片/视频/音频。
 * 优先用 `files` 里的媒体；只有 `files` 没有媒体时才读 `items`，避免同一文件被收集两次。
 */
export function collectPasteMediaFiles(input: {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<ClipboardFileItem> | null;
}): File[] {
  const fromFiles = collectMediaFiles(input.files);
  if (fromFiles.length > 0) return fromFiles;

  const fromItems: File[] = [];
  const seen = new Set<string>();
  if (!input.items) return fromItems;

  for (const item of Array.from(input.items)) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (!file || !resolveAssetFileType(file)) continue;
    const key = `${file.name}|${file.size}|${file.lastModified}|${file.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    fromItems.push(file);
  }
  return fromItems;
}

export function clipboardHasOsFiles(input: {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<ClipboardFileItem> | null;
}): boolean {
  if (input.files && input.files.length > 0) return true;
  if (!input.items) return false;
  return Array.from(input.items).some((item) => item.kind === "file");
}

/** 系统剪贴板里有媒体文件时，文件粘贴优先于画布节点粘贴。 */
export function resolveCanvasPasteAction(input: {
  mediaFiles: File[];
  hasOsFiles?: boolean;
  hasNodeClipboard: boolean;
}): CanvasPasteAction {
  if (input.mediaFiles.length > 0) return "files";
  if (input.hasOsFiles) return "none";
  if (input.hasNodeClipboard) return "nodes";
  return "none";
}

/** 仅在已判定为节点粘贴时拦截默认行为；none 走异步 readText，不再 preventDefault。 */
export function shouldAttemptNodeClipboardRead(input: {
  action: CanvasPasteAction;
  hasOsFiles: boolean;
}): boolean {
  if (input.hasOsFiles || input.action === "files") return false;
  return input.action === "nodes";
}

export function shouldNotifyUnsupportedOsPaste(input: {
  hasOsFiles: boolean;
  mediaFiles: File[];
}): boolean {
  return input.hasOsFiles && input.mediaFiles.length === 0;
}
