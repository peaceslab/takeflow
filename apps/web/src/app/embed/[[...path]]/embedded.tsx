"use client";
import { useState, useEffect } from "react";
import {
  CanvasLibrary,
  CanvasEditor,
  createTakeFlow,
  type TakeFlowConfig,
  type Asset,
  TakeFlowError,
} from "@takeflow/react";
import { serveFrame, capabilities } from "@takeflow/react/embed";
export function Embedded({
  initial,
  origins,
}: {
  initial?: string;
  origins: string[];
}) {
  const [api] = useState(() => createTakeFlow({ workspaceId: "embed" }));
  const [config, set] = useState<TakeFlowConfig>({});
  const [id, open] = useState(initial);
  useEffect(() => {
    const bridge = serveFrame(
      [location.origin, ...origins],
      capabilities,
      async (method, value) => {
        switch (method) {
          case "open":
            await api.projects.open(String(value));
            open(String(value));
            return;
          case "save":
            return api.projects.save();
          case "import":
            return api.import(String(value));
          case "export":
            return api.export();
          case "insert":
            return api.assets.insert(value as Asset);
          case "selection":
            return api.selection.get();
          case "task":
            return api.generation.get(String(value));
          case "theme":
            set((c) => ({ ...c, theme: value as TakeFlowConfig["theme"] }));
            return;
          case "brand":
            set((c) => ({ ...c, brand: value as TakeFlowConfig["brand"] }));
            return;
          default:
            throw new TakeFlowError("UNSUPPORTED");
        }
      },
    );
    const off = (
      [
        "project:opened",
        "project:saved",
        "selection:changed",
        "node:created",
        "error",
      ] as const
    ).map((name) => api.on(name, (v) => bridge.emit(name, v)));
    return () => {
      bridge.destroy();
      off.forEach((fn) => fn());
      void api.close().catch(api.report);
    };
  }, [api, origins]);
  return id ? (
    <CanvasEditor
      config={config}
      projectId={id}
      instance={api}
      onBack={() => open(undefined)}
    />
  ) : (
    <CanvasLibrary config={config} instance={api} onOpenProject={open} />
  );
}
