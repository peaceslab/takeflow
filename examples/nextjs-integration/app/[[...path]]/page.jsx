"use client";
import { useRouter, useParams } from "next/navigation";
import { CanvasLibrary, CanvasEditor, TakeFlowProvider } from "@takeflow/react";
import { config } from "../../../custom-platform/host.js";
export default function Page() {
  const router = useRouter(),
    { path } = useParams();
  return (
    <TakeFlowProvider config={config}>
      {path?.[1] ? (
        <CanvasEditor
          projectId={path[1]}
          onBack={() => router.push("/boards")}
        />
      ) : (
        <CanvasLibrary onOpenProject={(id) => router.push("/boards/" + id)} />
      )}
    </TakeFlowProvider>
  );
}
