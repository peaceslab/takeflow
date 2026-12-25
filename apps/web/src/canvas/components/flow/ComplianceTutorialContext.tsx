"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ComplianceTutorialDialog } from "@canvas/components/flow/ComplianceTutorialDialog";
import {
  isComplianceTutorialDismissed,
  setComplianceTutorialDismissed,
} from "@canvas/lib/flow/complianceTutorialDismissed";
import {
  resolveComplianceTutorialCloseEffect,
  resolveComplianceTutorialOpenPlan,
} from "@canvas/lib/flow/complianceTutorialPlan";

type ComplianceTutorialContextValue = {
  requestShieldClick: (nodeId: string) => "open-menu" | "blocked";
  menuNodeIdToOpen: string | null;
  acknowledgeMenuOpened: (nodeId: string) => void;
};

const ComplianceTutorialContext =
  createContext<ComplianceTutorialContextValue | null>(null);

export function useComplianceTutorial() {
  return useContext(ComplianceTutorialContext);
}

export function ComplianceTutorialProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [pendingNodeId, setPendingNodeId] = useState<string | null>(null);
  const [menuNodeIdToOpen, setMenuNodeIdToOpen] = useState<string | null>(null);

  const requestShieldClick = useCallback((nodeId: string) => {
    const plan = resolveComplianceTutorialOpenPlan({
      dismissed: isComplianceTutorialDismissed(),
      nodeId,
    });
    if (plan.kind === "open-menu") return "open-menu" as const;
    setPendingNodeId(plan.nodeId);
    setTutorialOpen(true);
    return "blocked" as const;
  }, []);

  const acknowledgeMenuOpened = useCallback((nodeId: string) => {
    setMenuNodeIdToOpen((current) => (current === nodeId ? null : current));
  }, []);

  const value = useMemo(
    () => ({
      requestShieldClick,
      menuNodeIdToOpen,
      acknowledgeMenuOpened,
    }),
    [requestShieldClick, menuNodeIdToOpen, acknowledgeMenuOpened],
  );

  return (
    <ComplianceTutorialContext.Provider value={value}>
      {children}
      <ComplianceTutorialDialog
        open={tutorialOpen}
        onOpenChange={(next) => {
          if (next) setTutorialOpen(true);
        }}
        onClose={({ action, dontShowAgain }) => {
          const effect = resolveComplianceTutorialCloseEffect({
            pendingNodeId,
            dontShowAgain,
            action,
          });
          setTutorialOpen(false);
          setPendingNodeId(null);
          if (effect.persistDismissed) {
            setComplianceTutorialDismissed(true);
          }
          setMenuNodeIdToOpen(effect.openMenuNodeId);
        }}
      />
    </ComplianceTutorialContext.Provider>
  );
}
