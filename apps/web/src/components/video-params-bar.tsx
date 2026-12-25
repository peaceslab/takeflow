"use client";

import { useEffect, useState } from "react";
import { FloatMenu, useModelOptions } from "./image-params-bar";
import { ParamsChip, ParamsPopover, ParamsSection, RatioMark } from "./params-popover";
import { selectionValue } from "@/lib/model-catalog";
import { useWorkspace } from "@/lib/workspace-context";
import {
  isVideoGenerateModeCompatible,
  resolveVideoGenerateMode,
  specForVideoModel,
  videoGenerateModes,
  videoResolutions,
  type VideoGenerateMode,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";

type MenuKey = "model" | "settings" | null;

export function VideoParamsBar({
  upward = true,
  imageCount = 0,
}: {
  upward?: boolean;
  imageCount?: number;
}) {
  const { videoParams, setVideoParams } = useWorkspace();
  const options = useModelOptions("video");
  const [menu, setMenu] = useState<MenuKey>(null);
  const spec = specForVideoModel(videoParams.model);
  const resolutions = videoResolutions(spec.id, imageCount > 0);
  const selected = selectionValue(videoParams.channel, videoParams.model);
  const current = options?.find((item) => item.value === selected);
  const modes = videoGenerateModes(videoParams.model);
  const activeMode = resolveVideoGenerateMode(videoParams.mode, imageCount, videoParams.model);
  const activeModeLabel = modes.find((item) => item.value === activeMode)?.label || "文生视频";
  const summary = [activeModeLabel, videoParams.ratio, videoParams.resolution, `${videoParams.duration} 秒`].join(
    " · ",
  );

  useEffect(() => {
    if (!resolutions.includes(videoParams.resolution)) {
      setVideoParams({ resolution: resolutions[0] });
    }
  }, [imageCount, resolutions, setVideoParams, videoParams.resolution]);

  useEffect(() => {
    if (!options?.length || current) return;
    setVideoParams({ channel: options[0].channelId, model: options[0].model.id });
  }, [current, options, setVideoParams]);

  if (!options) return <span className="inline-block h-8" aria-hidden />;

  if (options.length === 0) {
    return <span className="px-2 text-[13px] text-amber-300">请先在设置中配置渠道并启用视频模型</span>;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <FloatMenu
        upward={upward}
        wide
        title="视频模型"
        open={menu === "model"}
        onToggle={() => setMenu((value) => (value === "model" ? null : "model"))}
        onClose={() => setMenu(null)}
        label={current?.model.name || spec.name}
        items={options.map((item) => ({
          id: item.value,
          label: item.model.name,
          desc: item.model.note || specForVideoModel(item.model.id).note,
          channel: item.channelName,
        }))}
        value={selected}
        onSelect={(id) => {
          const picked = options.find((item) => item.value === id);
          if (picked) setVideoParams({ channel: picked.channelId, model: picked.model.id });
          setMenu(null);
        }}
      />
      <ParamsPopover
        upward={upward}
        open={menu === "settings"}
        onToggle={() => setMenu((value) => (value === "settings" ? null : "settings"))}
        onClose={() => setMenu(null)}
        summary={summary}
        title="视频参数"
      >
        <ParamsSection title="生成模式" columns={Math.max(modes.length, 1)}>
          {modes.map((item) => {
            const compatible = isVideoGenerateModeCompatible(item.value, imageCount, videoParams.model);
            return (
              <ParamsChip
                key={item.value}
                active={activeMode === item.value}
                disabled={!compatible}
                title={
                  compatible ? undefined : imageCount === 0 ? "先上传参考图" : "当前参考图数量不支持"
                }
                onClick={() => {
                  if (!compatible) return;
                  setVideoParams({ mode: item.value as VideoGenerateMode });
                }}
              >
                {item.label}
              </ParamsChip>
            );
          })}
        </ParamsSection>
        <ParamsSection title="比例" columns={Math.min(spec.ratios.length, 4)}>
          {spec.ratios.map((item) => (
            <ParamsChip
              key={item}
              active={videoParams.ratio === item}
              onClick={() => setVideoParams({ ratio: item as VideoRatio })}
            >
              {item === "adaptive" ? null : <RatioMark value={item} />}
              {item === "adaptive" ? "自适应" : item}
            </ParamsChip>
          ))}
        </ParamsSection>
        <ParamsSection title="分辨率" columns={Math.max(resolutions.length, 1)}>
          {resolutions.map((item) => (
            <ParamsChip
              key={item}
              active={videoParams.resolution === item}
              onClick={() => setVideoParams({ resolution: item as VideoResolution })}
            >
              {item}
            </ParamsChip>
          ))}
        </ParamsSection>
        <ParamsSection title="时长" columns={Math.min(spec.durations.length, 6)}>
          {spec.durations.map((item) => (
            <ParamsChip
              key={item}
              active={videoParams.duration === item}
              onClick={() => setVideoParams({ duration: item })}
            >
              {item} 秒
            </ParamsChip>
          ))}
        </ParamsSection>
      </ParamsPopover>
    </div>
  );
}
