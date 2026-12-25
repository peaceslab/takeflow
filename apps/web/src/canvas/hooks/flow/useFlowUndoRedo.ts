"use client";

import { useEffect } from "react";
import { isFlowEditableTarget } from "@canvas/lib/flow/flow-paste-target";

interface UseFlowUndoRedoOptions {
  undo: () => void | Promise<boolean | void>;
  redo: () => void | Promise<boolean | void>;
  canUndo: boolean;
  canRedo: boolean;
  enabled?: boolean;
}

export function useFlowUndoRedo({
  undo,
  redo,
  canUndo,
  canRedo,
  enabled = true,
}: UseFlowUndoRedoOptions) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        isFlowEditableTarget(event.target) ||
        isFlowEditableTarget(document.activeElement)
      ) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === "z" && !event.shiftKey) {
        event.preventDefault();
        if (!canUndo) return;
        void undo();
        return;
      }
      if (
        ((event.ctrlKey || event.metaKey) && event.key === "y") ||
        ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "z")
      ) {
        event.preventDefault();
        if (!canRedo) return;
        void redo();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [undo, redo, canUndo, canRedo, enabled]);

  return { undo, redo, canUndo, canRedo };
}
