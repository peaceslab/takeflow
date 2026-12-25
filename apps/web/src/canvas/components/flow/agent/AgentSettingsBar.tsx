"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import {
  Box,
  ImageIcon,
  Layers,
  Settings,
  Sparkles,
  Video,
} from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@canvas/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import { cn } from "@canvas/lib/utils";
import type {
  AgentBootstrapModel,
  AgentConversation,
  AgentSkill,
  ExecutionMode,
} from "@canvas/lib/api/agent";
import type { DraftSkillSelection } from "@canvas/lib/agent/composer-draft";
import { preventPopoverDismissForNestedOverlay } from "@canvas/lib/agent/popover-nested-overlay";
import { SkillPickerContent } from "./SkillPickerContent";
import { GenerationSettingsDialog } from "./GenerationSettingsDialog";

export type AgentSettingsPatch = {
  agentModelId?: string;
  imageModelId?: string;
  videoModelId?: string;
  executionMode?: ExecutionMode;
};

/** Bottom icon toolbar: agent model / mode / image / video / skill. */
export function AgentComposerToolbar({
  conversation,
  textModels,
  imageModels,
  videoModels,
  officialSkills,
  userSkills,
  onChange,
  onSkillsRefresh,
  onSkillDeleted,
  draftSkill = null,
  onSelectDraftSkill,
  onClearDraftSkill,
  disabled,
}: {
  conversation: AgentConversation | null;
  textModels: AgentBootstrapModel[];
  imageModels: AgentBootstrapModel[];
  videoModels: AgentBootstrapModel[];
  officialSkills: AgentSkill[];
  userSkills: AgentSkill[];
  onChange: (patch: AgentSettingsPatch) => void;
  onSkillsRefresh?: () => Promise<unknown> | void;
  onSkillDeleted?: (skillId: string) => void;
  /** Composer draft skill — picker writes draft only, never Conversation PATCH. */
  draftSkill?: DraftSkillSelection | null;
  onSelectDraftSkill?: (skill: DraftSkillSelection) => void;
  onClearDraftSkill?: () => void;
  disabled?: boolean;
}) {
  const t = useTranslations("flow");
  const modelLocked = Boolean(conversation?.modelLockedAt);
  /** Which media scope the shared settings dialog is showing, or null when closed. */
  const [settingsMedia, setSettingsMedia] = useState<"image" | "video" | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [skillSurfaceLocked, setSkillSurfaceLocked] = useState(false);

  const selectedImageModel = conversation?.imageModelId
    ? (imageModels.find((m) => m.modelId === conversation.imageModelId) ?? null)
    : null;
  const selectedVideoModel = conversation?.videoModelId
    ? (videoModels.find((m) => m.modelId === conversation.videoModelId) ?? null)
    : null;

  const agentLabel =
    textModels.find((m) => m.modelId === conversation?.agentModelId)?.displayName ?? t("agentBar.pickModel");
  const modeLabel = conversation?.executionMode === "auto" ? t("agentBar.auto") : t("agentBar.manual");
  const imageLabel =
    imageModels.find((m) => m.modelId === conversation?.imageModelId)?.displayName ?? t("agentBar.imageModel");
  const videoLabel =
    videoModels.find((m) => m.modelId === conversation?.videoModelId)?.displayName ?? t("agentBar.videoModel");

  const selectedSkillName =
    draftSkill?.name ??
    (draftSkill?.skillId
      ? (officialSkills.find((s) => s.id === draftSkill.skillId) ??
          userSkills.find((s) => s.id === draftSkill.skillId))?.name
      : null);
  const skillTooltip = selectedSkillName ? `Skill · ${selectedSkillName}` : "Skill";

  return (
    <>
      <GenerationSettingsDialog
        open={settingsMedia !== null}
        onOpenChange={(next) => {
          if (!next) setSettingsMedia(null);
        }}
        conversation={conversation}
        mediaType={settingsMedia ?? "image"}
        model={settingsMedia === "video" ? selectedVideoModel : selectedImageModel}
      />

      <TooltipProvider delayDuration={300}>
        <div className="flex items-center gap-0.5">
          <IconPicker
            open={openKey === "agent"}
            onOpenChange={(o) => setOpenKey(o ? "agent" : null)}
            disabled={disabled || modelLocked || !textModels.length}
            tooltip={modelLocked ? t("agentBar.agentLocked", { label: agentLabel }) : t("agentBar.agentModel", { label: agentLabel })}
            ariaLabel={t("agentBar.pickAgent")}
            active={openKey === "agent"}
            hidden
            icon={<Box className="size-4" />}
          >
            <PickerSheet title={t("agentBar.pickModel")}>
              {modelLocked ? (
                <p className="px-2 py-1.5 text-[11px] text-muted-foreground">{t("agentBar.lockedAfterChat")}</p>
              ) : null}
              <PickerList
                items={textModels.map((m) => ({
                  id: m.modelId,
                  label: m.displayName,
                  selected: m.modelId === conversation?.agentModelId,
                }))}
                disabled={disabled || modelLocked}
                onSelect={(id) => {
                  onChange({ agentModelId: id });
                  setOpenKey(null);
                }}
              />
            </PickerSheet>
          </IconPicker>

          <IconPicker
            open={openKey === "mode"}
            onOpenChange={(o) => setOpenKey(o ? "mode" : null)}
            disabled={disabled}
            tooltip={t("agentBar.modeTip", { label: modeLabel })}
            ariaLabel={t("agentBar.pickMode")}
            active={openKey === "mode"}
            icon={<Layers className="size-4" />}
          >
            <PickerSheet title={t("agentBar.mode")}>
              <PickerList
                items={[
                  {
                    id: "auto",
                    label: t("agentBar.auto"),
                    description: t("agentBar.autoBody"),
                    selected: conversation?.executionMode === "auto",
                  },
                  {
                    id: "manual",
                    label: t("agentBar.manual"),
                    description: t("agentBar.manualBody"),
                    selected: (conversation?.executionMode ?? "manual") === "manual",
                  },
                ]}
                disabled={disabled}
                onSelect={(id) => {
                  onChange({ executionMode: id as ExecutionMode });
                  setOpenKey(null);
                }}
              />
            </PickerSheet>
          </IconPicker>

          <IconPicker
            open={openKey === "image"}
            onOpenChange={(o) => setOpenKey(o ? "image" : null)}
            disabled={disabled || !imageModels.length}
            tooltip={t("agentBar.imageTip", { label: imageLabel })}
            ariaLabel={t("agentBar.pickImage")}
            active={openKey === "image"}
            icon={<ImageIcon className="size-4" />}
          >
            <PickerSheet
              title={t("agentBar.imageModel")}
              trailing={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  disabled={disabled || !selectedImageModel}
                  onClick={() => setSettingsMedia("image")}
                  aria-label={t("agentBar.imageSettings")}
                >
                  <Settings className="size-3.5" />
                </Button>
              }
            >
              <PickerList
                items={imageModels.map((m) => ({
                  id: m.modelId,
                  label: m.displayName,
                  selected: m.modelId === conversation?.imageModelId,
                }))}
                disabled={disabled}
                onSelect={(id) => {
                  onChange({ imageModelId: id });
                  setOpenKey(null);
                }}
              />
            </PickerSheet>
          </IconPicker>

          <IconPicker
            open={openKey === "video"}
            onOpenChange={(o) => setOpenKey(o ? "video" : null)}
            disabled={disabled || !videoModels.length}
            tooltip={t("agentBar.videoTip", { label: videoLabel })}
            ariaLabel={t("agentBar.pickVideo")}
            active={openKey === "video"}
            icon={<Video className="size-4" />}
          >
            <PickerSheet
              title={t("agentBar.videoModel")}
              trailing={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  disabled={disabled || !selectedVideoModel}
                  onClick={() => setSettingsMedia("video")}
                  aria-label={t("agentBar.videoSettings")}
                >
                  <Settings className="size-3.5" />
                </Button>
              }
            >
              <PickerList
                items={videoModels.map((m) => ({
                  id: m.modelId,
                  label: m.displayName,
                  selected: m.modelId === conversation?.videoModelId,
                }))}
                disabled={disabled}
                onSelect={(id) => {
                  onChange({ videoModelId: id });
                  setOpenKey(null);
                }}
              />
            </PickerSheet>
          </IconPicker>

          <IconPicker
            open={openKey === "skill"}
            onOpenChange={(o) => {
              if (!o && skillSurfaceLocked) return;
              setOpenKey(o ? "skill" : null);
            }}
            disabled={disabled || !onSelectDraftSkill}
            tooltip={skillTooltip}
            ariaLabel={t("agentBar.pickSkill")}
            active={openKey === "skill" || Boolean(draftSkill?.skillId)}
            icon={<Sparkles className="size-4" />}
            contentClassName="w-96 p-0"
          >
            <PickerSheet>
              <SkillPickerContent
                officialSkills={officialSkills}
                userSkills={userSkills}
                draftSkillId={draftSkill?.skillId ?? null}
                disabled={disabled}
                onSelectSkill={(id) => {
                  if (!id) {
                    onClearDraftSkill?.();
                    return;
                  }
                  const skill =
                    officialSkills.find((s) => s.id === id) ??
                    userSkills.find((s) => s.id === id);
                  if (!onSelectDraftSkill) return;
                  onSelectDraftSkill({
                    skillId: id,
                    name: skill?.name ?? t("agentBar.importedSkill"),
                  });
                }}
                onRefresh={onSkillsRefresh ?? (() => undefined)}
                onSkillDeleted={onSkillDeleted}
                onClose={() => setOpenKey(null)}
                onBlockingOverlayChange={setSkillSurfaceLocked}
              />
            </PickerSheet>
          </IconPicker>
        </div>
      </TooltipProvider>
    </>
  );
}

