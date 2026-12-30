"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BrandLogo } from "./brand-logo";
import { ModelGuideCard } from "./chat-params-bar";
import { IconCheck, IconChevron, IconImage } from "./icons";
import { ParamsChip, ParamsPopover, ParamsSection, RatioMark } from "./params-popover";
import { IMAGE_COUNTS, IMAGE_RATIOS, specForModel } from "@/lib/image-models";
import { modelOptions, selectionValue, type ModelOption } from "@/lib/model-catalog";
import { CHANNELS_CHANGED_EVENT, loadChannelSettings } from "@/lib/settings-store";
import { useWorkspace } from "@/lib/workspace-context";
import type { ImageCount, ImageModelSpec, ImageQuality, ImageResolution } from "@/lib/image-models";

const QUALITY_LABEL: Record<ImageQuality, string> = {
  low: "标准",
  medium: "品质",
  high: "旗舰",
};

export function imageModelNote(option: ModelOption, spec: ImageModelSpec = specForModel(option.model.id)) {
  if (option.model.capability === "unknown") return "未分类 · 需在设置里确认用途";
  if (option.model.note) return option.model.note;
  return `${spec.resolutions.join(" / ")}${spec.qualities.length ? ` · ${spec.qualities.map((item) => QUALITY_LABEL[item]).join(" / ")}` : ""}`;
}

/** 读取渠道里启用的某类模型，设置变化时刷新。 */
export function useModelOptions(capability: ModelOption["model"]["capability"]) {
  const [options, setOptions] = useState<ModelOption[] | null>(null);
  useEffect(() => {
    const refresh = () => setOptions(modelOptions(loadChannelSettings(), capability));
    refresh();
    window.addEventListener(CHANNELS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CHANNELS_CHANGED_EVENT, refresh);
  }, [capability]);
  return options;
}

type MenuKey = "model" | "settings" | null;

export function ImageParamsBar({
  upward = true,
  showEmptyHint = true,
}: {
  upward?: boolean;
  /** 没有可用模型时是否在工具栏内提示；首页改为在输入框下方展示引导卡片。 */
  showEmptyHint?: boolean;
}) {
  const { imageParams, setImageParams } = useWorkspace();
  const options = useModelOptions("image");
  const [menu, setMenu] = useState<MenuKey>(null);
  const spec = specForModel(imageParams.model);
  const selected = selectionValue(imageParams.channel, imageParams.model);
  const current = options?.find((item) => item.value === selected);
  const summary = [
    imageParams.ratio,
    imageParams.resolution,
    spec.qualities.length ? QUALITY_LABEL[imageParams.quality] : "",
  ]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    if (!options?.length || current) return;
    setImageParams({ channel: options[0].channelId, model: options[0].model.id });
  }, [current, options, setImageParams]);

  if (!options) return <span className="inline-block h-8" aria-hidden />;

  if (options.length === 0) {
    if (!showEmptyHint) return null;
    return <span className="px-2 text-[13px] text-amber-300">请先在设置中配置渠道并启用图片模型</span>;
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <FloatMenu
        upward={upward}
        wide
        title="图片模型"
        open={menu === "model"}
        onToggle={() => setMenu((value) => (value === "model" ? null : "model"))}
        onClose={() => setMenu(null)}
        label={current?.model.name || spec.name}
        logoSource={imageParams.model}
        listLogo
        items={options.map((item) => ({
          id: item.value,
          label: item.model.name,
          desc: imageModelNote(item),
          channel: item.channelName,
        }))}
        value={selected}
        onSelect={(id) => {
          const picked = options.find((item) => item.value === id);
          if (picked) setImageParams({ channel: picked.channelId, model: picked.model.id });
          setMenu(null);
        }}
      />
      <ParamsPopover
        upward={upward}
        open={menu === "settings"}
        onToggle={() => setMenu((value) => (value === "settings" ? null : "settings"))}
        onClose={() => setMenu(null)}
        summary={summary}
        title="图片参数"
      >
        <ParamsSection title="比例" columns={4}>
          {IMAGE_RATIOS.map((item) => (
            <ParamsChip
              key={item}
              active={imageParams.ratio === item}
              onClick={() => setImageParams({ ratio: item })}
            >
              <RatioMark value={item} />
              {item}
            </ParamsChip>
          ))}
        </ParamsSection>
        <ParamsSection title="分辨率" columns={Math.max(spec.resolutions.length, 1)}>
          {spec.resolutions.map((item) => (
            <ParamsChip
              key={item}
              active={imageParams.resolution === item}
              onClick={() => setImageParams({ resolution: item as ImageResolution })}
            >
              {item}
            </ParamsChip>
          ))}
        </ParamsSection>
        {spec.qualities.length > 0 ? (
          <ParamsSection title="画质" columns={spec.qualities.length}>
            {spec.qualities.map((item) => (
              <ParamsChip
                key={item}
                active={imageParams.quality === item}
                onClick={() => setImageParams({ quality: item as ImageQuality })}
              >
                {QUALITY_LABEL[item]}
              </ParamsChip>
            ))}
          </ParamsSection>
        ) : null}
      </ParamsPopover>
    </div>
  );
}

