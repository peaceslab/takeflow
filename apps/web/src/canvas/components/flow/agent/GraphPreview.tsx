import { labels } from "@canvas/lib/flow/agentOperations";
import { useState } from "react";
import type { useGraphEdit } from "@canvas/hooks/agent/useGraphEdit";

export function GraphPreview({
  graph,
  busy,
  finish,
}: {
  graph: ReturnType<typeof useGraphEdit>;
  busy: boolean;
  finish: (result: string) => void;
}) {
  const [error, setError] = useState("");
  if (!graph.proposal) return null;
  const { nodes, edit } = graph.proposal;
  const names = new Map(nodes.map((n) => [n.id, String(n.data.name || n.id)]));
  for (const n of edit.create) names.set(n.id, n.name);
  const op = edit.operation;
  const runs = op?.action === "run" || op?.action === "retry";
  const stages = graph.proposal.stages ?? [];
  const summary = op
    ? labels[op.action] + " · " + stages.flat().length + " 个节点"
    : `新增 ${edit.create.length} 个节点 · 修改 ${edit.update.length} 个 · 连线 ${edit.connect.length} 条`;
  return (
    <section className="mt-3 rounded-xl border border-white/10 bg-white/[.035] p-3 text-sm">
      <h4 className="font-medium text-zinc-100">
        {runs
          ? "工作流执行计划"
          : op?.action === "inspect"
            ? "结果检查计划"
            : "画布修改预览"}
      </h4>
      <p className="text-xs text-zinc-400">{summary}</p>
      <div className="my-3 max-h-60 space-y-2 overflow-auto break-words">
        {op?.action === "regroup" && <p>新分组 · {op.name || "分组"}</p>}
        {op?.action === "layout" && (
          <p>
            {op.ids.length
              ? op.layout === "grid"
                ? "网格布局"
                : "水平布局"
              : "按依赖整理整张画布"}
          </p>
        )}
        {stages.map((ids, index) => (
          <div key={index}>
            {runs && (
              <p className="text-xs text-blue-300">
                第 {index + 1} 步{ids.length > 1 ? " · 并行" : ""}
              </p>
            )}
            {ids.map((id, i) => (
              <p key={id} className="truncate" title={id}>
                {op?.action === "replace"
                  ? i === 0
                    ? "移除 · "
                    : "替代 · "
                  : op?.action === "disconnect"
                    ? i === 0
                      ? "从 · "
                      : "到 · "
                    : "· "}
                {names.get(id)}{" "}
                <span className="text-xs text-zinc-500">{id.slice(-6)}</span>
              </p>
            ))}
          </div>
        ))}
        {(op?.action === "delete" || op?.action === "replace") &&
          graph.proposal.edges
            .filter((e) =>
              op.ids
                .slice(0, op.action === "replace" ? 1 : undefined)
                .some((id) => e.source === id || e.target === id),
            )
            .map((e) => (
              <p key={e.id} className="text-xs text-amber-300">
                {names.get(e.source)} → {names.get(e.target)}
              </p>
            ))}
        {edit.create.map((n) => (
          <div key={n.id}>
            ＋ {n.name} ·{" "}
            {
              {
                textNode: n.asPrompt ? "文本生成" : "文本",
                imageNode: "图片",
                videoNode: "视频",
                audioNode: "音频",
              }[n.type]
            }
            <p className="whitespace-pre-wrap text-xs text-zinc-400">
              {n.content}
            </p>
          </div>
        ))}
        {edit.update.map((n) => (
          <div key={n.id}>
            修改 {names.get(n.id)}
            {n.name && " → " + n.name}
            <p className="whitespace-pre-wrap text-xs text-zinc-400">
              {n.content}
            </p>
          </div>
        ))}
        {edit.connect.map((e) => (
          <p key={e.source + ":" + e.target} className="text-xs">
            {names.get(e.source)} → {names.get(e.target)}
          </p>
        ))}
      </div>
      <p className="text-xs text-zinc-400">
        {runs
          ? "按依赖执行，可能产生费用。停止不会撤回已提交的任务。"
          : op?.action === "delete" || op?.action === "replace"
            ? "会移除原节点，可在画布撤销。"
            : op?.action === "inspect"
              ? "检查文本、图片尺寸和音视频元数据，不提交生成。"
              : "保留已有媒体，不会运行生成任务。"}
      </p>
      {error && (
        <p role="alert" className="text-red-300">
          {error}
        </p>
      )}
      <div className="mt-3 flex justify-end gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => finish("已取消画布修改")}
        >
          取消
        </button>
        <button
          type="button"
          disabled={busy}
          className="rounded-lg bg-blue-600 px-3 py-1 text-white"
          onClick={() => {
            try {
              graph.apply();
              finish(
                (runs
                  ? "已启动 · "
                  : op?.action === "inspect"
                    ? "开始检查 · "
                    : "已应用 · ") + summary,
              );
            } catch (e) {
              setError(e instanceof Error ? e.message : "无法应用修改");
            }
          }}
        >
          {runs
            ? "确认执行"
            : op?.action === "inspect"
              ? "开始检查"
              : "应用到画布"}
        </button>
      </div>
    </section>
  );
}
