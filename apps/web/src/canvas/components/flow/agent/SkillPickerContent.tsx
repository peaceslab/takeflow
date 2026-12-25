"use client";

import { useTranslations } from "next-intl";

import { useEffect, useRef, useState } from "react";
import { FileUp, FolderUp, Info, Plus, Sparkles, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { v4 as uuidv4 } from "uuid";
import { Button } from "@canvas/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@canvas/components/ui/dropdown-menu";
import { AgentScrollArea } from "./AgentScrollArea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@canvas/components/ui/tabs";
import { cn } from "@canvas/lib/utils";
import { AgentApiError } from "@canvas/lib/api/agent";
import { createAgentSkillImport, deleteAgentSkill } from "@canvas/lib/api/agent/client";
import type { AgentSkill, AgentSkillImport } from "@canvas/lib/api/agent/types";
import { openSkillImportFilePicker } from "@canvas/lib/agent/skill-direct-import-host";
import {
  classifySkillImportError,
  collectSkillImportFiles,
  preflightSkillImportWithFrontmatter,
  type SkillImportSourceKind,
} from "@canvas/lib/agent/skill-import";
import { SkillEditorDialog } from "./SkillEditorDialog";

/**
 * Skill picker — selection writes Composer draft only.
 * Callers must not PATCH Conversation Skill binding from this callback.
 */
export function SkillPickerContent({
  officialSkills,
  userSkills,
  draftSkillId,
  disabled,
  onSelectSkill,
  onRefresh,
  onSkillDeleted,
  onClose,
  onBlockingOverlayChange,
}: {
  officialSkills: AgentSkill[];
  userSkills: AgentSkill[];
  /** Current Composer draft skill id (not conversation binding). */
  draftSkillId?: string | null;
  disabled?: boolean;
  /** Draft-only: parent updates composer selectedSkill; never Conversation PATCH. */
  onSelectSkill: (skillId: string | null) => void;
  onRefresh: () => Promise<unknown> | void;
  onSkillDeleted?: (skillId: string) => void;
  onClose: () => void;
  /**
   * When true, parent Popover must stay open for nested create/edit overlays
   * (Dropdown / Dialog). Native file picker does not use this lock.
   */
  onBlockingOverlayChange?: (blocking: boolean) => void;
}) {
  const t = useTranslations("flow");
  const tAgent = useTranslations("agentUi");
  const skillImportError = (message: string) => {
    const parsed = classifySkillImportError(message);
    if (!parsed) return message;
    return parsed.values ? tAgent(parsed.key, parsed.values) : tAgent(parsed.key);
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<AgentSkill | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<"official" | "personal">("official");
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const importRevisionRef = useRef(0);
  const importInFlightRef = useRef(false);

  // Only nested create/edit surfaces — not native file picker.
  const surfaceBlocking = editorOpen || plusMenuOpen;

  useEffect(() => {
    onBlockingOverlayChange?.(surfaceBlocking);
  }, [surfaceBlocking, onBlockingOverlayChange]);

  const openCreate = () => {
    setEditing(null);
    setReadOnly(false);
    setTab("personal");
    setPlusMenuOpen(false);
    setEditorOpen(true);
  };

  const runDirectImport = async (
    kind: SkillImportSourceKind,
    files: File[] | null,
  ) => {
    if (!files?.length) return;
    if (disabled || importInFlightRef.current) {
      toast.error(t("skillPicker.cannotUpload"));
      return;
    }

    const revision = ++importRevisionRef.current;
    importInFlightRef.current = true;
    setImportBusy(true);
    const loadingId = toast.loading(t("skillPicker.checking"));
    try {
      const localFiles = collectSkillImportFiles(files, kind);
      const preflight = await preflightSkillImportWithFrontmatter(localFiles, kind);
      if (revision !== importRevisionRef.current) return;
      if (!preflight.ok) {
        toast.error(
          preflight.errors[0] ? skillImportError(preflight.errors[0]) : t("skillPicker.preflight"),
          { id: loadingId },
        );
        return;
      }

      const result: AgentSkillImport = await createAgentSkillImport({
        clientRequestId: uuidv4(),
        sourceKind: kind,
        files: localFiles.map((f) => ({ relativePath: f.relativePath, file: f.file })),
      });
      if (revision !== importRevisionRef.current) return;

      if (result.status === "failed") {
        toast.error(safeImportError(result.errorCode, t), { id: loadingId });
        return;
      }
      if (result.status !== "completed" || !result.skillId) {
        toast.error(t("skillPicker.pending"), { id: loadingId });
        return;
      }
      toast.success(t("skillPicker.imported"), { id: loadingId });
      await onRefresh();
      if (revision !== importRevisionRef.current) return;
      setTab("personal");
    } catch (err) {
      if (revision !== importRevisionRef.current) return;
      toast.error(
        err instanceof AgentApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t("skillPicker.importFailed"),
        { id: loadingId },
      );
    } finally {
      if (revision === importRevisionRef.current) {
        importInFlightRef.current = false;
        setImportBusy(false);
      }
    }
  };

  const openImportPicker = (kind: SkillImportSourceKind) => {
    if (disabled || importBusy || importInFlightRef.current) return;
    setTab("personal");
    setPlusMenuOpen(false);
    openSkillImportFilePicker(kind, (pickedKind, files) => {
      void runDirectImport(pickedKind, files);
    });
  };

  const openEdit = (skill: AgentSkill, viewOnly: boolean) => {
    setEditing(skill);
    setReadOnly(viewOnly);
    setEditorOpen(true);
  };

  const refresh = async () => {
    await onRefresh();
  };

  const remove = async (skill: AgentSkill) => {
    if (skill.sourceType === "official" || busyId || disabled) return;
    if (!window.confirm(t("skillPicker.confirmDelete", { name: skill.name }))) return;
    setBusyId(skill.id);
    try {
      await deleteAgentSkill(skill.id);
      toast.success(t("skillPicker.deleted"));
      onSkillDeleted?.(skill.id);
      await refresh();
    } catch (err) {
      toast.error(err instanceof AgentApiError ? err.message : t("skillPicker.deleteFailed"));
    } finally {
      setBusyId(null);
    }
  };

  const selectAndClose = (skillId: string) => {
    if (disabled) return;
    onSelectSkill(skillId);
    onClose();
  };

  return (
    <>
      <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
        <span className="text-xs font-medium text-foreground">
          {importBusy ? t("skillPicker.uploading") : t("skillPicker.skill")}
        </span>
        <DropdownMenu
          modal={false}
          open={plusMenuOpen}
          onOpenChange={setPlusMenuOpen}
        >
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 shrink-0 text-muted-foreground hover:text-foreground"
              disabled={disabled || importBusy}
              aria-label={t("skillPicker.uploadOrCreate")}
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
            >
              <Plus className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="z-[110] w-40"
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <DropdownMenuItem disabled={disabled || importBusy} onClick={openCreate}>
              <Plus className="mr-2 size-3.5" />
              {t("skillPicker.create")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={disabled || importBusy}
              onSelect={(e) => {
                e.preventDefault();
                openImportPicker("single_file");
              }}
            >
              <FileUp className="mr-2 size-3.5" />
              {t("skillPicker.uploadFile")}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={disabled || importBusy}
              onSelect={(e) => {
                e.preventDefault();
                openImportPicker("folder");
              }}
            >
              <FolderUp className="mr-2 size-3.5" />
              {t("skillPicker.uploadFolder")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "official" | "personal")}
        className="flex min-h-0 flex-col"
      >
        <div className="border-b border-border/60 px-3 py-1.5">
          <TabsList className="grid h-7 w-full grid-cols-2 gap-0.5 rounded-md p-0.5">
            <TabsTrigger
              value="official"
              className="h-6 rounded-sm px-2 text-[11px] font-medium data-[state=active]:shadow-none"
            >
              {t("skillPicker.official")}
            </TabsTrigger>
            <TabsTrigger
              value="personal"
              className="h-6 rounded-sm px-2 text-[11px] font-medium data-[state=active]:shadow-none"
            >
              {t("skillPicker.personal")}
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="h-52 shrink-0">
          <AgentScrollArea className="h-full px-2 py-2">
            <TabsContent value="official" className="mt-0 space-y-1">
              {officialSkills.map((s) => (
                <SkillRow
                  key={s.id}
                  skill={s}
                  selected={draftSkillId === s.id}
                  busy={busyId === s.id}
                  disabled={disabled || importBusy}
                  onSelect={() => selectAndClose(s.id)}
                  onDetail={() => openEdit(s, true)}
                />
              ))}
              {!officialSkills.length ? (
                <div className="flex h-full min-h-44 items-center justify-center px-1">
                  <p className="text-center text-[11px] text-muted-foreground">
                    {t("skillPicker.emptyOfficial")}
                  </p>
                </div>
              ) : null}
            </TabsContent>

            <TabsContent value="personal" className="mt-0 space-y-1">
              {userSkills.map((s) => (
                <SkillRow
                  key={s.id}
                  skill={s}
                  selected={draftSkillId === s.id}
                  busy={busyId === s.id}
                  disabled={disabled || importBusy}
                  personal
                  onSelect={() => selectAndClose(s.id)}
                  onDetail={() => openEdit(s, false)}
                  onDelete={() => void remove(s)}
                />
              ))}
              {!userSkills.length ? (
                <div className="flex h-full min-h-44 items-center justify-center px-1">
                  <p className="text-center text-[11px] text-muted-foreground">
                    {t("skillPicker.emptyPersonal")}
                  </p>
                </div>
              ) : null}
            </TabsContent>
          </AgentScrollArea>
        </div>
      </Tabs>

      <SkillEditorDialog
        open={editorOpen}
        onOpenChange={setEditorOpen}
        skill={editing}
        readOnly={readOnly}
        onSaved={async () => {
          await refresh();
        }}
      />
    </>
  );
}

function safeImportError(code: string | null, t: (key: string) => string): string {
  switch (code) {
    case "SKILL_IMPORT_INVALID":
      return t("skillPicker.invalid");
    case "SKILL_IMPORT_LIMIT_EXCEEDED":
      return t("skillPicker.tooLarge");
    case "SKILL_RESOURCE_REJECTED":
      return t("skillPicker.rejected");
    case "IDEMPOTENCY_CONFLICT":
      return t("skillPicker.conflict");
    default:
      return t("skillPicker.failed");
  }
}

function skillCommandLabel(name: string): string | null {
  const slug = name
    .trim()
    .replace(/\s+/g, "-")
    .replace(/[^\w\u4e00-\u9fff-]+/g, "")
    .slice(0, 28);
  return slug ? `/${slug}` : null;
}

function SkillRow({
  skill,
  selected,
  busy,
  disabled,
  personal,
  onSelect,
  onDetail,
  onDelete,
}: {
  skill: AgentSkill;
  selected?: boolean;
  busy?: boolean;
  disabled?: boolean;
  personal?: boolean;
  onSelect: () => void;
  onDetail?: () => void;
  onDelete?: () => void;
}) {
  const t = useTranslations("flow");
  const commandLabel = skillCommandLabel(skill.name);

  return (
    <div
      className={cn(
        "group flex items-center gap-1.5 rounded-md px-2 py-1.5 transition-colors",
        "hover:bg-muted/60",
        selected && "bg-muted/70",
        (busy || disabled) && "opacity-60",
      )}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:pointer-events-none"
        onClick={onSelect}
        disabled={busy || disabled}
      >
        <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/80 text-muted-foreground">
          {personal ? <Sparkles className="size-3" /> : <Wrench className="size-3" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-xs font-medium text-foreground">{skill.name}</span>
            {commandLabel ? (
              <span className="max-w-28 shrink-0 truncate rounded bg-background/60 px-1 py-px text-[10px] leading-4 text-muted-foreground">
                {commandLabel}
              </span>
            ) : null}
          </div>
          {skill.description ? (
            <p className="mt-0.5 truncate text-[11px] leading-4 text-muted-foreground">
              {skill.description}
            </p>
          ) : null}
        </div>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        {onDetail ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "size-6 text-muted-foreground opacity-100 transition-opacity hover:bg-background/80 hover:text-foreground",
              "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
              selected && "[@media(hover:hover)]:opacity-100",
            )}
            disabled={busy || disabled}
            onClick={(e) => {
              e.stopPropagation();
              onDetail();
            }}
            aria-label={t("skillPicker.detail")}
          >
            <Info className="size-3" />
          </Button>
        ) : null}
        {personal && onDelete ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              "size-6 text-muted-foreground opacity-100 transition-opacity hover:text-destructive",
              "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
              selected && "[@media(hover:hover)]:opacity-100",
            )}
            disabled={busy || disabled}
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            aria-label={t("skillPicker.delete")}
          >
            <Trash2 className="size-3" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
