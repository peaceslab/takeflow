"use client";
import { useRef, useState } from "react";
import type { CatalogModel } from "@/lib/model-catalog";
import { videoHint, historyOf } from "@/lib/video-policy";
import {
  billingLabels,
  cleanLimits,
  confidence,
  durationLabel,
  durationList,
  resolveVideoSpec,
  sourceLabels,
  videoSizes,
  type VideoLimits,
  type VideoRule,
} from "@takeflow/models";

const field =
  "mt-1 block w-full min-w-0 rounded-lg border border-white/10 bg-zinc-800 px-2 py-2 text-sm";
const counts = [
  ["maxImages", "图片"],
  ["maxVideos", "视频"],
  ["maxAudios", "音频"],
] as const;
function RuleFields({ rule, prefix }: { rule: VideoRule; prefix: string }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <label className="col-span-2">
        时长（秒）
        <input
          className={field}
          name={prefix + "duration"}
          defaultValue={rule.durations?.join(",")}
          placeholder={
            prefix ? "继承通用时长" : "固定 30 填 30，或填 4-30、5,10"
          }
        />
      </label>
      <label>
        生成声音
        <select
          className={field}
          name={prefix + "sound"}
          defaultValue={String(rule.sound ?? "")}
        >
          <option value="">自动</option>
          <option value="true">允许</option>
          <option value="false">关闭</option>
        </select>
      </label>
      {counts.map(([key, name]) => (
        <label key={key}>
          参考{name}上限
          <input
            name={prefix + key}
            type="number"
            min={0}
            max={100}
            step={1}
            className={field}
            defaultValue={rule[key]}
            placeholder="自动"
          />
        </label>
      ))}
    </div>
  );
}
function readRule(data: FormData, prefix: string) {
  const text = String(data.get(prefix + "duration") ?? "").trim();
  const durations = durationList(text);
  if (text && !durations.length)
    throw Error(prefix + "时长应为 1–600 的整数、范围或逗号分隔的列表");
  const rule: VideoRule = { durations };
  for (const [key] of counts) {
    const value = data.get(prefix + key);
    if (value) rule[key] = Number(value);
  }
  const sound = data.get(prefix + "sound");
  if (sound) rule.sound = sound === "true";
  return rule;
}

