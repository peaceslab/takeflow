import { useState } from "react";

// Keep local keystrokes independent of the graph. External edits and undo
// must also reach the mounted rich-text editor, which uses a sync token.
export function usePromptDraft(value: unknown) {
  const saved = typeof value === "string" ? value : "";
  const [previous, setPrevious] = useState(saved);
  const [draft, setDraft] = useState(saved);
  const [revision, setRevision] = useState(0);
  if (previous !== saved) {
    setPrevious(saved);
    if (draft !== saved) {
      setDraft(saved);
      setRevision(revision + 1);
    }
  }
  return [draft, setDraft, revision] as const;
}
