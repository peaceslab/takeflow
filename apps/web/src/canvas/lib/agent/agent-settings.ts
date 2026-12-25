import { DEFAULT_AGENT_CONVERSATION_TITLE } from "@canvas/lib/agent/conversation-title";

export function agentSettingsSeenKey(userId: string): string {
  return `agent-settings-seen:${userId}`;
}

export function hasSeenAgentSettings(userId: string | null | undefined): boolean {
  if (!userId) return false;
  try {
    return window.localStorage.getItem(agentSettingsSeenKey(userId)) === "1";
  } catch {
    return false;
  }
}

export function markAgentSettingsSeen(userId: string): void {
  try {
    window.localStorage.setItem(agentSettingsSeenKey(userId), "1");
  } catch {
    return;
  }
}

export function resolveAgentEntryAction(input: {
  canOpenAgent: boolean;
  userId: string | null | undefined;
  seen: boolean;
}): "coming-soon" | "open-settings" | "toggle-panel" {
  if (!input.canOpenAgent) return "coming-soon";
  if (!input.userId) return "toggle-panel";
  if (!input.seen) return "open-settings";
  return "toggle-panel";
}

export function resolveSettingsDismiss(seen: boolean): { markSeen: boolean; openPanel: boolean } {
  if (seen) return { markSeen: false, openPanel: false };
  return { markSeen: true, openPanel: true };
}

export function parseAgentBudgetThreshold(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number(trimmed);
  if (value < 1 || value > 1_000_000) return null;
  return value;
}

export function shouldAckAgentBudget(input: { shouldRemind: boolean }): boolean {
  return input.shouldRemind;
}

export function shouldSendAgentNotification(input: {
  enabled: boolean;
  permission: NotificationPermission | "unsupported";
  panelOpen: boolean;
  documentHidden: boolean;
}): boolean {
  return (
    input.enabled &&
    input.permission === "granted" &&
    (!input.panelOpen || input.documentHidden)
  );
}

export function executionModeForNewConversation(
  settings: { defaultExecutionMode?: "auto" | "manual" } | undefined,
): "auto" | "manual" {
  return settings?.defaultExecutionMode ?? "manual";
}

export function mergeSavedAgentUserSettings<T extends {
  defaultExecutionMode: "auto" | "manual";
  browserNotificationsEnabled: boolean;
  notificationSoundEnabled: boolean;
}>(
  current: T | undefined,
  patch: {
    defaultExecutionMode?: "auto" | "manual";
    browserNotificationsEnabled?: boolean;
    notificationSoundEnabled?: boolean;
  },
  saved: T,
): T {
  const next = { ...(current ?? saved) };
  if (patch.defaultExecutionMode !== undefined) {
    next.defaultExecutionMode = saved.defaultExecutionMode;
  }
  if (patch.browserNotificationsEnabled !== undefined) {
    next.browserNotificationsEnabled = saved.browserNotificationsEnabled;
  }
  if (
    patch.notificationSoundEnabled !== undefined ||
    patch.browserNotificationsEnabled === false
  ) {
    next.notificationSoundEnabled = saved.notificationSoundEnabled;
  }
  if (!next.browserNotificationsEnabled) next.notificationSoundEnabled = false;
  return next;
}

export function mergeSavedAgentBudget<T extends {
  enabled: boolean;
  thresholdCredits: number;
  remindedThreshold: number | null;
  spentCents: number;
  shouldRemind: boolean;
  canEdit: boolean;
}>(
  current: T | undefined,
  patch: {
    enabled?: boolean;
    thresholdCredits?: number;
    remindedThreshold?: number | null;
  },
  saved: T,
): T {
  const next = { ...(current ?? saved), spentCents: saved.spentCents, canEdit: saved.canEdit };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.thresholdCredits !== undefined) {
    next.thresholdCredits = patch.thresholdCredits;
    next.remindedThreshold = null;
  }
  if (
    patch.remindedThreshold !== undefined &&
    patch.thresholdCredits === undefined &&
    patch.remindedThreshold === next.thresholdCredits
  ) {
    next.remindedThreshold = patch.remindedThreshold;
  }
  next.shouldRemind =
    next.enabled &&
    next.spentCents >= next.thresholdCredits * 100 &&
    next.remindedThreshold !== next.thresholdCredits;
  return next;
}

export function agentNotificationBody(
  title: string | null | undefined,
  fallback: string,
): string {
  const trimmed = title?.trim() ?? "";
  if (!trimmed || trimmed === DEFAULT_AGENT_CONVERSATION_TITLE) return fallback;
  return trimmed;
}

/** 通知声音开着时交给系统提示音；关掉时只出通知条。 */
export function agentNotificationOptions(input: {
  body: string;
  soundEnabled: boolean;
}): { body: string; silent: boolean } {
  return {
    body: input.body,
    silent: !input.soundEnabled,
  };
}
