"use client";

import {
  estimateVideoCost,
  billingLabels,
  allowedResolutions,
  rulesFor,
  modesFor,
} from "@/lib/video-limits";
import { useEffect, useState } from "react";
import { ModelGuideCard } from "./chat-params-bar";
import { IconVideo } from "./icons";
import { FloatMenu, useModelOptions } from "./image-params-bar";
import {
  ParamsChip,
  ParamsPopover,
  ParamsSection,
  RatioMark,
} from "./params-popover";
import { selectionValue } from "@/lib/model-catalog";
import { useWorkspace } from "@/lib/workspace-context";
import {
  isVideoCapabilityModeCompatible,
  pickCompatibleVideoCapabilityMode,
  specForVideoModel,
  type VideoGenerateMode,
  type VideoRatio,
  type VideoResolution,
} from "@/lib/video-models";

type MenuKey = "model" | "settings" | null;

/** 首页在还没有可用视频模型时的醒目引导，宽度跟随输入框。 */
export function VideoModelGuide() {
  const { setView } = useWorkspace();
  const options = useModelOptions("video");
  if (!options || options.length > 0) return null;
  return (
    <ModelGuideCard
      onAction={() => setView("settings")}
      icon={<IconVideo className="size-[18px]" />}
      title="还没有可用的视频模型"
      description="连接一个云端渠道并启用视频模型，就能开始生成视频。"
    />
  );
}

export function VideoParamsBar({
  upward = true,
  imageCount = 0,
  videoCount = 0,
  audioCount = 0,
  showEmptyHint = true,
}: {
  upward?: boolean;
  imageCount?: number;
  videoCount?: number;
  audioCount?: number;
  /** 没有可用模型时是否在工具栏内提示；首页改为在输入框下方展示引导卡片。 */
  showEmptyHint?: boolean;
}) {
  const { videoParams, setVideoParams } = useWorkspace();
  const options = useModelOptions("video");
  const [menu, setMenu] = useState<MenuKey>(null);
  const spec = specForVideoModel(videoParams.model, videoParams.channel);
  const resolutions = allowedResolutions(spec, {
    imageCount,
    videoCount,
    audioCount,
  });
  const rule = rulesFor(spec, videoParams.resolution);
  const selected = selectionValue(videoParams.channel, videoParams.model);
  const current = options?.find((item) => item.value === selected);
  const modes = modesFor(spec, videoParams.resolution);
  const counts = { imageCount, videoCount, audioCount };
  const activeMode =
    modes.find(
      (m) =>
        m.value === videoParams.mode &&
        isVideoCapabilityModeCompatible(m, counts),
    )?.value ?? pickCompatibleVideoCapabilityMode(modes, counts);
  const activeModeLabel =
    modes.find((item) => item.value === activeMode)?.label || "文生视频";
  const summary = [
    activeModeLabel,
    videoParams.ratio,
    videoParams.resolution,
    `${videoParams.duration} 秒`,
    spec.billing && billingLabels[spec.billing],
  ]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    if (!rule.durations.includes(videoParams.duration))
      setVideoParams({
        duration: rule.durations.includes(spec.defaultDuration)
          ? spec.defaultDuration
          : rule.durations[0],
      });
    if (resolutions.length && !resolutions.includes(videoParams.resolution)) {
      setVideoParams({ resolution: resolutions[0] });
    }
  }, [
    imageCount,
    resolutions,
    setVideoParams,
    videoParams.resolution,
    videoParams.duration,
    spec.defaultDuration,
    rule.durations,
  ]);

  useEffect(() => {
    if (!options?.length || current) return;
    setVideoParams({
      channel: options[0].channelId,
      model: options[0].model.id,
    });
  }, [current, options, setVideoParams]);

  if (!options) return <span className="inline-block h-8" aria-hidden />;

  if (options.length === 0) {
    if (!showEmptyHint) return null;
    return (
      <span className="px-2 text-[13px] text-amber-300">
        请先在设置中配置渠道并启用视频模型
      </span>
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <FloatMenu
        upward={upward}
        wide
        title="视频模型"
        open={menu === "model"}
        onToggle={() =>
          setMenu((value) => (value === "model" ? null : "model"))
        }
        onClose={() => setMenu(null)}
        label={current?.model.name || spec.name}
        items={options.map((item) => ({
          id: item.value,
          label: item.model.name,
          desc:
            item.model.note ||
            specForVideoModel(item.model.id, item.channelId).note,
          channel: item.channelName,
        }))}
        value={selected}
        onSelect={(id) => {
          const picked = options.find((item) => item.value === id);
          if (picked)
            setVideoParams({
              channel: picked.channelId,
              model: picked.model.id,
            });
          setMenu(null);
        }}
      />
      <ParamsPopover
        upward={upward}
        open={menu === "settings"}
        onToggle={() =>
          setMenu((value) => (value === "settings" ? null : "settings"))
        }
        onClose={() => setMenu(null)}
        summary={summary}
        title="视频参数"
      >
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded bg-blue-400/10 px-2 py-1 text-blue-300">
            {spec.billing ? billingLabels[spec.billing] : "计费待确认"}
          </span>
          <span className="self-center text-emerald-300">
            {estimateVideoCost(spec.limits, videoParams.duration)}
          </span>
          {!rule.maxVideos && (
            <span className="self-center text-zinc-400">不支持参考视频</span>
          )}
        </div>
        <ParamsSection title="生成模式" columns={Math.max(modes.length, 1)}>
          {modes.map((item) => {
            const compatible = isVideoCapabilityModeCompatible(item, {
              imageCount,
              videoCount,
              audioCount,
            });
            return (
              <ParamsChip
                key={item.value}
                active={activeMode === item.value}
                disabled={!compatible}
                title={
                  compatible
                    ? undefined
                    : imageCount === 0
                      ? "请检查参考素材类型和数量"
                      : "当前参考图数量不支持"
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
        {!resolutions.length && (
          <p role="alert" className="text-xs text-amber-300">
            当前规格不支持这些参考图，请移除素材或更换模型。
          </p>
        )}
        <ParamsSection
          title={resolutions.length === 1 ? "分辨率 · 固定" : "分辨率"}
          columns={Math.max(resolutions.length, 1)}
        >
          {resolutions.map((item) => (
            <ParamsChip
              key={item}
              active={videoParams.resolution === item}
              onClick={() =>
                setVideoParams({ resolution: item as VideoResolution })
              }
            >
              {item}
            </ParamsChip>
          ))}
        </ParamsSection>
        <ParamsSection
          title={rule.durations.length === 1 ? "时长 · 固定" : "时长"}
          columns={Math.min(rule.durations.length, 6)}
        >
          {rule.durations.map((item) => (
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
