"use client";

import { AssetsPage } from "@canvas/components/history/AssetsPage";
import { CanvasProviders } from "@canvas/providers/CanvasProviders";

export function GenerationHistoryView() {
  return (
    <CanvasProviders>
      <AssetsPage />
    </CanvasProviders>
  );
}
