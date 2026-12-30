"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { useStore, type Node, type Viewport } from "@xyflow/react";
import {
  ArrowUp,
  Minimize2,
  PanelRight,
  PanelRightClose,
  PictureInPicture2,
  Square,
  SquarePen,
} from "lucide-react";
import { AgentApprovalLog, AgentApprovalPicker } from "@/components/agent-approval";
import { AgentInquiryLog, AgentInquiryPicker } from "@/components/agent-inquiry";
import { AgentEditor, iconForKind, type AgentEditorHandle, type CaretTrigger } from "@/components/agent-editor";
import { ChatModelGuide, ChatParamsBar } from "@/components/chat-params-bar";
import { CrescentSpinner } from "@/components/crescent-spinner";
import { MessageAttachments } from "@/components/attachment-strip";
import { MarkdownContent } from "@/components/markdown-content";
import { mentionLabelFor } from "@/lib/attachments";
import { loadComposerSkills, USER_SKILLS_CHANGED_EVENT, type ListedSkill } from "@/lib/listed-skills";
import type { MessageAttachment } from "@/lib/types";
import { AssetMentionItems, useAssetMentions } from "@canvas/components/assets/AssetMentionMenu";
import { AgentAttachmentMenu } from "./AgentAttachmentMenu";
import {
  assetToAttachment,
  isAssetAttachmentId,
} from "@canvas/lib/assets/assetAttachment";
import { isUploadableAsAsset, uploadFileAndLoadAsset } from "@canvas/lib/assets/assetUpload";
import type { Asset } from "@canvas/types/asset";
import { resolveCanvasNodeType } from "@canvas/lib/agent/canvas-node-type";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { useCanvasAgent } from "@canvas/hooks/agent/useCanvasAgent";
import type { CanvasAction } from "@canvas/lib/flow/flowCanvasCommands";
import {
  AGENT_PANEL_DEFAULT_WIDTH,
  AGENT_PANEL_EDGE_GAP,
  AGENT_PANEL_MAX_WIDTH,
  AGENT_PANEL_MIN_WIDTH,
  clampAgentPanelWidth,
  persistAgentPanelWidth,
  useAgentPanel,
} from "./AgentPanelContext";

type Props = {
  canvasId: string;
  getNodes: () => Node[];
  getViewport: () => Viewport;
  fitView: (options?: { padding?: number; duration?: number; maxZoom?: number }) => void;
  dispatchCommand: (action: CanvasAction) => void;
};

const POPUP_MAX_HEIGHT = 600;

/** `/`、`@` 浮窗跟着光标定位：优先放下方，下面挤不下就翻到上方。 */
function floatingMenuStyle(rect: { top: number; left: number; bottom: number } | null): CSSProperties {
  const width = 300;
  if (!rect || typeof window === "undefined") {
    return { position: "fixed", left: 16, bottom: 24, width, zIndex: 60 };
  }
  let left = rect.left;
  if (left + width > window.innerWidth - 12) left = Math.max(12, window.innerWidth - width - 12);
  const estimated = 260;
  const below = window.innerHeight - rect.bottom;
  const top =
    below < estimated && rect.top > estimated ? Math.max(8, rect.top - estimated - 8) : rect.bottom + 8;
  return { position: "fixed", left, top, width, zIndex: 60 };
}

/** 画布右侧的 TakeFlow 智能体：和首页同一套 Agent，选中的节点随消息发送，结果直接落到画布。 */
export function CanvasAgentPanel(props: Props) {
  const { open, setOpen, panelWidth } = useAgentPanel();
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <CanvasAgentPanelBody
      {...props}
      open={open}
      width={clampAgentPanelWidth(panelWidth)}
      onClose={() => setOpen(false)}
      onExited={() => setMounted(false)}
    />
  );
}

type BodyProps = Props & { open: boolean; width: number; onClose: () => void; onExited: () => void };

