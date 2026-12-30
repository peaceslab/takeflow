"use client";

import { useEffect, useState } from "react";
import { BrandLogo } from "./brand-logo";
import { imageModelNote, useModelOptions } from "./image-params-bar";
import { McpPage } from "./mcp-page";
import { SkillsPage } from "./skills-page";
import { IconCheck, IconChevron, IconImage, IconVideo } from "./icons";
import {
  IMAGE_RATIOS,
  specForModel,
  type ImageGenParams,
  type ImageQuality,
  type ImageResolution,
} from "@/lib/image-models";
import { modelOptions, selectionValue, type ModelOption } from "@/lib/model-catalog";
import { CHANNELS_CHANGED_EVENT, loadChannelSettings } from "@/lib/settings-store";
import {
  GENERATE_IMAGE_TOOL_ID,
  GENERATE_VIDEO_TOOL_ID,
  TOOLS_CHANGED_EVENT,
  loadToolSettings,
  patchGenerateImageTool,
  patchGenerateVideoTool,
} from "@/lib/tool-settings";
import {
  rulesFor,
  specForVideoModel,
  type VideoGenParams,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";
import { useWorkspace } from "@/lib/workspace-context";

const QUALITY_LABEL: Record<ImageQuality, string> = {
  low: "标准",
  medium: "品质",
  high: "旗舰",
};

function videoModelNote(option: ModelOption) {
  if (option.model.capability === "unknown") return "未分类 · 需在设置里确认用途";
  return option.model.note || specForVideoModel(option.model.id,option.channelId).note;
}

/** 选中的模型被停用或渠道被删时，改用第一个可用模型。 */
function healImageTool(params: ImageGenParams) {
  const options = modelOptions(loadChannelSettings(), "image");
  const value = selectionValue(params.channel, params.model);
  if (!options.length || options.some((item) => item.value === value)) return params;
  return patchGenerateImageTool({ channel: options[0].channelId, model: options[0].model.id }).params;
}

function healVideoTool(params: VideoGenParams) {
  const options = modelOptions(loadChannelSettings(), "video");
  const value = selectionValue(params.channel, params.model);
  if (!options.length || options.some((item) => item.value === value)) return params;
  return patchGenerateVideoTool({ channel: options[0].channelId, model: options[0].model.id }).params;
}

export function ToolsPage() {
  const { setView } = useWorkspace();
  const [section, setSection] = useState<"tools" | "skills" | "mcp">("skills");
  const [selected, setSelected] = useState<string | null>(null);
  const [params, setParams] = useState<ImageGenParams>(
    () => loadToolSettings().generate_image.params,
  );
  const [videoParams, setVideoParams] = useState<VideoGenParams>(
    () => loadToolSettings().generate_video.params,
  );
  const imageOptions = useModelOptions("image");
  const videoOptions = useModelOptions("video");
  const imageCurrent = imageOptions?.find(
    (item) => item.value === selectionValue(params.channel, params.model),
  );
  const videoCurrent = videoOptions?.find(
    (item) => item.value === selectionValue(videoParams.channel, videoParams.model),
  );

  useEffect(() => {
    function refresh() {
      const tools = loadToolSettings();
      setParams(healImageTool(tools.generate_image.params));
      setVideoParams(healVideoTool(tools.generate_video.params));
    }
    refresh();
    window.addEventListener(CHANNELS_CHANGED_EVENT, refresh);
    window.addEventListener(TOOLS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(CHANNELS_CHANGED_EVENT, refresh);
      window.removeEventListener(TOOLS_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const spec = specForModel(params.model);
  const currentName = imageCurrent ? `${imageCurrent.channelName} · ${imageCurrent.model.name}` : "";

  if (section === "skills" || section === "mcp") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <SectionTabs value={section} onChange={setSection} />
        {section === "skills" ? <SkillsPage /> : <McpPage />}
      </div>
    );
  }

  if (selected === GENERATE_VIDEO_TOOL_ID) {
    return (
      <VideoToolDetail
        options={videoOptions}
        params={videoParams}
        onBack={() => setSelected(null)}
        onOpenSettings={() => setView("settings")}
        onChange={(patch) => setVideoParams(patchGenerateVideoTool(patch).params)}
      />
    );
  }

  if (selected === GENERATE_IMAGE_TOOL_ID) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-8 py-10">
        <div className="mx-auto flex w-full max-w-[800px] flex-col">
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="mb-6 flex items-center gap-1 self-start text-sm text-zinc-500 hover:text-zinc-200"
          >
            <IconChevron className="size-4 rotate-90" />
            返回工具
          </button>
          <div className="flex items-start gap-4">
            <span className="grid size-12 place-items-center rounded-2xl bg-sky-500/15 text-sky-300">
              <IconImage className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-medium text-zinc-100">Generate Image</h1>
                <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-400">
                  系统自带
                </span>
              </div>
              <p className="mt-1 font-mono text-[13px] text-zinc-500">{GENERATE_IMAGE_TOOL_ID}</p>
              <p className="mt-3 text-sm leading-6 text-zinc-400">
                Agent 出图时调用这把工具。列表来自设置里各渠道启用的图片模型，对话里不再挑选。
              </p>
            </div>
          </div>

          <section className="mt-10 rounded-3xl border border-white/8 bg-white/4 p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-medium tracking-wide text-zinc-500">生图模型</p>
                <p className="mt-1 text-sm text-zinc-500">按渠道选择。Agent 调用时固定使用这个模型</p>
              </div>
              <p className="text-[13px] text-zinc-300">{currentName}</p>
            </div>
            <ModelPickList
              options={imageOptions}
              selected={selectionValue(params.channel, params.model)}
              describe={(item) => imageModelNote(item)}
              emptyText="还没有可用的图片模型。请先在设置里配置渠道，并启用用途为「图片」的模型。"
              onOpenSettings={() => setView("settings")}
              onPick={(item) =>
                setParams(patchGenerateImageTool({ channel: item.channelId, model: item.model.id }).params)
              }
            />
          </section>

          <section className="mt-4 rounded-3xl border border-white/8 bg-white/4 p-5">
            <p className="text-[12px] font-medium tracking-wide text-zinc-500">默认画幅</p>
            <p className="mt-1 text-sm text-zinc-500">Agent 出图时使用，确认卡里仍可改张数。</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {spec.resolutions.map((item) => (
                <Chip
                  key={item}
                  active={params.resolution === item}
                  label={item}
                  onClick={() =>
                    setParams(patchGenerateImageTool({ resolution: item as ImageResolution }).params)
                  }
                />
              ))}
              {IMAGE_RATIOS.map((item) => (
                <Chip
                  key={item}
                  active={params.ratio === item}
                  label={item}
                  onClick={() => setParams(patchGenerateImageTool({ ratio: item }).params)}
                />
              ))}
              {spec.qualities.map((item) => (
                <Chip
                  key={item}
                  active={params.quality === item}
                  label={QUALITY_LABEL[item]}
                  onClick={() => setParams(patchGenerateImageTool({ quality: item }).params)}
                />
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SectionTabs value={section} onChange={setSection} />
      <div className="mx-auto w-full max-w-[1200px] px-8 py-8">
        <h1 className="text-2xl font-medium text-zinc-100">工具</h1>
        <p className="mt-2 text-sm text-zinc-500">
          系统自带能力，给 Agent 调用。先在设置里配好渠道，再在这里选定模型。
        </p>
        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onClick={() => setSelected(GENERATE_IMAGE_TOOL_ID)}
            className="rounded-3xl border border-white/8 bg-white/4 p-5 text-left transition-colors hover:bg-white/8"
          >
            <span className="grid size-10 place-items-center rounded-2xl bg-sky-500/15 text-sky-300">
              <IconImage className="size-5" />
            </span>
            <div className="mt-4 flex items-center gap-2">
              <h2 className="text-[17px] font-medium text-zinc-100">Generate Image</h2>
              <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-400">
                系统自带
              </span>
            </div>
            <p className="mt-1 font-mono text-[12px] text-zinc-600">{GENERATE_IMAGE_TOOL_ID}</p>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {imageCurrent ? `当前模型 ${currentName}` : "请先在设置中配置渠道并启用图片模型"}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setSelected(GENERATE_VIDEO_TOOL_ID)}
            className="rounded-3xl border border-white/8 bg-white/4 p-5 text-left transition-colors hover:bg-white/8"
          >
            <span className="grid size-10 place-items-center rounded-2xl bg-sky-500/15 text-sky-300">
              <IconVideo className="size-5" />
            </span>
            <div className="mt-4 flex items-center gap-2">
              <h2 className="text-[17px] font-medium text-zinc-100">Generate Video</h2>
              <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-400">
                系统自带
              </span>
            </div>
            <p className="mt-1 font-mono text-[12px] text-zinc-600">{GENERATE_VIDEO_TOOL_ID}</p>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {videoCurrent
                ? `${videoCurrent.channelName} · ${videoCurrent.model.name} · ${videoParams.resolution} · ${videoParams.ratio} · ${videoParams.duration}s`
                : "请先在设置中配置渠道并启用视频模型"}
            </p>
          </button>
        </div>
      </div>
    </div>
  );
}

function SectionTabs({
  value,
  onChange,
}: {
  value: "tools" | "skills" | "mcp";
  onChange: (value: "tools" | "skills" | "mcp") => void;
}) {
  const items = [
    { id: "skills" as const, label: "技能" },
    { id: "mcp" as const, label: "MCP" },
    { id: "tools" as const, label: "工具" },
  ];
  return (
    <div className="px-8 pt-6">
      <div className="inline-flex rounded-full bg-white/10 p-1" role="tablist" aria-label="技能分类">
        {items.map((item) => {
          const active = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={`h-8 min-w-[72px] rounded-full px-4 text-[13px] ${
                active ? "tf-tab-spectrum" : "text-zinc-300 hover:text-zinc-100"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ModelPickList({
  options,
  selected,
  describe,
  emptyText,
  onOpenSettings,
  onPick,
}: {
  options: ModelOption[] | null;
  selected: string;
  describe: (option: ModelOption) => string;
  emptyText: string;
  onOpenSettings: () => void;
  onPick: (option: ModelOption) => void;
}) {
  if (!options) return <div className="mt-4 h-16" aria-hidden />;
  if (options.length === 0) {
    return (
      <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-white/4 px-4 py-3">
        <p className="text-sm text-zinc-400">{emptyText}</p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="h-8 shrink-0 rounded-full bg-white px-3 text-[13px] text-zinc-950"
        >
          去设置
        </button>
      </div>
    );
  }
  const groups = new Map<string, ModelOption[]>();
  for (const option of options) {
    const list = groups.get(option.channelId);
    if (list) list.push(option);
    else groups.set(option.channelId, [option]);
  }
  return (
    <div className="tf-scroll-hide mt-4 max-h-[min(520px,58vh)] overflow-y-auto">
      {[...groups.values()].map((items) => (
        <div key={items[0].channelId} className="mb-3">
          <div className="flex items-center justify-between px-3 pb-1 pt-2">
            <p className="text-[11px] tracking-wide text-zinc-500">{items[0].channelName}</p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[12px] text-zinc-400 hover:text-zinc-200"
            >
              管理渠道
            </button>
          </div>
          {items.map((item) => {
            const active = item.value === selected;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() => onPick(item)}
                className={`mb-1 flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left ${
                  active ? "bg-white/10" : "hover:bg-white/6"
                }`}
              >
                <BrandLogo source={item.model.id} className="mt-0.5 size-5" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-zinc-100">{item.model.name}</span>
                  <span className="mt-1 block text-xs leading-5 text-zinc-500">{describe(item)}</span>
                </span>
                {active ? <IconCheck className="mt-0.5 text-zinc-200" /> : null}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function VideoToolDetail({
  options,
  params,
  onBack,
  onOpenSettings,
  onChange,
}: {
  options: ModelOption[] | null;
  params: VideoGenParams;
  onBack: () => void;
  onOpenSettings: () => void;
  onChange: (patch: Partial<VideoGenParams>) => void;
}) {
  const spec = specForVideoModel(params.model,params.channel);
  return (
    <div className="flex min-h-0 flex-1 flex-col px-8 py-10">
      <div className="mx-auto flex w-full max-w-[800px] flex-col">
        <button
          type="button"
          onClick={onBack}
          className="mb-6 flex items-center gap-1 self-start text-sm text-zinc-500 hover:text-zinc-200"
        >
          <IconChevron className="size-4 rotate-90" />
          返回工具
        </button>
        <div className="flex items-start gap-4">
          <span className="grid size-12 place-items-center rounded-2xl bg-sky-500/15 text-sky-300">
            <IconVideo className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-medium text-zinc-100">Generate Video</h1>
              <span className="rounded-full bg-white/8 px-2 py-0.5 text-[11px] text-zinc-400">
                系统自带
              </span>
            </div>
            <p className="mt-1 font-mono text-[13px] text-zinc-500">{GENERATE_VIDEO_TOOL_ID}</p>
            <p className="mt-3 text-sm leading-6 text-zinc-400">
              Agent 要成片时调用这把工具。列表来自设置里各渠道启用的视频模型，分辨率和时长在这里选定。
            </p>
          </div>
        </div>

        <section className="mt-10 rounded-3xl border border-white/8 bg-white/4 p-5">
          <p className="text-[12px] font-medium tracking-wide text-zinc-500">视频模型</p>
          <p className="mt-1 text-sm text-zinc-500">Agent 默认使用这里选中的模型，对话里不再挑选。</p>
          <ModelPickList
            options={options}
            selected={selectionValue(params.channel, params.model)}
            describe={videoModelNote}
            emptyText="还没有可用的视频模型。请先在设置里配置渠道，并启用用途为「视频」的模型。"
            onOpenSettings={onOpenSettings}
            onPick={(item) => onChange({ channel: item.channelId, model: item.model.id })}
          />
        </section>

        <section className="mt-4 rounded-3xl border border-white/8 bg-white/4 p-5">
          <p className="text-[12px] font-medium tracking-wide text-zinc-500">默认参数</p>
          <p className="mt-1 text-sm text-zinc-500">
            Agent 生成前会再让你确认。
            {spec.textResolutions
              ? " MiniMax H3 没有参考图时只能用 768P / 1080P，2K / 4K 会在确认时降下来。"
              : ` ${spec.note}`}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {spec.resolutions.map((item) => (
              <Chip
                key={item}
                active={params.resolution === item}
                label={item}
                onClick={() => onChange({ resolution: item as VideoResolution })}
              />
            ))}
            {spec.ratios.map((item) => (
              <Chip
                key={item}
                active={params.ratio === item}
                label={item}
                onClick={() => onChange({ ratio: item as VideoRatio })}
              />
            ))}
            {rulesFor(spec,params.resolution).durations.map((item) => (
              <Chip
                key={item}
                active={params.duration === item}
                label={`${item}s`}
                onClick={() => onChange({ duration: item })}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function Chip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-8 rounded-full px-3 text-[13px] ${
        active ? "bg-white text-zinc-950" : "bg-white/8 text-zinc-200 hover:bg-white/12"
      }`}
    >
      {label}
    </button>
  );
}
