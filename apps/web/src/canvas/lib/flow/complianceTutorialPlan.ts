export type ComplianceTutorialOpenPlan =
  | { kind: "open-menu" }
  | { kind: "show-tutorial"; nodeId: string };

export type ComplianceTutorialCloseAction = "confirm" | "dismiss";

export function resolveComplianceTutorialOpenPlan(input: {
  dismissed: boolean;
  nodeId: string;
}): ComplianceTutorialOpenPlan {
  if (input.dismissed) return { kind: "open-menu" };
  return { kind: "show-tutorial", nodeId: input.nodeId };
}

export function resolveComplianceTutorialCloseEffect(input: {
  pendingNodeId: string | null;
  dontShowAgain: boolean;
  action: ComplianceTutorialCloseAction;
}): {
  persistDismissed: boolean;
  openMenuNodeId: string | null;
} {
  if (!input.pendingNodeId) {
    return { persistDismissed: false, openMenuNodeId: null };
  }
  return {
    persistDismissed: input.dontShowAgain,
    openMenuNodeId:
      input.action === "confirm" ? input.pendingNodeId : null,
  };
}
