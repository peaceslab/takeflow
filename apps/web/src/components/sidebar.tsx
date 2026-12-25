"use client";

import { useState, type MouseEvent } from "react";
import {
  IconArchive,
  IconChat,
  IconPanel,
  IconPencil,
  IconPin,
} from "./icons";
import { BoardsIcon, ComposeIcon, LibraryIcon, PreferencesIcon, SkillsIcon } from "./workspace-icons";
import { useWorkspace } from "@/lib/workspace-context";
import type { AppView, Conversation } from "@/lib/types";

type SidebarProps = {
  collapsed: boolean;
  onToggle: () => void;
};

const NAV: { id: AppView; label: string; icon: typeof ComposeIcon }[] = [
  { id: "home", label: "创作", icon: ComposeIcon },
  { id: "canvas", label: "画布", icon: BoardsIcon },
  { id: "assets", label: "资产", icon: LibraryIcon },
  { id: "tools", label: "技能", icon: SkillsIcon },
];

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const {
    view,
    setView,
    conversations,
    activeId,
    goHome,
    selectConversation,
    renameConversation,
    archiveConversation,
    togglePinConversation,
  } = useWorkspace();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const showLabel = !collapsed;
  const visibleConversations = conversations.filter((item) => !item.archivedAt);

  function startRename(item: Conversation, event: MouseEvent) {
    event.stopPropagation();
    setEditingId(item.id);
    setDraftTitle(item.title);
  }

  function commitRename() {
    if (!editingId) return;
    renameConversation(editingId, draftTitle);
    setEditingId(null);
  }

  return (
    <aside
      className={`max-md:absolute max-md:inset-y-0 max-md:left-0 max-md:z-50 flex h-full shrink-0 flex-col overflow-hidden border-r border-white/6 bg-[#0a0a0a] transition-[width] duration-200 ease-out ${
        collapsed ? "w-16" : "w-60"
      }`}
    >
      <div className={`flex h-14 items-center ${collapsed ? "px-2" : "px-3"}`}>
        {collapsed ? (
          <button
            type="button"
            className="mx-auto grid size-8 place-items-center rounded-lg text-white transition-colors hover:bg-white/10"
            onClick={onToggle}
            aria-label="展开侧栏"
          >
            <span className="tf-mark size-7" />
          </button>
        ) : (
          <>
            <div className="tf-brand flex min-w-0 flex-1 items-center gap-2 px-1">
              <span className="tf-mark size-7" />
              <span className="truncate text-[18px] font-bold italic tracking-wide">
                TakeFlow
              </span>
            </div>
            <button
              type="button"
              onClick={onToggle}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
              aria-label="收起侧栏"
            >
              <IconPanel className="size-[18px]" />
            </button>
          </>
        )}
      </div>

      <nav className={`flex flex-col gap-1 ${showLabel ? "px-3" : "px-2"}`}>
        {NAV.map((item) => {
          const Icon = item.icon;
          const selected = view === item.id;

          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              aria-current={selected ? "page" : undefined}
              onClick={() => {
                if (!collapsed && window.innerWidth < 768) onToggle();
                if (item.id === "home") {
                  goHome();
                  return;
                }
                setView(item.id);
              }}
              className={`flex items-center rounded-xl text-sm transition-colors ${
                showLabel ? "h-10 gap-3.5 px-3" : "mx-auto size-10 justify-center"
              } ${
                selected
                  ? "bg-white/10 text-white"
                  : "text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
              }`}
            >
              <Icon className="size-5" />
              {showLabel ? <span className="whitespace-nowrap">{item.label}</span> : null}
            </button>
          );
        })}
      </nav>

      <div className={`mt-5 ${showLabel ? "px-3" : "px-2"}`}>
        {showLabel ? (
          <div className="mb-2 px-3 text-xs text-zinc-500">对话</div>
        ) : (
          <div className="mx-auto mb-2 h-px w-6 bg-white/10" />
        )}
        <div className="flex max-h-[calc(100vh-260px)] flex-col gap-1 overflow-y-auto">
          {visibleConversations.map((item) => {
            const current = view === "chat" && item.id === activeId;
            const pinned = Boolean(item.pinnedAt);
            const editing = editingId === item.id;

            if (!showLabel) {
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  onClick={() => selectConversation(item.id)}
                  className={`mx-auto flex size-10 items-center justify-center rounded-xl text-sm ${
                    current
                      ? "bg-white/10 text-white"
                      : "text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
                  }`}
                >
                  <IconChat className="size-5" />
                </button>
              );
            }

            return (
              <div
                key={item.id}
                className={`group flex h-10 items-center gap-2 rounded-xl px-2 text-sm ${
                  current
                    ? "bg-white/10 text-white"
                    : "text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
                }`}
              >
                <button
                  type="button"
                  title={item.title}
                  onClick={() => selectConversation(item.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 px-1"
                >
                  {pinned ? <IconPin className="size-4 text-sky-300" /> : null}
                  {editing ? (
                    <input
                      autoFocus
                      value={draftTitle}
                      onChange={(event) => setDraftTitle(event.target.value)}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          commitRename();
                        }
                        if (event.key === "Escape") setEditingId(null);
                      }}
                      onBlur={commitRename}
                      className="h-7 min-w-0 flex-1 rounded-md bg-black/30 px-1.5 text-sm text-zinc-100 outline-none"
                    />
                  ) : (
                    <span className="truncate whitespace-nowrap">{item.title}</span>
                  )}
                </button>
                {editing ? null : (
                  <div className="ml-auto hidden shrink-0 items-center gap-0.5 group-hover:flex">
                    <button
                      type="button"
                      title="重命名"
                      onClick={(event) => startRename(item, event)}
                      className="grid size-6 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                    >
                      <IconPencil />
                    </button>
                    <button
                      type="button"
                      title={pinned ? "取消置顶" : "置顶"}
                      onClick={(event) => {
                        event.stopPropagation();
                        togglePinConversation(item.id);
                      }}
                      className={`grid size-6 place-items-center rounded-md hover:bg-white/10 ${
                        pinned ? "text-sky-300" : "text-zinc-400 hover:text-zinc-100"
                      }`}
                    >
                      <IconPin />
                    </button>
                    <button
                      type="button"
                      title="归档"
                      onClick={(event) => {
                        event.stopPropagation();
                        archiveConversation(item.id);
                      }}
                      className="grid size-6 place-items-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                    >
                      <IconArchive />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className={`mt-auto pb-3 ${showLabel ? "px-3" : "px-2"}`}>
        <button
          type="button"
          title="设置"
          aria-current={view === "settings" ? "page" : undefined}
          onClick={() => {
            if (!collapsed && window.innerWidth < 768) onToggle();
            setView("settings");
          }}
          className={`flex h-9 w-full items-center justify-center gap-2 rounded-xl border text-sm transition-colors ${
            view === "settings"
              ? "border-white/12 text-zinc-100"
              : "border-white/6 text-zinc-400 hover:border-white/10 hover:text-zinc-200"
          }`}
        >
          <PreferencesIcon className="size-5" />
          {showLabel ? <span>设置</span> : null}
        </button>
      </div>
    </aside>
  );
}
