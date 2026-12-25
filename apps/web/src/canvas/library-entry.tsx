"use client";

import { CanvasLibrary } from "@canvas/components/CanvasLibrary";
import { CanvasProviders } from "@canvas/providers/CanvasProviders";

export function CanvasLibraryView() {
  return (
    <CanvasProviders>
      <CanvasLibrary />
    </CanvasProviders>
  );
}
