import { useEffect, useState } from "react";
import type { CanvasAgentHost } from "@canvas/hooks/agent/useCanvasAgent";
import type { AgentRunReport } from "@canvas/hooks/flow/useGroupRunController";
import {
  checkAgentOutput,
  type OutputCheck,
} from "@canvas/lib/flow/checkAgentOutput";
import { planAgentRun } from "@canvas/lib/flow/agentRun";

const states = {
  failed: "生成失败",
  skipped: "未执行，请检查输入和模型",
  cancelled: "已取消",
  succeeded: "正在检查输出",
};
export function RunProgress({
  host,
  report,
}: {
  host: CanvasAgentHost;
  report: AgentRunReport;
}) {
  const { runner, getNodes, getEdges } = host;
  const [inspectionChecks, setChecks] = useState<Record<string, OutputCheck>>(
    {},
  );
  const [retry, setRetry] = useState<string[]>([]);
  const [error, setError] = useState("");
  const ids = report.stages.flat();
  const inspecting = report.groupId === "agent-inspect";
  const checks = inspecting ? inspectionChecks : report.checks;
  const nodes = new Map(getNodes().map((n) => [n.id, n]));
  const names = (id: string) => String(nodes.get(id)?.data.name || id);
  useEffect(() => {
    if (!inspecting) return;
    const abort = new AbortController();
    const current = new Map(getNodes().map((n) => [n.id, n]));
    const queue = report.stages.flat();
    async function work() {
      while (queue.length && !abort.signal.aborted) {
        const id = queue.shift()!;
        const node = current.get(id);
        const check = !node
          ? { ok: false, message: "节点已移除" }
          : ["pending", "processing", "queued"].includes(
                String(node.data.status),
              )
            ? { ok: false, message: "生成中" }
            : await checkAgentOutput(node, abort.signal).catch(() => ({
                ok: false,
                message: "无法读取结果",
              }));
        if (!abort.signal.aborted)
          setChecks((prev) => ({ ...prev, [id]: check }));
      }
    }
    for (let i = 0; i < 3; i++) void work();
    return () => abort.abort();
  }, [getNodes, report, inspecting]);
  const problems = ids.filter(
    (id) =>
      report.terminal[id] === "failed" ||
      report.terminal[id] === "skipped" ||
      checks[id]?.ok === false,
  );
  const done = ids.filter(
    (id) =>
      checks[id] ||
      (report.terminal[id] && report.terminal[id] !== "succeeded"),
  ).length;
  const count = report.settled
    ? done
    : ids.filter((id) => report.terminal[id]).length;
  const phase = !report.settled
    ? report.cancelled
      ? "等待已提交任务结束"
      : "执行中"
    : done < ids.length
      ? "检查结果中"
      : report.cancelled
        ? "已停止"
        : problems.length
          ? `${problems.length} 项待处理`
          : "检查完成";
  return (
    <section
      aria-label="工作流进度"
      className="mt-3 rounded-xl border border-white/10 bg-white/[.035] p-3 text-sm text-zinc-200"
    >
      <div role="status" className="flex justify-between">
        <strong>{phase}</strong>
        <span>
          {count} / {ids.length}
        </span>
      </div>
      <progress
        className="my-2 h-1 w-full accent-blue-500"
        max={ids.length}
        value={count}
      />
      <div className="max-h-60 overflow-y-auto">
        {report.stages.map((stage, i) => (
          <div key={i} className="mb-2">
            <p className="text-xs text-zinc-500">
              {inspecting ? "检查范围" : `第 ${i + 1} 步`}
            </p>
            {stage.map((id) => {
              const status = report.terminal[id];
              const problem = problems.includes(id);
              const node = nodes.get(id);
              return (
                <div key={id} className="flex items-center gap-2 py-1">
                  <button
                    type="button"
                    title="定位节点"
                    className="min-w-0 flex-1 truncate text-left hover:underline"
                    onClick={() =>
                      host.fitView({
                        nodes: [{ id }],
                        maxZoom: 1,
                        duration: 250,
                      })
                    }
                  >
                    {names(id)}
                  </button>
                  <span
                    className={
                      problem
                        ? "text-xs text-amber-300"
                        : "text-xs text-zinc-400"
                    }
                  >
                    {checks[id]?.message ??
                      (status
                        ? states[status]
                        : report.checking.includes(id)
                          ? "检查中"
                          : report.running.includes(id)
                            ? "生成中"
                            : inspecting
                              ? "检查中"
                              : "等待上游")}
                  </span>
                  {problem &&
                    report.settled &&
                    node &&
                    !(
                      node.type === "textNode" &&
                      !node.data.prompt &&
                      node.data.result
                    ) && (
                      <button
                        type="button"
                        className="text-xs text-blue-300"
                        onClick={() => {
                          setError("");
                          setRetry([id]);
                        }}
                      >
                        重试
                      </button>
                    )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {!report.settled && !report.cancelled && (
        <button
          type="button"
          className="text-blue-300"
          onClick={() => runner.cancelGroupRun(report.groupId)}
        >
          停止后续步骤
        </button>
      )}
      {report.cancelled && (
        <p className="text-xs text-zinc-400">
          已提交的任务可能继续执行并产生费用。
        </p>
      )}
      {retry.length > 0 && (
        <div className="mt-2 border-t border-white/10 pt-2">
          <p>仅重新提交「{names(retry[0])}」，可能产生费用。</p>
          {error && (
            <p role="alert" className="text-amber-300">
              {error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-3">
            <button type="button" onClick={() => setRetry([])}>
              取消
            </button>
            <button
              type="button"
              className="text-blue-300"
              onClick={() => {
                try {
                  const target = { groupId: "agent-retry", only: retry };
                  planAgentRun(getNodes(), getEdges(), target);
                  runner.startAgentRun(target);
                  setRetry([]);
                } catch (e) {
                  setError(e instanceof Error ? e.message : "不能重试");
                }
              }}
            >
              确认重试
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
