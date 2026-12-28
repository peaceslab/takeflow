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
  const [access, setAccess] = useState<"waiting" | "busy" | "ready" | "error">(
    id === "new" || !navigator.locks ? "ready" : "waiting"
  );
  useEffect(() => {
    if (id === "new" || !navigator.locks) return;
    let release: (() => void) | undefined;
    let disposed = false;
    // A previous mount can still be releasing this project's lock, especially
    // during Strict Mode effect replay. Queue briefly instead of failing immediately.
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    void navigator.locks.request("takeflow:project:" + id, { signal: controller.signal }, () => {
      window.clearTimeout(timer);
      if (disposed) return;
      setAccess("ready");
      return new Promise<void>(resolve => { release = resolve; });
    }).catch(() => {
      window.clearTimeout(timer);
      if (!disposed) setAccess(controller.signal.aborted ? "busy" : "error");
    });
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      controller.abort();
      release?.();
    };
  }, [id]);

  if (access === "waiting") return <p className="p-8">正在打开画布…</p>;
  if (access === "busy" || access === "error") return (
    <main className="grid h-dvh place-content-center gap-5 p-6 text-center">
      <h1 className="text-xl">此画布暂时无法编辑</h1>
      <p className="text-sm text-zinc-400">{access === "busy"
        ? "画布仍被占用。请检查其他窗口或标签页，稍后重试。"
        : "浏览器无法获取画布编辑锁，请重新打开画布。"}</p>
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
