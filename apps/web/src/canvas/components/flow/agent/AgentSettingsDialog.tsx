"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Info, Pencil, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@canvas/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@canvas/components/ui/dialog";
import { Input } from "@canvas/components/ui/input";
import { Separator } from "@canvas/components/ui/separator";
import { Switch } from "@canvas/components/ui/switch";
import {
  useAgentUserSettings,
  usePatchAgentUserSettings,
} from "@canvas/hooks/agent/useAgentUserSettings";
import {
  useAgentProjectBudget,
  usePatchAgentProjectBudget,
} from "@canvas/hooks/flow/useAgentProjectBudget";
import { acknowledgeAgentBudget } from "@canvas/lib/agent/acknowledge-agent-budget";
import { parseAgentBudgetThreshold } from "@canvas/lib/agent/agent-settings";
import { cn, formatCredits } from "@canvas/lib/utils";

import type {
  AgentUserSettings,
  AgentUserSettingsPatch,
} from "@canvas/lib/api/agent";

const DEFAULT_USER_SETTINGS: AgentUserSettings = {
  defaultExecutionMode: "manual",
  browserNotificationsEnabled: false,
  notificationSoundEnabled: false,
};

interface BudgetFormState {
  enabled: boolean;
  thresholdCredits: number;
  canEdit: boolean;
}

const settingSwitchClassName =
  "data-[state=unchecked]:bg-white/25 data-[state=checked]:bg-white [&>span]:bg-white data-[state=checked]:[&>span]:bg-neutral-900";

const FALLBACK_BUDGET: BudgetFormState = {
  enabled: true,
  thresholdCredits: 1000,
  canEdit: false,
};

export interface AgentSettingsFormProps {
  autoGenerate: boolean;
  budgetEnabled: boolean;
  thresholdCredits: number;
  canEdit: boolean;
  browserNotificationsEnabled: boolean;
  notificationSoundEnabled: boolean;
  onAutoGenerate: (value: boolean) => void;
  onBudgetEnabled: (value: boolean) => void;
  onThreshold: (value: number) => void;
  onBrowserNotifications: (value: boolean) => void;
  onSound: (value: boolean) => void;
  onDismiss: () => void;
}

function agentSettingsPortalContainer(): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined;
  // The node test renders into #root. The app has no such node, so the dialog portals to document.body.
  return document.getElementById("root") ?? undefined;
}

