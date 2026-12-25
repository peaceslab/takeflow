export const COMPLIANCE_TUTORIAL_CAMPAIGN_KEY = "v1";
export const COMPLIANCE_TUTORIAL_DISMISS_KEY = `takeflow:compliance-tutorial-dismissed:${COMPLIANCE_TUTORIAL_CAMPAIGN_KEY}`;

export function isComplianceTutorialDismissed(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof window !==
    "undefined"
    ? window.localStorage
    : null,
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(COMPLIANCE_TUTORIAL_DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export function setComplianceTutorialDismissed(
  dismissed: boolean,
  storage:
    | Pick<Storage, "setItem" | "removeItem">
    | null
    | undefined = typeof window !== "undefined" ? window.localStorage : null,
): void {
  if (!storage) return;
  try {
    if (dismissed) {
      storage.setItem(COMPLIANCE_TUTORIAL_DISMISS_KEY, "1");
    } else {
      storage.removeItem(COMPLIANCE_TUTORIAL_DISMISS_KEY);
    }
  } catch {
    // ignore quota / private mode
  }
}