/** 首页在还没有可用图片模型时的醒目引导，宽度跟随输入框。 */
export function ImageModelGuide() {
  const { setView } = useWorkspace();
  const options = useModelOptions("image");
  if (!options || options.length > 0) return null;
  return (
    <ModelGuideCard
      onAction={() => setView("settings")}
      icon={<IconImage className="size-[18px]" />}
      title="还没有可用的图片模型"
      description="连接一个云端渠道并启用图片模型，就能开始生成图片。"
    />
  );
}

export function ImageCountPicker({ upward = true }: { upward?: boolean }) {
  const { imageParams, setImageParams } = useWorkspace();
  const [open, setOpen] = useState(false);

  return (
    <FloatMenu
      upward={upward}
      open={open}
      onToggle={() => setOpen((value) => !value)}
      onClose={() => setOpen(false)}
      label={`×${imageParams.count}`}
      items={IMAGE_COUNTS.map((item) => ({ id: String(item), label: `×${item}` }))}
      value={String(imageParams.count)}
      onSelect={(id) => {
        setImageParams({ count: Number(id) as ImageCount });
        setOpen(false);
      }}
    />
  );
}

export function FloatMenu({
  upward = true,
  wide,
  title,
  open,
  onToggle,
  onClose,
  label,
  logoSource,
  listLogo,
  items,
  value,
  onSelect,
}: {
  upward?: boolean;
  wide?: boolean;
  title?: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  label: string;
  logoSource?: string;
  listLogo?: boolean;
  items: Array<{ id: string; label: string; desc?: string; channel?: string }>;
  value: string;
  onSelect: (id: string) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) {
        return;
      }
      onClose();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, onClose]);

  const panel = open
    ? createPortal(
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            left: Math.max(12, Math.min(anchor?.left ?? 12, window.innerWidth - (wide ? 340 : 180) - 12)),
            ...(upward
              ? { bottom: window.innerHeight - (anchor?.top ?? 0) + 8 }
              : { top: (anchor?.bottom ?? 0) + 8 }),
            width: wide ? 340 : 200,
          }}
          className="z-[80] overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
        >
          {title ? (
            <div className="px-3 py-2 text-xs text-zinc-500">{title}</div>
          ) : null}
          <div className="tf-scroll-hide max-h-[min(420px,60vh)] overflow-y-auto">
            {items.map((item, index) => {
              const selected = item.id === value;
              const showChannel = Boolean(item.channel) && item.channel !== items[index - 1]?.channel;
              return (
                <Fragment key={item.id}>
                {showChannel ? (
                  <div className="px-3 pb-1 pt-2 text-[11px] tracking-wide text-zinc-500">{item.channel}</div>
                ) : null}
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left ${
                    selected ? "bg-white/8" : "hover:bg-white/6"
                  }`}
                >
                  {listLogo ? <BrandLogo source={item.id} className="mt-0.5 size-5" /> : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-100">{item.label}</span>
                    {item.desc ? (
                      <span className="mt-1 block text-xs leading-5 text-zinc-500">
                        {item.desc}
                      </span>
                    ) : null}
                  </span>
                  {selected ? <IconCheck className="mt-0.5 text-zinc-200" /> : null}
                </button>
                </Fragment>
              );
            })}
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => {
          setAnchor(event.currentTarget.getBoundingClientRect());
          onToggle();
        }}
        className="flex h-8 max-w-[220px] items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-300 hover:bg-white/8"
      >
        <BrandLogo source={logoSource} className="size-3.5" />
        <span className="truncate">{label}</span>
        <IconChevron className="text-zinc-500" />
      </button>
      {panel}
    </>
  );
}
