"use client";

import { automaticProtocol } from "@/lib/model-routing";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  MODEL_CAPABILITIES,
  catalogChannels,
  setModelCapability,
  setModelProtocol,
  type CatalogModel,
  type ModelCapability,
} from "@/lib/model-catalog";
import type { ChannelSettingsState } from "@/lib/settings-store";
import { IconCheck, IconChevron, IconSearch, IconTrash } from "./icons";
import { GroupLabel, ModelRow, ModelSelection } from "./model-catalog-editor";
import { Button, Section } from "./settings-ui";

const GROUP_LIMIT = 30;

type FilterOption = { id: string; label: string; count?: number };

/** 跨渠道总览：汇总所有渠道已添加的模型，一处改用途或删除。 */
export function AllModelsPanel({
  settings,
  onPatchModel,
  onSelectModels,
  saveStatus,
  onRemoveModel,
  onClearModels,
}: {
  settings: ChannelSettingsState;
  saveStatus: string;
  onSelectModels: (matches: Map<string, CatalogModel[]>, enabled: boolean) => void;
  onPatchModel: (channelId: string, modelId: string, patch: (model: CatalogModel) => CatalogModel) => void;
  onRemoveModel: (channelId: string, modelId: string) => void;
  onClearModels: () => void;
}) {
  const [query, setQuery] = useState("");
  const [channelFilter, setChannelFilter] = useState<string[]>([]);
  const [capabilityFilter, setCapabilityFilter] = useState<string[]>([]);

  const channels = useMemo(
    () =>
      catalogChannels(settings)
        .filter((channel) => channel.models.length > 0)
        .sort((a, b) => Number(b.ready && b.enabled) - Number(a.ready && a.enabled)),
    [settings],
  );

  // 删空的渠道会从列表里消失，选中项里的失效渠道要顺手清掉。
  const selectedChannels = useMemo(
    () => channelFilter.filter((id) => channels.some((channel) => channel.id === id)),
    [channelFilter, channels],
  );

  const visibleChannels = useMemo(
    () => channels.filter((channel) => selectedChannels.length === 0 || selectedChannels.includes(channel.id)),
    [channels, selectedChannels],
  );

  const counts = useMemo(() => {
    const result: Record<"all" | ModelCapability, number> = {
      all: 0,
      chat: 0,
      image: 0,
      video: 0,
      audio: 0,
      unknown: 0,
    };
    for (const channel of visibleChannels) {
      for (const model of channel.models) {
        result.all += 1;
        result[model.capability] += 1;
      }
    }
    return result;
  }, [visibleChannels]);

  const enabledTotal = visibleChannels.reduce(
    (sum, channel) => sum + channel.models.filter((model) => model.enabled).length,
    0,
  );
  const removableTotal = channels.reduce(
    (sum, channel) => sum + channel.models.length,
    0,
  );

  const channelOptions: FilterOption[] = channels.map((channel) => ({
    id: channel.id,
    label: channel.name,
    count: channel.models.length,
  }));
  const capabilityOptions: FilterOption[] = MODEL_CAPABILITIES.map((item) => ({
    id: item.id,
    label: item.label,
    count: counts[item.id],
  }));

  const needle = query.trim().toLowerCase();
  const capabilityActive = capabilityFilter.length > 0;
  const groups = useMemo(() => {
    return visibleChannels
      .map((channel) => {
        const matched = channel.models.filter(
          (model) =>
            (!capabilityActive || capabilityFilter.includes(model.capability)) &&
            (!needle ||
              model.id.toLowerCase().includes(needle) ||
              model.name.toLowerCase().includes(needle) ||
              channel.name.toLowerCase().includes(needle)),
        );
        const enabled = matched.filter((model) => model.enabled);
        const disabled = matched.filter((model) => !model.enabled);
        const limit = needle || capabilityActive ? 200 : GROUP_LIMIT;
        return { channel, matched, enabled, disabled: disabled.slice(0, limit), disabledTotal: disabled.length };
      })
      .filter((group) => group.enabled.length > 0 || group.disabled.length > 0);
  }, [visibleChannels, capabilityActive, capabilityFilter, needle]);

  const total = groups.reduce((sum, group) => sum + group.matched.length, 0);
  const selected = groups.reduce((sum, group) => sum + group.enabled.length, 0);

  function clearAll() {
    if (
      !window.confirm(
        `确定删除所有渠道里已添加的 ${removableTotal} 个模型？此操作不可恢复。`,
      )
    ) {
      return;
    }
    onClearModels();
  }

  return (
    <Section
      title="已添加模型"
      description={`已启用 ${enabledTotal} / 共 ${counts.all} 个 · 仅统计云端和自定义渠道。本地模型在对应渠道管理。`}
      actions={
        <div className="relative w-60">
          <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索渠道或模型"
            className="h-8 w-full rounded-lg border border-white/8 bg-black/30 pl-8 pr-3 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-white/25"
          />
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelectFilter
            label="渠道"
            allLabel="全部渠道"
            options={channelOptions}
            selected={selectedChannels}
            onChange={setChannelFilter}
          />
          <MultiSelectFilter
            label="类型"
            allLabel="全部类型"
            options={capabilityOptions}
            selected={capabilityFilter}
            onChange={setCapabilityFilter}
          />
        </div>
        <span role="status" className="text-xs text-zinc-400">{saveStatus}</span>
        <ModelSelection
          total={total}
          enabled={selected}
          onSelect={(enabled) =>
            onSelectModels(new Map(groups.map(({ channel, matched }) => [channel.id, matched])), enabled)
          }
        />
        <Button variant="danger" disabled={removableTotal === 0} onClick={clearAll}>
          <IconTrash className="size-3.5" />
          一键删除所有
        </Button>
      </div>

      <div className="px-2 pb-2 pt-3">
        {total === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-zinc-600">
            {counts.all === 0 ? "还没有添加模型，先到左侧渠道里拉取或手动添加。" : "没有匹配的模型。"}
          </p>
        ) : (
          groups.map(({ channel, enabled, disabled, disabledTotal }) => (
            <div key={channel.id}>
              <GroupLabel
                label={`${channel.name} · 已启用 ${enabled.length}/${enabled.length + disabledTotal}${
                  channel.enabled ? "" : " · 渠道已关闭"
                }${channel.ready ? "" : " · 未配置"}`}
                tone="on"
              />
              {enabled.map((model) => (
                <ModelRow
                  key={model.id}
                  model={model}
                  channelId={channel.id}
                  onToggle={() => onPatchModel(channel.id, model.id, (item) => ({ ...item, enabled: !item.enabled }))}
                  onCapability={(next) =>
                    onPatchModel(channel.id, model.id, (item) => setModelCapability(item, next, channel.id))
                  }
                  onProtocol={(next) => onPatchModel(channel.id, model.id, (item) => next ? setModelProtocol(item, next) : automaticProtocol(item, channel.id))}
                  onRemove={() => onRemoveModel(channel.id, model.id)}
                />
              ))}
              {disabled.length > 0 ? (
                <div className="flex items-center gap-2 px-3 pb-1 pt-2">
                  <span className="text-[11px] text-zinc-500">未启用 {disabledTotal}</span>
                  <span className="h-px flex-1 bg-white/6" />
                </div>
              ) : null}
              {disabled.map((model) => (
                <ModelRow
                  key={model.id}
                  model={model}
                  channelId={channel.id}
                  onToggle={() => onPatchModel(channel.id, model.id, (item) => ({ ...item, enabled: !item.enabled }))}
                  onCapability={(next) =>
                    onPatchModel(channel.id, model.id, (item) => setModelCapability(item, next, channel.id))
                  }
                  onProtocol={(next) => onPatchModel(channel.id, model.id, (item) => next ? setModelProtocol(item, next) : automaticProtocol(item, channel.id))}
                  onRemove={() => onRemoveModel(channel.id, model.id)}
                />
              ))}
              {disabledTotal > disabled.length ? (
                <p className="px-3 pb-1 pt-1 text-[11px] text-zinc-600">
                  只显示前 {GROUP_LIMIT} 个未启用模型，可用搜索或分类找到其余模型。
                </p>
              ) : null}
            </div>
          ))
        )}
      </div>
    </Section>
  );
}