export function VideoLimitsEditor({
  model,
  channelId,
  onChange,
}: {
  model: CatalogModel;
  channelId: string;
  onChange: (limits: VideoLimits, catalog?: VideoLimits) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [hint, setHint] = useState<VideoLimits>();
  const overrides = cleanLimits(model.videoLimits);
  const spec = resolveVideoSpec({
    id: model.id,
    title: model.name,
    protocol: model.protocol,
    channel: channelId,
    catalog: model.videoCatalog,
    overrides,
  });
  const summary = [
    spec.resolutions.join("/"),
    durationLabel(spec.durations),
    spec.billing ? billingLabels[spec.billing] : "计费待确认",
  ].join(" · ");
  const history = historyOf(model.videoHistory);
  const apply = (limits: VideoLimits, catalog?: VideoLimits) => {
    onChange(limits, catalog);
    dialog.current?.close();
  };
  return (
    <>
      <button
        type="button"
        className="block max-w-full cursor-pointer truncate text-xs text-blue-300 hover:underline"
        data-video-spec={model.id}
        title={summary}
        onClick={() => {
          setEditing(true);
          setError("");
          setHint(videoHint(channelId, model.id));
          dialog.current?.showModal();
        }}
      >
        {Object.keys(overrides).length ? "自定义规格" : "视频规格"} · {summary}
      </button>
      <dialog
        ref={dialog}
        aria-label="视频规格"
        onClose={() => setEditing(false)}
        className="m-auto max-h-[88dvh] w-[min(630px,94vw)] overflow-y-auto rounded-2xl border border-white/10 bg-zinc-900 text-sm text-zinc-100 backdrop:bg-black/65"
      >
        {editing && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              try {
                const byResolution = Object.fromEntries(
                  videoSizes.map((size) => [size, readRule(data, size + " ")]),
                );
                const amount = data.get("amount");
                const unit = data.get("billing");
                if (amount && unit !== "second" && unit !== "request")
                  throw Error("预估单价需要明确选择按秒或按次");
                apply(
                  cleanLimits({
                    price: amount
                      ? {
                          unit,
                          micros: Math.round(Number(amount) * 1000000),
                          currency: data.get("currency"),
                        }
                      : undefined,
                    ...readRule(data, ""),
                    resolutions: data.getAll("size"),
                    billing: data.get("billing"),
                    byResolution,
                  }),
                );
              } catch (e) {
                setError((e as Error).message);
              }
            }}
            className="space-y-5 px-6 pt-6"
          >
            <header>
              <h3 className="text-lg font-semibold">视频规格</h3>
              <p className="mt-1 break-all text-xs text-zinc-400">{model.id}</p>
            </header>
            <section className="rounded-xl bg-black/20 p-3 text-xs leading-6">
              {[
                ["resolutions", "分辨率", spec.resolutions.join(" / ")],
                ["durations", "时长", durationLabel(spec.durations)],
                [
                  "billing",
                  "计费",
                  spec.billing ? billingLabels[spec.billing] : "待确认",
                ],
                ...counts.map(([key, name]) => [
                  key,
                  "参考" + name,
                  String(spec.limits[key]),
                ]),
              ].map(([key, title, value]) => {
                const source = spec.sources[key];
                return (
                  <div key={key} className="flex flex-wrap gap-x-3">
                    <span className="w-16 text-zinc-400">{title}</span>
                    <span>{value}</span>
                    <span className="ml-auto text-zinc-400">
                      {source
                        ? sourceLabels[source] + " · " + confidence[source]
                        : "暂无数据"}
                    </span>
                  </div>
                );
              })}
            </section>
            {hint && (
              <div className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
                渠道报错提示可能仅支持{" "}
                {hint.resolutions?.join("/") ??
                  durationLabel(hint.durations ?? [])}
                。请核对渠道说明，应用后不会重新提交任务。
                <div className="mt-2 flex gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      apply({ ...overrides, ...hint });
                      videoHint(channelId, model.id, true);
                    }}
                  >
                    确认应用
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      videoHint(channelId, model.id, true);
                      setHint(undefined);
                    }}
                  >
                    忽略建议
                  </button>
                </div>
              </div>
            )}
            <p className="text-xs text-zinc-400">
              仅影响当前渠道的这个模型。留空使用自动规格，参考上限填 0
              即禁用该类素材。
            </p>
            <fieldset>
              <legend className="mb-2">可选分辨率</legend>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                {videoSizes.map((size) => (
                  <label key={size}>
                    <input
                      type="checkbox"
                      name="size"
                      value={size}
                      defaultChecked={overrides.resolutions?.includes(size)}
                    />{" "}
                    {size}
                  </label>
                ))}
              </div>
            </fieldset>
            <RuleFields rule={overrides} prefix="" />
            <label className="block">
              计费单位
              <select
                name="billing"
                className={field}
                defaultValue={overrides.billing ?? ""}
              >
                <option value="">自动识别</option>
                {Object.entries(billingLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className="col-span-2">
                预估单价（可选）
                <input
                  className={field}
                  name="amount"
                  type="number"
                  min="0"
                  step="0.000001"
                  max="1000000"
                  defaultValue={
                    overrides.price ? overrides.price.micros / 1000000 : ""
                  }
                  placeholder="仅适用固定单价的按次或按秒模型"
                />
              </label>
              <label>
                单位
                <select
                  className={field}
                  name="currency"
                  defaultValue={overrides.price?.currency ?? "CNY"}
                >
                  <option>CNY</option>
                  <option>USD</option>
                  <option>credits</option>
                </select>
              </label>
            </div>
            <details>
              <summary className="cursor-pointer">
                按分辨率设置时长和参考素材
              </summary>
              <p className="mt-2 text-xs text-zinc-400">
                单档设置优先，仅在选中该分辨率时生效。
              </p>
              {videoSizes.map((size) => (
                <details key={size} className="mt-2 rounded-lg bg-black/20 p-3">
                  <summary className="cursor-pointer">
                    {size} {overrides.byResolution?.[size] ? " · 已设置" : ""}
                  </summary>
                  <RuleFields
                    prefix={size + " "}
                    rule={overrides.byResolution?.[size] ?? {}}
                  />
                </details>
              ))}
            </details>
            {history.length > 0 && (
              <details>
                <summary className="cursor-pointer">
                  版本记录（最近 {history.length} 次）
                </summary>
                {history.map((row, i) => (
                  <div
                    key={i}
                    className="my-3 rounded-lg bg-black/20 p-3 text-xs"
                  >
                    {new Date(row.at).toLocaleString()}{" "}
                    <button
                      type="button"
                      className="float-right text-blue-300"
                      onClick={() => {
                        if (
                          window.confirm(
                            "将恢复这个版本的渠道规格与手动设置，当前版本会保留在历史中。",
                          )
                        )
                          apply(row.limits, row.catalog);
                      }}
                    >
                      恢复此版本
                    </button>
                    <p className="mt-2 break-all text-zinc-400">
                      手动 {JSON.stringify(row.limits)} · 渠道{" "}
                      {JSON.stringify(row.catalog)}
                    </p>
                  </div>
                ))}
              </details>
            )}
            <footer className="sticky bottom-0 border-t border-white/10 bg-zinc-900 py-4">
              {error && (
                <p role="alert" className="pb-2 text-amber-300">
                  {error}
                </p>
              )}
              <div className="flex items-center gap-4">
                <button
                  className="mr-auto text-zinc-400"
                  type="button"
                  onClick={() => apply({})}
                >
                  恢复自动识别
                </button>
                <button type="button" onClick={() => dialog.current?.close()}>
                  取消
                </button>
                <button
                  className="rounded-lg bg-blue-600 px-4 py-2"
                  type="submit"
                >
                  保存规格
                </button>
              </div>
            </footer>
          </form>
        )}
      </dialog>
    </>
  );
}
