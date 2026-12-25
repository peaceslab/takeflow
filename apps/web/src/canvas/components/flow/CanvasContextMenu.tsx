"use client";

import type { ComponentType } from "react";
import { useTranslations } from "next-intl";
import { BookOpen, Copy, CopyPlus, ImageIcon, PackagePlus, Plus, Trash2, Undo2, Redo2, Upload } from "lucide-react";
import { ContextMenuItem, ContextMenuSeparator } from "@canvas/components/ui/context-menu";

interface CanvasContextMenuProps {
  onAddNode: () => void;
  onUploadNode: () => void;
  onOpenPromptLibrary: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

interface MenuRowProps {
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  hint?: string;
  shortcut?: string;
  disabled?: boolean;
  onSelect: () => void;
}

function MenuRow({ icon: Icon, label, hint, shortcut, disabled, onSelect }: MenuRowProps) {
  return (
    <ContextMenuItem
      onSelect={onSelect}
      disabled={disabled}
      className="group cursor-pointer gap-3 rounded-xl px-2.5 py-2 focus:bg-white/[0.07] data-disabled:opacity-40"
    >
      <Icon className="size-[18px] shrink-0 text-zinc-300" strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-zinc-100">{label}</span>
        {hint ? (
          <span className="hidden truncate text-xs text-zinc-500 group-focus:block">{hint}</span>
        ) : null}
      </span>
      {shortcut ? (
        <kbd className="flex h-5 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.06] px-1.5 font-sans text-[11px] text-zinc-400">
          {shortcut}
        </kbd>
      ) : null}
    </ContextMenuItem>
  );
}

export function CanvasContextMenu({
  onAddNode,
  onUploadNode,
  onOpenPromptLibrary,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: CanvasContextMenuProps) {
  const t = useTranslations("flow.canvasMenu");
  return (
    <div className="w-[248px] p-1.5">
      <MenuRow icon={Plus} label={t("add")} hint={t("addHint")} onSelect={onAddNode} />
      <MenuRow icon={Upload} label={t("upload")} hint={t("uploadHint")} onSelect={onUploadNode} />
      <MenuRow icon={BookOpen} label={t("prompts")} hint={t("promptsHint")} onSelect={onOpenPromptLibrary} />
      <ContextMenuSeparator className="mx-1 my-1.5 bg-white/[0.08]" />
      <MenuRow icon={Undo2} label={t("undo")} shortcut="Ctrl Z" disabled={!canUndo} onSelect={onUndo} />
      <MenuRow icon={Redo2} label={t("redo")} shortcut="Ctrl Y" disabled={!canRedo} onSelect={onRedo} />
    </div>
  );
}

export function NodeContextMenu({
  onCopy,
  onDuplicate,
  onSaveToSubjects,
  canSaveToSubjects,
  onSetCover,
  showImageActions = false,
  onUndo,
  canUndo,
  onDelete,
}: {
  onCopy: () => void;
  onDuplicate: () => void;
  onSaveToSubjects: () => void;
  canSaveToSubjects: boolean;
  onSetCover?: () => void;
  showImageActions?: boolean;
  onUndo: () => void;
  canUndo: boolean;
  onDelete: () => void;
}) {
  const t = useTranslations("flow.canvasMenu");
  return (
    <div className="w-[248px] p-1.5">
      <MenuRow icon={Copy} label={t("copy")} shortcut="Ctrl C" onSelect={onCopy} />
      <MenuRow icon={CopyPlus} label={t("duplicate")} onSelect={onDuplicate} />
      <MenuRow
        icon={PackagePlus}
        label={t("saveToSubjects")}
        disabled={!canSaveToSubjects}
        onSelect={onSaveToSubjects}
      />
      {showImageActions ? (
        <>
          <MenuRow
            icon={ImageIcon}
            label={t("setCover")}
            onSelect={() => onSetCover?.()}
          />
        </>
      ) : null}
      <ContextMenuSeparator className="mx-1 my-1.5 bg-white/[0.08]" />
      <MenuRow icon={Undo2} label={t("undo")} shortcut="Ctrl Z" disabled={!canUndo} onSelect={onUndo} />
      <MenuRow icon={Trash2} label={t("delete")} shortcut="Delete" onSelect={onDelete} />
    </div>
  );
}
