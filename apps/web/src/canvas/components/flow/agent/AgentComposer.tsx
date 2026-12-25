"use client";

import { useTranslations } from "next-intl";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Square } from "lucide-react";
import { Button } from "@canvas/components/ui/button";
import { Textarea } from "@canvas/components/ui/textarea";
import { cn } from "@canvas/lib/utils";
import { stopButtonMode } from "@canvas/lib/agent/cancel-flow";
import type { AgentRunUiStatus } from "@canvas/hooks/agent/useAgentRunStream";
import type {
  AgentBootstrapModel,
  AgentConversation,
  AgentSkill,
} from "@canvas/lib/api/agent";
import type { DraftAttachment } from "@canvas/lib/agent/message-attachments";
import type { DraftNodeContext, DraftSkillSelection } from "@canvas/lib/agent/composer-draft";
import type { Asset } from "@canvas/types/asset";
import {
  AgentComposerToolbar,
  type AgentSettingsPatch,
} from "./AgentSettingsBar";
import { AgentAttachmentStrip } from "./AgentAttachmentStrip";
import { AgentAttachmentMenu } from "./AgentAttachmentMenu";
import { AgentNodeReferenceStrip } from "./AgentNodeReferenceStrip";
import { AgentSkillStrip } from "./AgentSkillStrip";

