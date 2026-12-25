/**
 * Persistent native file inputs for Skill direct import.
 * Lives on document.body so Popover/Dropdown unmount cannot drop change events.
 *
 * Important: `input.files` is a live FileList. Clearing `input.value` empties it
 * synchronously — always snapshot to `File[]` before reset.
 */

import type { SkillImportSourceKind } from "@canvas/lib/agent/skill-import";

export type SkillImportFilePickHandler = (
  kind: SkillImportSourceKind,
  files: File[] | null,
) => void;

let fileInput: HTMLInputElement | null = null;
let folderInput: HTMLInputElement | null = null;
let activeHandler: SkillImportFilePickHandler | null = null;

function consumeHandler(
  kind: SkillImportSourceKind,
  files: File[] | null,
): void {
  const handler = activeHandler;
  activeHandler = null;
  handler?.(kind, files);
}

function onInputChange(kind: SkillImportSourceKind, input: HTMLInputElement): void {
  // Freeze live FileList before clearing — otherwise Handler sees length 0.
  const files = Array.from(input.files ?? []);
  input.value = "";
  consumeHandler(kind, files.length > 0 ? files : null);
}

function onInputCancel(kind: SkillImportSourceKind): void {
  consumeHandler(kind, null);
}

function ensureInputs(): void {
  if (typeof document === "undefined") return;

  if (!fileInput) {
    fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".md,text/markdown";
    fileInput.style.display = "none";
    fileInput.addEventListener("change", () => {
      if (fileInput) onInputChange("single_file", fileInput);
    });
    fileInput.addEventListener("cancel", () => {
      onInputCancel("single_file");
    });
    document.body.appendChild(fileInput);
  }

  if (!folderInput) {
    folderInput = document.createElement("input");
    folderInput.type = "file";
    folderInput.multiple = true;
    folderInput.style.display = "none";
    folderInput.setAttribute("webkitdirectory", "");
    folderInput.setAttribute("directory", "");
    folderInput.addEventListener("change", () => {
      if (folderInput) onInputChange("folder", folderInput);
    });
    folderInput.addEventListener("cancel", () => {
      onInputCancel("folder");
    });
    document.body.appendChild(folderInput);
  }
}

/** Open the system file/folder picker; handler receives frozen files (or null on cancel). */
export function openSkillImportFilePicker(
  kind: SkillImportSourceKind,
  handler: SkillImportFilePickHandler,
): void {
  ensureInputs();
  activeHandler = handler;
  const input = kind === "folder" ? folderInput : fileInput;
  input?.click();
}