/** @deprecated Prefer AgentComposerToolbar — kept for import compatibility. */
export const AgentSettingsBar = AgentComposerToolbar;

function IconPicker({
  open,
  onOpenChange,
  disabled,
  tooltip,
  ariaLabel,
  active,
  hidden,
  icon,
  children,
  contentClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  tooltip: string;
  ariaLabel: string;
  active?: boolean;
  /** Keep the picker mounted, but do not show its toolbar icon. */
  hidden?: boolean;
  icon: React.ReactNode;
  children: React.ReactNode;
  contentClassName?: string;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={disabled}
              aria-label={ariaLabel}
              className={cn(
                "size-8 rounded-full text-muted-foreground hover:bg-muted hover:text-foreground",
                active && "bg-muted text-foreground",
                hidden && "hidden",
              )}
            >
              {icon}
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-56 text-xs">
          {tooltip}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={10}
        className={cn(
          "border-border/80 bg-popover/95 shadow-xl backdrop-blur-sm",
          contentClassName ?? "w-72 p-0",
        )}
        onInteractOutside={preventPopoverDismissForNestedOverlay}
        onFocusOutside={preventPopoverDismissForNestedOverlay}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

function PickerSheet({
  title,
  trailing,
  children,
}: {
  title?: string;
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  const showHeader = Boolean(title || trailing);
  return (
    <div className="flex flex-col">
      {showHeader ? (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5">
          {title ? <span className="text-xs font-medium text-foreground">{title}</span> : <span />}
          {trailing}
        </div>
      ) : null}
      <div className="min-h-0">{children}</div>
    </div>
  );
}

function PickerList({
  items,
  disabled,
  onSelect,
}: {
  items: Array<{ id: string; label: string; description?: string; selected?: boolean }>;
  disabled?: boolean;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("flow");
  if (!items.length) {
    return <p className="px-2 py-3 text-center text-[11px] text-muted-foreground">{t("agentBar.noOptions")}</p>;
  }
  return (
    <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto p-1.5">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelect(item.id)}
            className={cn(
              "flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors",
              "hover:bg-muted/80 disabled:pointer-events-none disabled:opacity-50",
              item.selected && "bg-muted",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium text-foreground">{item.label}</span>
              {item.description ? (
                <span className="mt-0.5 block text-[10px] text-muted-foreground">
                  {item.description}
                </span>
              ) : null}
            </span>
            {item.selected ? (
              <span className="mt-0.5 shrink-0 text-[10px] text-primary">{t("agentBar.selected")}</span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}