export function AgentComposer({
  value,
  onChange,
  onSend,
  onStop,
  disabled,
  sendBlocked,
  runStatus,
  activeRunId,
  conversation,
  textModels,
  imageModels,
  videoModels,
  officialSkills,
  userSkills,
  onSettingsChange,
  onSkillsRefresh,
  onSkillDeleted,
  settingsDisabled,
  settingsSavingHint,
  nodes = [],
  onRemoveNode,
  attachments = [],
  attachmentsCanSend = true,
  onRemoveAttachment,
  onReorderAttachments,
  onUploadAttachmentFile,
  onSelectLibraryAsset,
  draftSkill = null,
  onSelectDraftSkill,
  onClearDraftSkill,
  projectId,
  createRunOutcomeUnknown = false,
  createRunBlocked = false,
  createRunBlockedMessage,
}: {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  disabled?: boolean;
  sendBlocked?: boolean;
  runStatus: AgentRunUiStatus;
  activeRunId?: string | null;
  conversation: AgentConversation | null;
  textModels: AgentBootstrapModel[];
  imageModels: AgentBootstrapModel[];
  videoModels: AgentBootstrapModel[];
  officialSkills: AgentSkill[];
  userSkills: AgentSkill[];
  onSettingsChange: (patch: AgentSettingsPatch) => void;
  onSkillsRefresh?: () => Promise<unknown> | void;
  onSkillDeleted?: (skillId: string) => void;
  settingsDisabled?: boolean;
  settingsSavingHint?: string | null;
  nodes?: DraftNodeContext[];
  onRemoveNode?: (nodeId: string) => void;
  attachments?: DraftAttachment[];
  attachmentsCanSend?: boolean;
  onRemoveAttachment?: (attachmentId: string) => void;
  onReorderAttachments?: (orderedAttachmentIds: string[]) => void;
  onUploadAttachmentFile?: (file: File) => Promise<void> | void;
  onSelectLibraryAsset?: (asset: Asset) => void;
  draftSkill?: DraftSkillSelection | null;
  onSelectDraftSkill?: (skill: DraftSkillSelection) => void;
  onClearDraftSkill?: () => void;
  projectId?: string | null;
  createRunOutcomeUnknown?: boolean;
  createRunBlocked?: boolean;
  createRunBlockedMessage?: string;
}) {
  const t = useTranslations("flow");
  const waitingAction = runStatus === "awaiting_action_result";
  const awaitingInput = runStatus === "awaiting_input";
  // A live run blocks sending, but the field stays editable so the caret is not
  // dropped. Maintenance and an unconfirmed send still lock it.
  const draftLocked = Boolean(disabled || createRunOutcomeUnknown || createRunBlocked);
  const inputDisabled = Boolean(draftLocked || sendBlocked);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const restoreInputFocusRef = useRef(false);
  const [focusRequest, setFocusRequest] = useState(0);

  const rememberInputFocus = () => {
    restoreInputFocusRef.current = true;
    setFocusRequest((n) => n + 1);
  };

  useEffect(() => {
    if (!restoreInputFocusRef.current || draftLocked) return;
    textareaRef.current?.focus();
    restoreInputFocusRef.current = false;
  }, [draftLocked, focusRequest]);
  const stopMode = stopButtonMode(runStatus, activeRunId ?? null);
  const showStopChrome = stopMode !== "hidden";
  const canSend = createRunOutcomeUnknown
    ? !disabled && !sendBlocked
    : !inputDisabled && Boolean(value.trim()) && attachmentsCanSend;

  return (
    <div className="border-t border-border/60 bg-card p-3">
      {createRunOutcomeUnknown ? (
        <p className="mb-2 text-xs text-amber-700 dark:text-amber-400">
          {t("composer.pending")}
        </p>
      ) : null}
      {createRunBlocked && createRunBlockedMessage ? (
        <p className="mb-2 text-xs text-muted-foreground">{createRunBlockedMessage}</p>
      ) : null}
      {settingsSavingHint ? (
        <p className="mb-2 text-xs text-muted-foreground">{settingsSavingHint}</p>
      ) : null}
      {waitingAction ? (
        <p className="mb-2 text-xs text-muted-foreground">
          {t("composer.waiting")}
        </p>
      ) : null}
      {awaitingInput ? (
        <p className="mb-2 text-xs text-muted-foreground">{t("composer.confirmFirst")}</p>
      ) : null}
      {stopMode === "starting" ? (
        <p className="mb-2 text-xs text-muted-foreground">{t("composer.starting")}</p>
      ) : null}
      {stopMode === "stopping" ? (
        <p className="mb-2 text-xs text-muted-foreground">{t("composer.stopping")}</p>
      ) : null}

      <div
        className={cn(
          "rounded-2xl border border-border/70 bg-muted/40 shadow-sm",
          "focus-within:border-border focus-within:bg-muted/50",
        )}
      >
        {onRemoveNode ? (
          <AgentNodeReferenceStrip
            nodes={nodes}
            onRemove={onRemoveNode}
            disabled={inputDisabled}
          />
        ) : null}

        {onRemoveAttachment && onReorderAttachments ? (
          <AgentAttachmentStrip
            attachments={attachments}
            onRemove={onRemoveAttachment}
            onReorder={onReorderAttachments}
            disabled={inputDisabled}
          />
        ) : null}

        {onSelectDraftSkill && onClearDraftSkill ? (
          <AgentSkillStrip
            selectedSkill={draftSkill}
            officialSkills={officialSkills}
            userSkills={userSkills}
            onSelect={onSelectDraftSkill}
            onClear={onClearDraftSkill}
            onSkillsRefresh={onSkillsRefresh}
            onSkillDeleted={onSkillDeleted}
            disabled={inputDisabled || settingsDisabled}
          />
        ) : null}

        <Textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("composer.placeholder")}
          className={cn(
            "min-h-[4.5rem] resize-none border-0 bg-transparent px-3.5 pb-1 shadow-none",
            "focus-visible:ring-0 focus-visible:ring-offset-0",
            "placeholder:text-muted-foreground/70",
            nodes.length || attachments.length || draftSkill ? "pt-1" : "pt-3",
          )}
          disabled={draftLocked}
          onBlur={() => {
            // Disabling the field drops the caret. Keep the restore request
            // so focus returns when the field unlocks.
            if (textareaRef.current?.disabled) {
              restoreInputFocusRef.current = true;
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && canSend) {
              e.preventDefault();
              rememberInputFocus();
              onSend();
            }
          }}
        />

        <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-0.5">
          <div className="flex min-w-0 items-center gap-0.5">
            {onUploadAttachmentFile && onSelectLibraryAsset ? (
              <AgentAttachmentMenu
                disabled={inputDisabled}
                projectId={projectId}
                onUploadFile={onUploadAttachmentFile}
                onSelectAsset={onSelectLibraryAsset}
              />
            ) : null}
            <AgentComposerToolbar
              conversation={conversation}
              textModels={textModels}
              imageModels={imageModels}
              videoModels={videoModels}
              officialSkills={officialSkills}
              userSkills={userSkills}
              disabled={settingsDisabled}
              onSkillsRefresh={onSkillsRefresh}
              onSkillDeleted={onSkillDeleted}
              draftSkill={draftSkill}
              onSelectDraftSkill={onSelectDraftSkill}
              onClearDraftSkill={onClearDraftSkill}
              onChange={onSettingsChange}
            />
          </div>

          <div className="flex items-center gap-1.5">
            {showStopChrome || waitingAction ? (
              <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            ) : null}
            {showStopChrome ? (
              <Button
                type="button"
                size="icon"
                variant="secondary"
                className="size-9 rounded-full"
                disabled={stopMode !== "stop"}
                onClick={onStop}
                aria-label={stopMode === "stopping" ? t("composer.stopping") : t("composer.stop")}
              >
                <Square className="size-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon"
                className={cn(
                  "size-9 rounded-full border border-zinc-200 bg-white text-black shadow-sm hover:bg-zinc-50",
                  !canSend && "opacity-40",
                )}
                disabled={!canSend}
                onClick={() => {
                  rememberInputFocus();
                  onSend();
                }}
                aria-label={t("composer.send")}
              >
                <ArrowUp className="size-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
