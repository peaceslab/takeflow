"use client";

import dynamic from "next/dynamic";
import { CanvasProviders } from "@canvas/providers/CanvasProviders";
import { Composer } from "./composer";
import { SettingsPage } from "./settings-page";
import { ToolsPage } from "./tools-page";
import { useWorkspace } from "@/lib/workspace-context";

const CanvasLibraryView = dynamic(
  () => import("@canvas/library-entry").then((mod) => mod.CanvasLibraryView),
  { ssr: false, loading: () => <div className="flex-1" /> },
);

const GenerationHistoryView = dynamic(
  () => import("@canvas/history-entry").then((mod) => mod.GenerationHistoryView),
  { ssr: false, loading: () => <div className="flex-1" /> },
);

export function MainViews() {
  const { view } = useWorkspace();

  if (view === "canvas") {
    return <CanvasLibraryView />;
  }

  if (view === "assets") {
    return <GenerationHistoryView />;
  }

  if (view === "settings") {
    return <SettingsPage />;
  }

  if (view === "tools") {
    return <ToolsPage />;
  }

  return (
    <CanvasProviders>
      <Composer />
    </CanvasProviders>
  );
}