export function AgentSettingsForm({
  autoGenerate,
  budgetEnabled,
  thresholdCredits,
  canEdit,
  browserNotificationsEnabled,
  notificationSoundEnabled,
  onAutoGenerate,
  onBudgetEnabled,
  onThreshold,
  onBrowserNotifications,
  onSound,
  onDismiss,
}: AgentSettingsFormProps) {
  const t = useTranslations("flow");
  const tShell = useTranslations("shell");
  const thresholdInputRef = useRef<HTMLInputElement>(null);
  const [thresholdDraft, setThresholdDraft] = useState(
    String(thresholdCredits),
  );
  const [trackedThreshold, setTrackedThreshold] = useState(thresholdCredits);
  if (thresholdCredits !== trackedThreshold) {
    setTrackedThreshold(thresholdCredits);
    setThresholdDraft(String(thresholdCredits));
  }

  function commitThreshold(raw: string) {
    const parsed = parseAgentBudgetThreshold(raw);
    if (parsed === null) {
      setThresholdDraft(String(thresholdCredits));
      return;
    }
    setThresholdDraft(String(parsed));
    if (parsed !== thresholdCredits) onThreshold(parsed);
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
    >
      <DialogPortal container={agentSettingsPortalContainer()}>
        <DialogOverlay />
        <DialogPrimitive.Content
          className={cn(
            "fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2 border border-white/10 bg-muted p-5 text-foreground shadow-lg duration-200 outline-none sm:rounded-2xl",
            "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95",
          )}
        >
          <DialogHeader className="space-y-0 text-left">
            <DialogTitle className="text-base font-semibold tracking-normal">
              {t("agentSettings.title")}
            </DialogTitle>
          </DialogHeader>

          <div className="mt-4 flex items-start gap-2 rounded-lg bg-white/10 px-3 py-2.5">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <DialogDescription className="text-sm leading-5 text-foreground">
              {t("agentSettings.billing")}
            </DialogDescription>
          </div>

          <p className="mb-3 mt-5 text-xs text-neutral-500">
            {t("agentSettings.sectionGenerate")}
          </p>
          <div className="space-y-4">
            <SettingRow
              title={t("agentSettings.autoTitle")}
              body={t("agentSettings.autoBody")}
              control={
                <Switch
                  className={settingSwitchClassName}
                  data-agent-setting="auto"
                  checked={autoGenerate}
                  onCheckedChange={onAutoGenerate}
                  aria-label={t("agentSettings.autoTitle")}
                />
              }
            />

            <SettingRow
              title={t("agentSettings.budgetTitle")}
              body={t("agentSettings.budgetBody")}
              control={
                <Switch
                  className={settingSwitchClassName}
                  data-agent-setting="budget"
                  checked={budgetEnabled}
                  disabled={!canEdit}
                  onCheckedChange={onBudgetEnabled}
                  aria-label={t("agentSettings.budgetTitle")}
                />
              }
            />

            <div className="flex items-center justify-between gap-4">
              <label
                htmlFor="agent-budget-threshold"
                className="text-sm font-medium"
              >
                {t("agentSettings.threshold")}
              </label>
              <div className="flex items-center gap-1.5">
                <Input
                  ref={thresholdInputRef}
                  id="agent-budget-threshold"
                  data-agent-setting="threshold"
                  className="h-8 w-24 border-0 bg-transparent p-0 text-right text-sm shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 disabled:opacity-100"
                  inputMode="numeric"
                  autoComplete="off"
                  disabled={!canEdit}
                  value={thresholdDraft}
                  aria-label={t("agentSettings.threshold")}
                  onChange={(event) => {
                    setThresholdDraft(event.target.value);
                  }}
                  onBlur={(event) => {
                    commitThreshold(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    event.currentTarget.blur();
                  }}
                />
                <button
                  type="button"
                  className="text-neutral-400 disabled:opacity-40"
                  disabled={!canEdit}
                  aria-label={t("agentSettings.editThreshold")}
                  onClick={() => thresholdInputRef.current?.focus()}
                >
                  <Pencil className="size-3.5" />
                </button>
              </div>
            </div>
          </div>

          <Separator className="my-4 bg-white/10" />

          <p className="mb-3 text-xs text-neutral-500">
            {t("agentSettings.sectionNotify")}
          </p>
          <div className="space-y-4">
            <SettingRow
              title={t("agentSettings.notifyTitle")}
              body={t("agentSettings.notifyBody")}
              control={
                <Switch
                  className={settingSwitchClassName}
                  data-agent-setting="notify"
                  checked={browserNotificationsEnabled}
                  onCheckedChange={onBrowserNotifications}
                  aria-label={t("agentSettings.notifyTitle")}
                />
              }
            />

            <SettingRow
              title={t("agentSettings.soundTitle")}
              body={t("agentSettings.soundBody")}
              control={
                <Switch
                  className={settingSwitchClassName}
                  data-agent-setting="sound"
                  checked={notificationSoundEnabled}
                  disabled={!browserNotificationsEnabled}
                  onCheckedChange={onSound}
                  aria-label={t("agentSettings.soundTitle")}
                />
              }
            />
          </div>

          <DialogFooter className="mt-5">
            <Button
              type="button"
              data-agent-setting="done"
              className="bg-white text-black hover:bg-white/90"
              onClick={onDismiss}
            >
              {t("agentSettings.done")}
            </Button>
          </DialogFooter>

          <DialogClose className="absolute right-5 top-5 rounded-sm text-foreground opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-0">
            <X className="size-4" />
            <span className="sr-only">{tShell("close")}</span>
          </DialogClose>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}

function SettingRow({
  title,
  body,
  control,
}: {
  title: string;
  body: string;
  control: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium leading-5">{title}</p>
        <p className="text-xs leading-5 text-neutral-400">{body}</p>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export interface AgentSettingsDialogProps {
  open: boolean;
  projectId: string | null;
  onDismiss: () => void;
}

export function AgentSettingsDialog({
  open,
  projectId,
  onDismiss,
}: AgentSettingsDialogProps) {
  const t = useTranslations("flow");
  const userQuery = useAgentUserSettings(open);
  const budgetQuery = useAgentProjectBudget(projectId, open);
  const patchUser = usePatchAgentUserSettings();
  const patchBudget = usePatchAgentProjectBudget(projectId);
  const [settingsDraft, setSettingsDraft] = useState<AgentUserSettings | null>(
    null,
  );
  const [budgetDraft, setBudgetDraft] = useState<BudgetFormState | null>(null);
  const [trackedOpen, setTrackedOpen] = useState(open);
  const [trackedProjectId, setTrackedProjectId] = useState(projectId);
  if (open !== trackedOpen) {
    setTrackedOpen(open);
    if (!open) {
      setSettingsDraft(null);
      setBudgetDraft(null);
    }
  }
  if (projectId !== trackedProjectId) {
    setTrackedProjectId(projectId);
    setBudgetDraft(null);
  }

  const userSettled = userQuery.isSuccess || userQuery.isError;
  const serverSettings =
    userQuery.isError || !userQuery.data
      ? DEFAULT_USER_SETTINGS
      : userQuery.data;
  const settings = settingsDraft ?? serverSettings;
  const serverBudget = budgetQuery.data
    ? {
        enabled: budgetQuery.data.enabled,
        thresholdCredits: budgetQuery.data.thresholdCredits,
        canEdit: budgetQuery.data.canEdit,
      }
    : FALLBACK_BUDGET;
  const budget = budgetDraft ?? serverBudget;
  const queryClient = useQueryClient();
  const ackedRemindThresholdRef = useRef<number | null>(null);
  const settingsSaveSeq = useRef(0);
  const budgetSaveSeq = useRef(0);

  useEffect(() => {
    if (!open || !projectId) {
      ackedRemindThresholdRef.current = null;
      return;
    }
    const data = budgetQuery.data;
    if (!data?.shouldRemind) return;
    if (ackedRemindThresholdRef.current === data.thresholdCredits) return;
    ackedRemindThresholdRef.current = data.thresholdCredits;
    void acknowledgeAgentBudget(
      data,
      projectId,
      t("agentSettings.remind", {
        spent: formatCredits(data.spentCents, 0),
        threshold: data.thresholdCredits,
      }),
      queryClient,
    ).catch(() => {
      if (ackedRemindThresholdRef.current === data.thresholdCredits) {
        ackedRemindThresholdRef.current = null;
      }
    });
  }, [budgetQuery.data, open, projectId, queryClient, t]);

  async function persistUser(
    patch: AgentUserSettingsPatch,
    optimistic: Partial<AgentUserSettings>,
  ) {
    if (!userSettled) return;
    const seq = ++settingsSaveSeq.current;
    setSettingsDraft((current) => ({ ...(current ?? serverSettings), ...optimistic }));
    try {
      await patchUser.mutateAsync(patch);
      if (settingsSaveSeq.current === seq) setSettingsDraft(null);
    } catch {
      if (settingsSaveSeq.current === seq) {
        setSettingsDraft(null);
        toast.error(t("agentSettings.saveFailed"));
      }
    }
  }

  async function persistBudget(
    patch: { enabled?: boolean; thresholdCredits?: number },
    optimistic: Partial<BudgetFormState>,
  ) {
    if (!projectId || !budget.canEdit) return;
    const seq = ++budgetSaveSeq.current;
    setBudgetDraft((current) => ({ ...(current ?? serverBudget), ...optimistic }));
    try {
      await patchBudget.mutateAsync(patch);
      if (budgetSaveSeq.current === seq) setBudgetDraft(null);
    } catch {
      if (budgetSaveSeq.current === seq) {
        setBudgetDraft(null);
        toast.error(t("agentSettings.saveFailed"));
      }
    }
  }

  async function handleBrowserNotifications(next: boolean) {
    if (!userSettled) return;
    if (next) {
      const permission = await requestBrowserNotificationPermission();
      if (permission !== "granted") {
        toast.error(t("agentSettings.permissionDenied"));
        return;
      }
      await persistUser(
        { browserNotificationsEnabled: true },
        { browserNotificationsEnabled: true },
      );
      return;
    }
    await persistUser(
      { browserNotificationsEnabled: false, notificationSoundEnabled: false },
      { browserNotificationsEnabled: false, notificationSoundEnabled: false },
    );
  }

  if (!open) return null;

  return (
    <AgentSettingsForm
      autoGenerate={settings.defaultExecutionMode === "auto"}
      budgetEnabled={budget.enabled}
      thresholdCredits={budget.thresholdCredits}
      canEdit={budget.canEdit}
      browserNotificationsEnabled={settings.browserNotificationsEnabled}
      notificationSoundEnabled={settings.notificationSoundEnabled}
      onAutoGenerate={(next) => {
        void persistUser(
          { defaultExecutionMode: next ? "auto" : "manual" },
          { defaultExecutionMode: next ? "auto" : "manual" },
        );
      }}
      onBudgetEnabled={(next) => {
        void persistBudget({ enabled: next }, { enabled: next });
      }}
      onThreshold={(next) => {
        void persistBudget(
          { thresholdCredits: next },
          { thresholdCredits: next },
        );
      }}
      onBrowserNotifications={(next) => {
        void handleBrowserNotifications(next);
      }}
      onSound={(next) => {
        if (!settings.browserNotificationsEnabled) return;
        void persistUser(
          { notificationSoundEnabled: next },
          { notificationSoundEnabled: next },
        );
      }}
      onDismiss={onDismiss}
    />
  );
}

async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | "denied"
> {
  if (
    typeof Notification === "undefined" ||
    typeof Notification.requestPermission !== "function"
  ) {
    return "denied";
  }
  try {
    const result = await Notification.requestPermission();
    return result === "granted" || result === "default" ? result : "denied";
  } catch {
    return "denied";
  }
}