/** 多选筛选下拉：不选任何项即「全部」，选择多项时取并集。 */
function MultiSelectFilter({
  label,
  allLabel,
  options,
  selected,
  onChange,
}: {
  label: string;
  allLabel: string;
  options: FilterOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    function close() {
      setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  const summary =
    selected.length === 0
      ? allLabel
      : selected.length === 1
        ? options.find((item) => item.id === selected[0])?.label ?? `已选 1 个${label}`
        : `已选 ${selected.length} 个`;
  const allSelected = options.length > 0 && selected.length === options.length;

  const panel = open
    ? createPortal(
        <div
          ref={panelRef}
          style={{
            position: "fixed",
            left: Math.max(12, Math.min(anchor?.left ?? 12, window.innerWidth - 244)),
            top: (anchor?.bottom ?? 0) + 6,
            width: 232,
          }}
          className="z-[80] overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
        >
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-xs text-zinc-500">{label}</span>
            <button
              type="button"
              onClick={() => onChange(allSelected ? [] : options.map((item) => item.id))}
              className="text-[11px] text-zinc-400 hover:text-zinc-100"
            >
              {allSelected ? "清空" : "全选"}
            </button>
          </div>
          <div className="tf-scroll-hide max-h-72 overflow-y-auto">
            {options.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-zinc-600">暂无可选项</p>
            ) : (
              options.map((item) => {
                const active = selected.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      onChange(active ? selected.filter((id) => id !== item.id) : [...selected, item.id])
                    }
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm hover:bg-white/6 ${
                      active ? "text-zinc-100" : "text-zinc-300"
                    }`}
                  >
                    <span
                      className={`grid size-4 shrink-0 place-items-center rounded-[4px] border ${
                        active ? "border-sky-400 bg-sky-400 text-[#101723]" : "border-white/20"
                      }`}
                    >
                      {active ? <IconCheck className="size-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {typeof item.count === "number" ? (
                      <span className="shrink-0 text-[11px] text-zinc-500">{item.count}</span>
                    ) : null}
                  </button>
                );
              })
            )}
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
          setOpen((value) => !value);
        }}
        className={`flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] ${
          selected.length > 0
            ? "border-white/20 bg-white/8 text-zinc-100"
            : "border-white/8 bg-black/30 text-zinc-300 hover:text-zinc-100"
        }`}
      >
        <span className="max-w-[10rem] truncate">
          {label}：{summary}
        </span>
        <IconChevron className="text-zinc-500" />
      </button>
      {panel}
    </>
  );
}
