"use client";

import { HomeCanvasStrip } from "@canvas/components/HomeCanvasStrip";
import { CanvasProviders } from "@canvas/providers/CanvasProviders";

export function HomeCanvasView() {
  return (
    <CanvasProviders>
      <HomeCanvasStrip />
    </CanvasProviders>
  );
}