function CanvasAgentPanelBody({ open, width, onClose, onExited, ...host }: BodyProps) {
  const { panelMode, setPanelMode, setPanelWidth, resizing, setResizing } = useAgentPanel();
  const router = useRouter();
  const agent = useCanvasAgent(host);
  const nodes = useStore((state) => state.nodes);
  const selectedAttachments = useMemo(() => selectedNodeAttachments(nodes), [nodes]);
  const [draft, setDraft] = useState("");
  const [skills, setSkills] = useState<ListedSkill[]>([]);
  const [assetAttachments, setAssetAttachments] = useState<MessageAttachment[]>([]);
  const [skillMenu, setSkillMenu] = useState<"slash" | null>(null);
  const [caretTrigger, setCaretTrigger] = useState<CaretTrigger | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<AgentEditorHandle>(null);
  const syncedIdsRef = useRef<Set<string>>(new Set());
  const syncedAssetIdsRef = useRef<Set<string>>(new Set());
  // 选中节点和引用素材都作为标签进到输入框里。
  const mentionAttachments = useMemo(
    () => [...selectedAttachments, ...assetAttachments],
    [selectedAttachments, assetAttachments],
  );
  const mentionQuery = caretTrigger?.kind === "mention" ? caretTrigger.query : "";
  const skillQuery = caretTrigger?.kind === "skill" ? caretTrigger.query : "";
  const { items: mentionAssets } = useAssetMentions(mentionQuery, caretTrigger?.kind === "mention");
  const visibleSkills = skills.filter((item) => {
    if (!skillQuery) return true;
    const query = skillQuery.toLowerCase();
    return item.name.includes(query) || (item.title || "").toLowerCase().includes(query);
  });

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void loadComposerSkills()
        .then((items) => {
          if (!cancelled) setSkills(items);
        })
        .catch(() => {
          if (!cancelled) setSkills([]);
        });
    };
    refresh();
    window.addEventListener(USER_SKILLS_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(USER_SKILLS_CHANGED_EVENT, refresh);
    };
  }, []);
  const firstUserMessage = agent.messages.find((item) => item.role === "user")?.content.trim();
  const pendingInquiry = agent.messages.findLast((item) => item.inquiry?.status === "pending");
  const pendingApproval = agent.messages.findLast((item) => item.approval?.status === "pending");
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [agent.messages]);

  // 选中的节点以标签形式进到输入框里；取消选中时 AgentEditor 会自己把对应标签删掉。
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const synced = syncedIdsRef.current;
    const added = selectedAttachments.filter((item) => !synced.has(item.id));
    if (added.length) {
      editor.insertMentions(added.map((item) => ({ id: item.id, label: item.name, kind: item.kind })));
    }
    syncedIdsRef.current = new Set(selectedAttachments.map((item) => item.id));
  }, [selectedAttachments]);

  // 引用进来的素材同样以标签进到输入框，标签编号按整条附件列表算。
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const synced = syncedAssetIdsRef.current;
    const added = assetAttachments.filter((item) => !synced.has(item.id));
    if (added.length) {
      editor.insertMentions(
        added.map((item) => ({
          id: item.id,
          label: mentionLabelFor(mentionAttachments, item.id),
          kind: item.kind,
        })),
      );
    }
    syncedAssetIdsRef.current = new Set(assetAttachments.map((item) => item.id));
  }, [assetAttachments, mentionAttachments]);

  function addAssetAttachment(asset: Asset) {
    const item = assetToAttachment(asset);
    setAssetAttachments((list) =>
      list.some((entry) => entry.id === item.id) ? list : [...list, item],
    );
  }

  async function uploadFiles(files: File[]) {
    for (const file of files) {
      if (!isUploadableAsAsset(file)) continue;
      try {
        addAssetAttachment(await uploadFileAndLoadAsset(file, host.canvasId));
      } catch {
        // 单个文件失败不影响其余文件。
      }
    }
  }

  function submit() {
    if (agent.busy) {
      agent.stop();
      return;
    }
    if (!draft.trim() && !assetAttachments.length) return;
    void agent.send(draft, assetAttachments);
    editorRef.current?.clear();
    syncedIdsRef.current = new Set(selectedAttachments.map((item) => item.id));
    syncedAssetIdsRef.current = new Set();
    setAssetAttachments([]);
    setDraft("");
    setSkillMenu(null);
    setCaretTrigger(null);
  }

  function pickSkill(skill: ListedSkill) {
    editorRef.current?.insertSkill(skill.name, skill.title || skill.name);
    setSkillMenu(null);
    setCaretTrigger(null);
    setActiveIndex(0);
  }

  function insertAssetMention(asset: Asset) {
    addAssetAttachment(asset);
    setCaretTrigger(null);
    setActiveIndex(0);
  }

  function onEditorKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      setSkillMenu(null);
      setCaretTrigger(null);
      return;
    }
    const mentionOpen = caretTrigger?.kind === "mention";
    const skillOpen = skillMenu === "slash";
    if (!mentionOpen && !skillOpen) return;
    const count = mentionOpen ? mentionAssets.length : visibleSkills.length;
    if (event.key === "ArrowDown" && count > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % count);
      return;
    }
    if (event.key === "ArrowUp" && count > 0) {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + count) % count);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && count > 0) {
      event.preventDefault();
      const index = Math.min(activeIndex, count - 1);
      if (mentionOpen) {
        const asset = mentionAssets[index];
        if (asset) insertAssetMention(asset);
        return;
      }
      const skill = visibleSkills[index];
      if (skill) pickSkill(skill);
    }
  }

  /** 从输入框里删掉标签时，节点标签同步取消画布选中，素材标签直接移除。 */
  function removeMention(id: string) {
    if (isAssetAttachmentId(id)) {
      setAssetAttachments((list) => list.filter((item) => item.id !== id));
      return;
    }
    removeSelectedNode(id);
  }

  /** 从输入框里删掉标签时，同步取消画布上该节点的选中。 */
  function removeSelectedNode(id: string) {
    const nodeIds = nodes.filter((node) => node.selected && node.id !== id).map((node) => node.id);
    host.dispatchCommand({ type: "SELECT", nodeIds, edgeIds: [] });
  }

  function startResize(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    let latest = startWidth;
    setResizing(true);
    document.body.style.cursor = "ew-resize";

    const onMove = (move: globalThis.PointerEvent) => {
      latest = clampAgentPanelWidth(startWidth + startX - move.clientX);
      setPanelWidth(latest);
    };
    const onEnd = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      document.body.style.cursor = "";
      setResizing(false);
      persistAgentPanelWidth(latest);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  }

  function resetWidth() {
    setPanelWidth(AGENT_PANEL_DEFAULT_WIDTH);
    persistAgentPanelWidth(AGENT_PANEL_DEFAULT_WIDTH);
  }

  const popup = panelMode === "popup";
  const iconButton =
    "flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <div
      className={`fixed z-40 flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#161616] text-sm text-zinc-200 shadow-[0_16px_48px_rgba(0,0,0,0.55)] ${
        resizing ? "select-none" : "transition-[top] duration-300 ease-out"
      } ${open ? "animate-agent-panel-in" : "animate-agent-panel-out pointer-events-none"}`}
      style={{
        width,
        right: AGENT_PANEL_EDGE_GAP,
        bottom: AGENT_PANEL_EDGE_GAP,
        top: popup
          ? `max(${AGENT_PANEL_EDGE_GAP}px, calc(100vh - ${AGENT_PANEL_EDGE_GAP + POPUP_MAX_HEIGHT}px))`
          : AGENT_PANEL_EDGE_GAP,
      }}
      role="dialog"
      aria-label="与 AI 对话"
      onKeyDown={(event) => event.stopPropagation()}
      onAnimationEnd={(event) => {
        if (!open && event.target === event.currentTarget) onExited();
      }}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="拖动调整宽度，双击恢复默认"
        aria-valuenow={width}
        aria-valuemin={AGENT_PANEL_MIN_WIDTH}
        aria-valuemax={AGENT_PANEL_MAX_WIDTH}
        title="拖动调整宽度，双击恢复默认"
        onPointerDown={startResize}
        onDoubleClick={resetWidth}
        className="group absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize touch-none"
      >
        <div
          className={`absolute inset-y-4 left-0 w-0.5 rounded-full bg-linear-to-b from-transparent via-white/70 to-transparent transition-opacity ${
            resizing ? "opacity-100" : "opacity-0 group-hover:opacity-40"
          }`}
        />
      </div>

      <div className="flex h-12 shrink-0 items-center gap-1 pr-3 pl-4">
        <span className="mr-1 min-w-0 flex-1 truncate font-medium text-zinc-100">{firstUserMessage || "新会话"}</span>
        <button
          type="button"
          onClick={agent.clear}
          disabled={agent.busy || !agent.messages.length}
          className={iconButton}
          aria-label="新会话"
          title="新会话"
        >
          <SquarePen className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setPanelMode(popup ? "sidebar" : "popup")}
          className={iconButton}
          aria-label={popup ? "切换到侧栏模式" : "切换到弹窗模式"}
          title={popup ? "切换到侧栏模式" : "切换到弹窗模式"}
        >
          {popup ? <PanelRight className="h-4 w-4" /> : <PictureInPicture2 className="h-4 w-4" />}
        </button>
        <button type="button" onClick={onClose} className={iconButton} aria-label="收起" title="收起">
          {popup ? <Minimize2 className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
        </button>
      </div>

      <div ref={scrollRef} className="tf-scroll min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {agent.messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-5 px-2 text-center">
            <p className="text-lg font-medium text-zinc-100">探索更多专业创作模式</p>
            <div className="flex flex-wrap justify-center gap-2">
              {skills.map((skill) => (
                <button
                  key={skill.name}
                  type="button"
                  onClick={() => pickSkill(skill)}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-white/20 hover:bg-white/[0.08] hover:text-zinc-100"
                >
                  / {skill.title || skill.name}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex flex-col gap-5">
          {agent.messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="ml-auto max-w-[88%] rounded-2xl bg-white/10 px-3 py-2 leading-6">
                <MessageAttachments items={message.attachments} />
                <p className="whitespace-pre-wrap">{message.content}</p>
              </div>
            ) : (
              <div key={message.id} className="leading-6 text-zinc-300">
                {message.jobStatus === "processing" ? (
                  <div className="flex items-center gap-2 text-sm text-zinc-400">
                    <CrescentSpinner size={16} className="text-zinc-200" />
                    <span>{message.content || "正在思考…"}</span>
                  </div>
                ) : message.content && message.inquiry?.status !== "pending" ? (
                  message.jobStatus === "failed" ? (
                    <p className="whitespace-pre-wrap text-red-300">{message.content}</p>
                  ) : (
                    <MarkdownContent>{message.content}</MarkdownContent>
                  )
                ) : null}
                {message.inquiry && message.inquiry.status !== "pending" ? (
                  <AgentInquiryLog inquiry={message.inquiry} />
                ) : null}
                {message.approval && message.approval.status !== "pending" ? (
                  <AgentApprovalLog approval={message.approval} />
                ) : null}
                {message.images?.length || message.videos?.length ? (
                  <p className="mt-2 text-xs text-zinc-500">
                    已放到画布：{[
                      message.images?.length ? `${message.images.length} 张图片` : "",
                      message.videos?.length ? `${message.videos.length} 条视频` : "",
                    ]
                      .filter(Boolean)
                      .join("，")}
                  </p>
                ) : null}
              </div>
            ),
          )}
        </div>
      </div>

      <div className="shrink-0 px-3 pt-2 pb-2">
        {pendingInquiry?.inquiry ? (
          <div className="mb-3">
            <AgentInquiryPicker
              key={pendingInquiry.id}
              inquiry={pendingInquiry.inquiry}
              onSubmit={(answers) => agent.answerInquiry(pendingInquiry.id, answers)}
              onCancel={() => agent.cancelInquiry(pendingInquiry.id)}
            />
          </div>
        ) : null}
        {pendingApproval?.approval ? (
          <div className="mb-3">
            <AgentApprovalPicker
              approval={pendingApproval.approval}
              onConfirm={(input) => void agent.respondToApproval(pendingApproval.id, { approved: true, ...input })}
              onCancel={() => void agent.respondToApproval(pendingApproval.id, { approved: false })}
            />
          </div>
        ) : null}
        <ChatModelGuide className="mb-2" onAction={() => router.push("/?view=settings")} />
        <div className="rounded-2xl border border-white/10 bg-[#1f1f1f] px-3 pt-3 pb-2 transition-colors focus-within:border-white/20">
          <AgentEditor
            ref={editorRef}
            initialText={draft}
            placeholder={
              agent.ready ? "输入想法或脚本，选中画布节点会一起发送，和 Agent 一起创作" : "正在读取设置…"
            }
            skills={skills}
            attachments={mentionAttachments}
            onChange={setDraft}
            onTrigger={(trigger) => {
              setCaretTrigger(trigger);
              setActiveIndex(0);
              setSkillMenu(trigger?.kind === "skill" ? "slash" : null);
            }}
            onPasteFiles={(files) => void uploadFiles(files)}
            onSubmit={submit}
            onKeyDown={onEditorKeyDown}
            onRemoveMention={removeMention}
            resolveMentionLabel={(items, id) =>
              isAssetAttachmentId(id) ? mentionLabelFor(items, id) : items.find((item) => item.id === id)?.name || "节点"
            }
            renderMentionIcon={mentionIconHtml}
            renderMentionPreview={mentionPreviewHtml}
            mentionChipClass="tf-chip-static tf-chip-canvas"
          />
          <div className="flex items-center gap-2 pt-1">
            <AgentAttachmentMenu
              disabled={!agent.ready}
              onUploadFile={(file) => uploadFiles([file])}
              onSelectAsset={insertAssetMention}
            />
            <ChatParamsBar
              upward
              showEmptyHint={false}
              chatParams={agent.chatParams}
              setChatParams={(patch) => agent.setChatParams({ ...agent.chatParams, ...patch })}
            />
            <button
              type="button"
              onClick={submit}
              disabled={agent.busy ? false : (!draft.trim() && !assetAttachments.length) || !agent.ready}
              className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black transition-opacity disabled:opacity-30"
              aria-label={agent.busy ? "停止生成" : "发送"}
            >
              {agent.busy ? <Square className="h-3 w-3 fill-current" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <p className="pt-2 text-center text-[11px] text-zinc-600">内容由 AI 生成，仅供参考</p>
      </div>
      {skillMenu === "slash" && caretTrigger?.kind === "skill"
        ? createPortal(
            <div
              data-composer-menu
              style={floatingMenuStyle(caretTrigger.rect)}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
            >
              <p className="px-3 py-2 text-[11px] tracking-wide text-zinc-500">已有技能</p>
              <div className="tf-scroll-hide max-h-64 overflow-y-auto">
                {visibleSkills.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-zinc-500">没有匹配的技能</p>
                ) : (
                  visibleSkills.map((item, index) => (
                    <button
                      key={item.name}
                      type="button"
                      data-menu-active={index === activeIndex ? "true" : undefined}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => pickSkill(item)}
                      className={`flex w-full flex-col rounded-xl px-3 py-2.5 text-left hover:bg-white/8 ${
                        index === activeIndex ? "bg-white/10" : ""
                      }`}
                    >
                      <span className="text-sm text-zinc-100">{item.title || item.name}</span>
                      <span className="mt-0.5 font-mono text-[11px] text-zinc-500">{item.name}</span>
                      <span className="mt-1 text-xs leading-5 text-zinc-500">{item.description}</span>
                    </button>
                  ))
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
      {caretTrigger?.kind === "mention"
        ? createPortal(
            <div
              data-composer-menu
              style={floatingMenuStyle(caretTrigger.rect)}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
            >
              <p className="px-3 py-2 text-[11px] tracking-wide text-zinc-500">引用素材</p>
              <div className="tf-scroll-hide max-h-64 overflow-y-auto">
                {mentionAssets.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-zinc-500">资产库还没匹配的素材</p>
                ) : (
                  <AssetMentionItems
                    items={mentionAssets}
                    activeIndex={activeIndex}
                    onPick={insertAssetMention}
                    onHoverIndex={setActiveIndex}
                  />
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

/**
 * 选中节点在输入框里的标签数据，和 useCanvasAgent.readSelection 对齐：
 * 只有会随消息一起发出去的节点才生成标签。
 */
function selectedNodeAttachments(nodes: Node[]): MessageAttachment[] {
  const items: MessageAttachment[] = [];
  for (const node of nodes) {
    if (!node.selected) continue;
    const data = (node.data ?? {}) as Record<string, unknown>;
    const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : "节点";
    const result = typeof data.result === "string" ? data.result : "";
    const kind = resolveCanvasNodeType(node.type, data);
    if (kind === "image" || kind === "video") {
      const url = parseMediaObjects(result)[0]?.url || "";
      items.push({ id: node.id, kind, name, mime: kind === "video" ? "video/mp4" : "image/png", dataUrl: url });
      continue;
    }
    if (kind === "text") {
      items.push({ id: node.id, kind: "document", name, mime: "text/plain", dataUrl: "" });
    }
  }
  return items;
}

function escapeHtmlAttribute(value: string) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 标签左侧图形：图片、视频直接显示缩略图，其余沿用类型图标。 */
function mentionIconHtml(item: MessageAttachment) {
  const url = item.dataUrl || item.remoteUrl || "";
  if (!url || (item.kind !== "image" && item.kind !== "video")) return iconForKind(item.kind);
  const style = "display:block;width:100%;height:100%;object-fit:cover;border-radius:4px";
  if (item.kind === "video") {
    return `<video src="${escapeHtmlAttribute(url)}" muted playsinline preload="metadata" style="${style}"></video>`;
  }
  return `<img src="${escapeHtmlAttribute(url)}" alt="" style="${style}" />`;
}

/** 悬浮标签时的大图预览，只有图片、视频有。 */
function mentionPreviewHtml(item: MessageAttachment): string | null {
  const url = item.dataUrl || item.remoteUrl || "";
  if (!url || (item.kind !== "image" && item.kind !== "video")) return null;
  const style = "display:block;width:auto;height:auto;max-width:280px;max-height:280px;border-radius:6px";
  if (item.kind === "video") {
    return `<video src="${escapeHtmlAttribute(url)}" muted playsinline preload="metadata" style="${style}"></video>`;
  }
  return `<img src="${escapeHtmlAttribute(url)}" alt="" style="${style}" />`;
}
