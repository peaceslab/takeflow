"use client";
import { useRef, useState } from "react";
import {
  cleanLimits,
  resolveVideoSpec,
  billingLabels,
  type VideoLimits,
} from "@takeflow/models";
import { reviseVideo } from "@/lib/video-policy";
import type { CatalogModel } from "@/lib/model-catalog";

const format = "takeflow/video-overrides/1";
function checked(value: unknown): VideoLimits {
  const safe = cleanLimits(value);
  // Reject unknown fields, non-canonical values and partial imports.
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("规格格式无效");
  const canonical = (data: unknown) =>
    JSON.stringify(data, (_, item) =>
      item && typeof item === "object" && !Array.isArray(item)
        ? Object.fromEntries(
            Object.entries(item).sort(([a], [b]) => a.localeCompare(b)),
          )
        : item,
    );
  if (canonical(value) !== canonical(safe))
    throw Error("规格包含未知字段或无效值，请使用导出文件的格式。");
  return safe;
}
export function VideoPolicyManager({
  models,
  channelId,
  onChange,
}: {
  models: CatalogModel[];
  channelId: string;
  onChange: (models: CatalogModel[]) => void;
}) {
  const videos = models.filter((m) => m.capability === "video");
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Map<string, VideoLimits>>();
  if (!videos.length) return null;
  const visible = videos.filter((m) =>
    (m.name + " " + m.id).toLowerCase().includes(search.toLowerCase()),
  );
  function exportFile() {
    const data = {
      format,
      channelId,
      models: videos
        .filter((m) => !selected.length || selected.includes(m.id))
        .map((m) => ({ id: m.id, limits: cleanLimits(m.videoLimits) })),
    };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    a.download = "takeflow-video-overrides.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function load(file: File) {
    setPending(undefined);
    setMessage("");
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("文件超过 2 MB");
      const data = JSON.parse(await file.text());
      if (
        data?.format !== format ||
        data.channelId !== channelId ||
        !Array.isArray(data.models) ||
        !data.models.length
      )
        throw Error("请选择当前渠道的规格文件");
      const index = new Set(videos.map((m) => m.id));
      const incoming = new Map<string, VideoLimits>();
      for (const row of data.models) {
        if (!index.has(row?.id) || incoming.has(row.id))
          throw Error("发现未知或重复的模型 ID，本次未导入");
        incoming.set(row.id, checked(row.limits));
      }
      setPending(incoming);
    } catch (e) {
      setMessage(
        e instanceof SyntaxError ? "JSON 格式错误" : (e as Error).message,
      );
    }
  }
  function stage() {
    const template = videos.find((m) => m.id === source);
    if (!template || !selected.length) return;
    setPending(
      new Map(selected.map((id) => [id, cleanLimits(template.videoLimits)])),
    );
  }
  return (
    <div className="px-5 py-2">
      <button
        className="text-xs text-blue-300 hover:underline"
        type="button"
        onClick={() => {
          setPending(undefined);
          setSelected([]);
          setMessage("");
          setSource("");
          setSearch("");
          dialog.current?.showModal();
        }}
      >
        管理视频规格 · {videos.length} 个模型
      </button>
      <dialog
        aria-label="批量管理视频规格"
        ref={dialog}
        className="m-auto w-[min(92vw,760px)] max-h-[88dvh] overflow-y-auto rounded-2xl border border-white/10 bg-zinc-900 p-6 text-sm text-zinc-100 backdrop:bg-black/70"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold">批量管理视频规格</h3>
          <button type="button" onClick={() => dialog.current?.close()}>
            关闭
          </button>
        </div>
        <p className="my-3 text-xs leading-6 text-zinc-400">
          仅复制或导出手动设置，不包含密钥和地址。未选择时导出当前渠道全部视频模型。应用前请核对目标模型。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="按名称或 ID 筛选"
            className="min-w-0 flex-1 rounded-lg bg-zinc-800 p-2"
          />
          <button
            type="button"
            onClick={() => setSelected(visible.map((m) => m.id))}
          >
            全选筛选结果
          </button>
          <button type="button" onClick={() => setSelected([])}>
            清空选择
          </button>
          <button type="button" onClick={exportFile}>
            导出 JSON
          </button>
          <label className="cursor-pointer text-blue-300">
            导入 JSON
            <input
              type="file"
              className="sr-only"
              accept=".json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void load(file);
              }}
            />
          </label>
        </div>
        <div className="my-4 max-h-[36vh] overflow-auto rounded-xl bg-black/20 p-2">
          {visible.map((model) => {
            const spec = resolveVideoSpec({
              id: model.id,
              title: model.name,
              channel: channelId,
              catalog: model.videoCatalog,
              overrides: model.videoLimits,
            });
            return (
              <label
                key={model.id}
                className="flex items-center gap-3 border-b border-white/5 p-2"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(model.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, model.id]
                        : selected.filter((v) => v !== model.id),
                    )
                  }
                />
                <span className="min-w-0 flex-1 break-all">
                  {model.id}
                  <span className="block text-xs text-zinc-400">
                    {spec.note}
                  </span>
                </span>
                <span className="shrink-0 rounded bg-blue-400/10 px-2 py-1 text-xs text-blue-200">
                  {spec.billing ? billingLabels[spec.billing] : "待确认"}
                </span>
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-3">
          <select
            value={source}
            aria-label="选择规格模板"
            onChange={(e) => setSource(e.target.value)}
            className="min-w-0 flex-1 rounded-lg bg-zinc-800 p-2"
          >
            <option value="">选择已配置的模板</option>
            {videos
              .filter((m) => Object.keys(cleanLimits(m.videoLimits)).length)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!source || !selected.length}
            className="rounded-lg bg-blue-600 px-3 py-2 disabled:opacity-40"
            onClick={stage}
          >
            预览复制到 {selected.length} 个模型
          </button>
        </div>
        {message && (
          <p role="status" className="mt-3 text-amber-200">
            {message}
          </p>
        )}
        {pending && (
          <div className="mt-4 rounded-xl border border-blue-300/20 p-3">
            <p>将替换以下 {pending.size} 个模型的手动设置</p>
            <div className="my-2 max-h-36 overflow-auto text-xs">
              {[...pending].map(([id, value]) => (
                <p key={id} className="break-all py-1">
                  {id} · {JSON.stringify(value)}
                </p>
              ))}
            </div>
            <button
              type="button"
              className="mr-4 text-blue-300"
              onClick={() => {
                onChange(
                  models.map((model) =>
                    pending.has(model.id)
                      ? reviseVideo(model, pending.get(model.id))
                      : model,
                  ),
                );
                setPending(undefined);
                setMessage("已应用，可在各模型的版本记录中恢复。");
              }}
            >
              确认应用
            </button>
            <button type="button" onClick={() => setPending(undefined)}>
              取消
            </button>
          </div>
        )}
      </dialog>
    </div>
  );
}
