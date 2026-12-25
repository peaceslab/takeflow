"use client";

import { useTranslations } from "next-intl";

import { useState } from "react";
import { Puzzle, X } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import { cn } from "@canvas/lib/utils";
import type { AgentSkill } from "@canvas/lib/api/agent";
import type { DraftSkillSelection } from "@canvas/lib/agent/composer-draft";
import { preventPopoverDismissForNestedOverlay } from "@canvas/lib/agent/popover-nested-overlay";
import { SkillPickerContent } from "./SkillPickerContent";

/**
 * Composer-domain Skill strip (S1).
 * Writes draft skill only — does not PATCH Conversation Skill binding.
 * Empty → null (no height). Use the picker trigger to set a draft skill.
 */
export function AgentSkillStrip({
  selectedSkill,
  officialSkills,
  userSkills,
  onSelect,
  onClear,
  onSkillsRefresh,
  onSkillDeleted,
  disabled,
}: {
  selectedSkill: DraftSkillSelection | null;
  officialSkills: AgentSkill[];
  userSkills: AgentSkill[];
  onSelect: (skill: DraftSkillSelection) => void;
  onClear: () => void;
  onSkillsRefresh?: () => Promise<unknown> | void;
  onSkillDeleted?: (skillId: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);
  const [surfaceLocked, setSurfaceLocked] = useState(false);

  if (!selectedSkill) {
    return null;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 pt-1.5">
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (!next && surfaceLocked) return;
          setOpen(next);
        }}
      >
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="group relative inline-flex h-7 max-w-28 shrink-0 items-center gap-1.5 rounded-md border border-border/80 bg-transparent py-0.5 pl-1.5 pr-2.5 text-xs">
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex min-w-0 items-center gap-1.5"
                    disabled={disabled}
                  >
                    <Puzzle className="size-3.5 shrink-0 text-orange-500" />
                    <span className="min-w-0 truncate font-medium">
                      {selectedSkill.name}
                    </span>
                  </button>
                </PopoverTrigger>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={t("skill.clear")}
                  className={cn(
                    "absolute -right-1 -top-1 z-10 flex size-4 items-center justify-center rounded-full",
                    "bg-black text-white",
                    "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100",
                    "focus-visible:opacity-100 disabled:pointer-events-none",
                  )}
                  onClick={() => onClear()}
                >
                  <X className="size-2.5" strokeWidth={3} />
                </button>
              </div>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-xs text-xs">
              <p className="font-medium">{selectedSkill.name}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <PopoverContent
          align="start"
          className="w-80 p-0"
          onInteractOutside={preventPopoverDismissForNestedOverlay}
          onFocusOutside={preventPopoverDismissForNestedOverlay}
        >
          <SkillPickerContent
            officialSkills={officialSkills}
            userSkills={userSkills}
            draftSkillId={selectedSkill.skillId}
            disabled={disabled}
            onSelectSkill={(id) => {
              if (!id) {
                onClear();
                setOpen(false);
                return;
              }
              const skill =
                officialSkills.find((s) => s.id === id) ??
                userSkills.find((s) => s.id === id);
              onSelect({ skillId: id, name: skill?.name ?? t("skill.imported") });
              setOpen(false);
            }}
            onRefresh={onSkillsRefresh ?? (() => undefined)}
            onSkillDeleted={onSkillDeleted}
            onClose={() => setOpen(false)}
            onBlockingOverlayChange={setSurfaceLocked}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/** Compact draft-skill picker for the composer toolbar (does not touch Conversation). */
export function AgentComposerDraftSkillButton({
  draftSkillId,
  officialSkills,
  userSkills,
  onSelect,
  onClear,
  onSkillsRefresh,
  onSkillDeleted,
  disabled,
}: {
  draftSkillId: string | null;
  officialSkills: AgentSkill[];
  userSkills: AgentSkill[];
  onSelect: (skill: DraftSkillSelection) => void;
  onClear: () => void;
  onSkillsRefresh?: () => Promise<unknown> | void;
  onSkillDeleted?: (skillId: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);
  const [surfaceLocked, setSurfaceLocked] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next && surfaceLocked) return;
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={cn(
            "size-8 shrink-0 rounded-full",
            draftSkillId && "text-orange-500",
          )}
          disabled={disabled}
          aria-label={t("skill.round")}
        >
          <Puzzle className="size-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 p-0"
        onInteractOutside={preventPopoverDismissForNestedOverlay}
        onFocusOutside={preventPopoverDismissForNestedOverlay}
      >
        <SkillPickerContent
          officialSkills={officialSkills}
          userSkills={userSkills}
          draftSkillId={draftSkillId}
          disabled={disabled}
          onSelectSkill={(id) => {
            if (!id) {
              onClear();
              setOpen(false);
              return;
            }
            const skill =
              officialSkills.find((s) => s.id === id) ??
              userSkills.find((s) => s.id === id);
            onSelect({ skillId: id, name: skill?.name ?? t("skill.imported") });
            setOpen(false);
          }}
          onRefresh={onSkillsRefresh ?? (() => undefined)}
          onSkillDeleted={onSkillDeleted}
          onClose={() => setOpen(false)}
          onBlockingOverlayChange={setSurfaceLocked}
        />
      </PopoverContent>
    </Popover>
  );
}
