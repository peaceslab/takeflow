"use client";

import { developerCenterUrl } from "@/lib/developer-center";
import { CodeXml } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import {
  IconArchive,
  IconChat,
  IconPanel,
  IconPencil,
  IconPin,
  IconStar,
} from "./icons";
import { BoardsIcon, ComposeIcon, LibraryIcon, PreferencesIcon, SkillsIcon } from "./workspace-icons";
import { useWorkspace } from "@/lib/workspace-context";
import type { AppView, Conversation } from "@/lib/types";

type SidebarProps = {
  collapsed: boolean;
  onToggle: () => void;
};

const GITHUB_REPO = "peaceslab/takeflow";
const GITHUB_URL = `https://github.com/${GITHUB_REPO}`;
const STAR_FORMAT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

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
        <a href={developerCenterUrl} target="_blank" rel="noopener noreferrer" title="开发者接入" aria-label="开发者接入" className="mb-2 flex h-9 items-center justify-center gap-2 rounded-xl text-sm text-zinc-400 hover:bg-white/8 hover:text-white">
          <CodeXml className="size-5" />
          {showLabel && <span>开发者接入</span>}
        </a>
        <div className="mb-2">
          <GitHubCard collapsed={collapsed} />
        </div>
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

function GitHubCard({ collapsed }: { collapsed: boolean }) {
  const [info, setInfo] = useState<{ url: string; fullName: string; stars: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/github")
      .then((response) => response.json())
      .then((data: { ok?: boolean; url?: string; fullName?: string; stars?: number }) => {
        if (cancelled || !data?.ok) return;
        setInfo({
          url: data.url || GITHUB_URL,
          fullName: data.fullName || GITHUB_REPO,
          stars: typeof data.stars === "number" ? data.stars : 0,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (collapsed) {
    return (
      <a
        href={info?.url || GITHUB_URL}
        target="_blank"
        rel="noreferrer"
        title="在 GitHub 上打开 TakeFlow"
        className="mx-auto grid size-9 place-items-center rounded-xl border border-white/6 text-zinc-400 transition-colors hover:border-white/10 hover:text-zinc-200"
      >
        <GithubMark className="size-5" />
      </a>
    );
  }

  return (
    <a
      href={info?.url || GITHUB_URL}
      target="_blank"
      rel="noreferrer"
      title="在 GitHub 上打开 TakeFlow"
      className="flex items-center gap-2.5 rounded-xl border border-white/6 px-3 py-2 transition-colors hover:border-white/10 hover:bg-white/6"
    >
      <GithubMark className="size-5 shrink-0 text-zinc-300" />
      <div className="min-w-0 flex-1">
        <div className="text-[13px] leading-5 text-zinc-200">GitHub</div>
        <div className="truncate text-[11px] leading-4 text-zinc-500">{info?.fullName || GITHUB_REPO}</div>
      </div>
      {info ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/6 px-2 py-0.5 text-[11px] text-amber-200">
          <IconStar className="size-3" />
          {STAR_FORMAT.format(info.stars)}
        </span>
      ) : null}
    </a>
  );
}

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}
