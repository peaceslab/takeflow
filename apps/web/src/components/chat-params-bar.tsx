"use client";

import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BrandLogo } from "./brand-logo";
import { AssistantIcon } from "./workspace-icons";
import { IconCheck, IconChevron } from "./icons";
import {
  chatMenuItems,
  chatSelectionId,
  displayChatModelName,
  type ChatMenuItem,
  type ChatParams,
} from "@/lib/chat-models";
import { CHANNELS_CHANGED_EVENT, loadChannelSettings } from "@/lib/settings-store";
import { useWorkspace } from "@/lib/workspace-context";

export function ChatParamsBar({
  upward = true,
  showEmptyHint = true,
  chatParams: controlledParams,
  setChatParams: controlledSet,
}: {
  upward?: boolean;
  /** 没有可用模型时是否在工具栏内提示；首页改为在输入框下方展示引导卡片。 */
  showEmptyHint?: boolean;
  chatParams?: ChatParams;
  setChatParams?: (patch: Partial<ChatParams>) => void;
}) {
  if (controlledParams && controlledSet) {
    return (
      <ChatParamsBarView
        upward={upward}
        showEmptyHint={showEmptyHint}
        chatParams={controlledParams}
        setChatParams={controlledSet}
      />
    );
  }
  return <WorkspaceChatParamsBar upward={upward} showEmptyHint={showEmptyHint} />;
}

function WorkspaceChatParamsBar({ upward, showEmptyHint }: { upward: boolean; showEmptyHint: boolean }) {
  const { chatParams, setChatParams } = useWorkspace();
  return (
    <ChatParamsBarView
      upward={upward}
      showEmptyHint={showEmptyHint}
      chatParams={chatParams}
      setChatParams={setChatParams}
    />
  );
}

/** 读取当前可用的对话模型，设置变化或跨标签页改动时自动刷新。 */
function useChatMenuItems() {
  const [items, setItems] = useState<ChatMenuItem[] | null>(null);

  useEffect(() => {
    function refresh() {
      const settings = loadChannelSettings();
      setItems(chatMenuItems(settings, settings.ollama.models));
    }
    refresh();
    window.addEventListener(CHANNELS_CHANGED_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(CHANNELS_CHANGED_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return items;
}

/** 醒目引导卡本体：纯展示，动作由调用方注入，便于在 WorkspaceProvider 之外复用。 */
export function ModelGuideCard({
  icon,
  title,
  description,
  onAction,
  actionLabel = "去设置",
  className = "mt-3",
}: {
  icon: ReactNode;
  title: string;
  description: string;
  onAction?: () => void;
  actionLabel?: string;
  className?: string;
}) {
  return (
    <div
      className={`tf-guide-pulse flex items-center gap-3.5 rounded-2xl border border-[#c4d6f4]/25 bg-[#c4d6f4]/[0.07] px-5 py-4 ${className}`}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#c4d6f4]/15 text-[#c4d6f4]">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-100">{title}</p>
        <p className="mt-1 text-[13px] leading-6 text-zinc-400">{description}</p>
      </div>
      {onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 rounded-full bg-[#c4d6f4] px-3.5 py-1.5 text-[13px] font-medium text-[#101723] transition-colors hover:bg-[#d7e3fa]"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

/** 还没有可用对话模型时的醒目引导，宽度跟随输入框。画布在 Provider 外时可自行传 onAction。 */
export function ChatModelGuide({ className, onAction }: { className?: string; onAction?: () => void } = {}) {
  if (onAction) return <ChatModelGuideBody className={className} onAction={onAction} />;
  return <WorkspaceChatModelGuide className={className} />;
}

function WorkspaceChatModelGuide({ className }: { className?: string }) {
  const { setView } = useWorkspace();
  return <ChatModelGuideBody className={className} onAction={() => setView("settings")} />;
}

function ChatModelGuideBody({ className, onAction }: { className?: string; onAction: () => void }) {
  const items = useChatMenuItems();
  if (!items || items.length > 0) return null;
  return (
    <ModelGuideCard
      className={className}
      onAction={onAction}
      icon={<AssistantIcon className="size-[18px]" />}
      title="还没有可用的对话模型"
      description="在渠道设置中配置云端服务或测试 Ollama 连接，再启用渠道和对话模型。"
    />
  );
}

function ChatParamsBarView({
  upward,
  showEmptyHint,
  chatParams,
  setChatParams,
}: {
  upward: boolean;
  showEmptyHint: boolean;
  chatParams: ChatParams;
  setChatParams: (patch: Partial<ChatParams>) => void;
}) {
  const items = useChatMenuItems();
  const [open, setOpen] = useState(false);

  const selected = chatSelectionId(chatParams);

  useEffect(() => {
    if (!items || items.length === 0) return;
    if (items.some((item) => item.id === selected)) return;
    setChatParams({ channel: items[0].channel, model: items[0].model });
  }, [items, selected, setChatParams]);

  if (!items) {
    return <span className="inline-block h-8" aria-hidden />;
  }

  if (items.length === 0) {
    if (!showEmptyHint) return null;
    return <span className="px-2 text-[13px] text-amber-300">请连接对话模型或 Ollama</span>;
  }

  const current = items.find((item) => item.id === selected);

  return (
    <div className="flex min-w-0 items-center gap-1">
      <FloatMenu
        upward={upward}
        wide
        title="对话模型"
        open={open}
        onToggle={() => setOpen((value) => !value)}
        onClose={() => setOpen(false)}
        label={current?.label || displayChatModelName(chatParams.model)}
        logoSource={chatParams.channel === "ollama" ? "ollama" : chatParams.model}
        listLogo
        items={items.map((item) => ({
          id: item.id,
          label: item.label,
          desc: item.desc,
          channel: item.channelName,
        }))}
        value={selected}
        onSelect={(id) => {
          const picked = items.find((item) => item.id === id);
          if (!picked) return;
          setChatParams({ channel: picked.channel, model: picked.model });
          setOpen(false);
        }}
      />
    </div>
  );
}

function FloatMenu({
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
            left: Math.max(
              12,
              Math.min(anchor?.left || 12, window.innerWidth - (wide ? 352 : 212)),
            ),
            ...(upward
              ? { bottom: window.innerHeight - (anchor?.top || 0) + 8 }
              : { top: (anchor?.bottom || 0) + 8 }),
            width: wide ? 340 : 200,
          }}
          className="tf-scroll-hide z-[80] max-h-80 overflow-y-auto rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
        >
          {title ? <div className="px-3 py-2 text-xs text-zinc-500">{title}</div> : null}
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
                    <span className="block text-sm text-zinc-100">{item.label}</span>
                    {item.desc ? (
                      <span className="mt-1 block text-xs leading-5 text-zinc-500">{item.desc}</span>
                    ) : null}
                  </span>
                  {selected ? <IconCheck className="mt-0.5 text-zinc-200" /> : null}
                </button>
              </Fragment>
            );
          })}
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
        className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-300 hover:bg-white/8"
      >
        {logoSource ? <BrandLogo source={logoSource} className="size-3.5" /> : null}
        <span className="max-w-[9rem] truncate">{label}</span>
        <IconChevron className="text-zinc-500" />
      </button>
      {panel}
    </>
  );
}
