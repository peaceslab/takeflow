"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ReactFlowProvider } from "@xyflow/react";
import { ErrorBoundary } from "@canvas/components/ErrorBoundary";
import { FlowCanvasShell } from "@canvas/components/flow/canvas/FlowCanvasShell";
import { CanvasProviders } from "@canvas/providers/CanvasProviders";

export function CanvasEditor() {
  const params = useParams<{ id?: string }>();
  const id = params.id ?? "new";
  return <ProjectSession key={id} id={id} />;
}

// Different projects can be edited simultaneously. Only one editor owns a
// particular project so an old tab cannot overwrite a newer node draft.
function ProjectSession({ id }: { id: string }) {
  const [access, setAccess] = useState<"waiting" | "busy" | "ready">(
    id === "new" || !navigator.locks ? "ready" : "waiting"
  );
  useEffect(() => {
    if (id === "new" || !navigator.locks) return;
    let release: (() => void) | undefined;
    let disposed = false;
    void navigator.locks.request("takeflow:project:" + id, { ifAvailable: true }, lock => {
      if (disposed) return;
      if (!lock) { setAccess("busy"); return; }
      setAccess("ready");
      return new Promise<void>(resolve => { release = resolve; });
    }).catch(() => { if (!disposed) setAccess("busy"); });
    return () => { disposed = true; release?.(); };
  }, [id]);

  if (access === "waiting") return <p className="p-8">正在打开画布…</p>;
  if (access === "busy") return (
    <main className="grid h-dvh place-content-center gap-5 p-6 text-center">
      <h1 className="text-xl">此画布暂时无法编辑</h1>
      <p className="text-sm text-zinc-400">请先关闭其他标签页中的同一画布，然后重试。</p>
      <button onClick={() => window.location.reload()}>重新打开</button>
      <Link href="/?view=canvas">返回画布列表</Link>
    </main>
  );
  return (
    <CanvasProviders>
      {/* 从菜单切到另一张画布时整块重建，画布状态不会串到下一张。 */}
      <ErrorBoundary>
        <ReactFlowProvider>
          <FlowCanvasShell />
        </ReactFlowProvider>
      </ErrorBoundary>
    </CanvasProviders>
  );
}
