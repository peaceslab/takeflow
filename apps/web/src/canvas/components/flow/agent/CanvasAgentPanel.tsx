"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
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
import { ChatParamsBar } from "@/components/chat-params-bar";
import { CrescentSpinner } from "@/components/crescent-spinner";
import { MessageAttachments } from "@/components/attachment-strip";
import { MarkdownContent } from "@/components/markdown-content";
import { loadComposerSkills, USER_SKILLS_CHANGED_EVENT, type ListedSkill } from "@/lib/listed-skills";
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
  const agent = useCanvasAgent(host);
  const selectedCount = useStore((state) => state.nodes.reduce((count, node) => count + (node.selected ? 1 : 0), 0));
  const [draft, setDraft] = useState("");
  const [skills, setSkills] = useState<ListedSkill[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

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

  function submit() {
    if (agent.busy) {
      agent.stop();
      return;
    }
    if (!draft.trim()) return;
    void agent.send(draft);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  function pickSkill(name: string) {
    setDraft(`/${name} `);
    inputRef.current?.focus();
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
                  onClick={() => pickSkill(skill.name)}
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
        <div className="rounded-2xl border border-white/10 bg-[#1f1f1f] px-3 pt-3 pb-2 transition-colors focus-within:border-white/20">
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            rows={3}
            placeholder={
              agent.ready ? "输入想法或脚本，选中画布节点会一起发送，和 Agent 一起创作" : "正在读取设置…"
            }
            className="w-full resize-none bg-transparent text-[13px] leading-6 text-zinc-100 outline-none placeholder:text-zinc-500"
          />
          <div className="flex items-center gap-2 pt-1">
            <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">
              {selectedCount ? `已选 ${selectedCount} 个节点` : ""}
            </span>
            <ChatParamsBar
              upward
              chatParams={agent.chatParams}
              setChatParams={(patch) => agent.setChatParams({ ...agent.chatParams, ...patch })}
            />
            <button
              type="button"
              onClick={submit}
              disabled={agent.busy ? false : !draft.trim() || !agent.ready}
              className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-black transition-opacity disabled:opacity-30"
              aria-label={agent.busy ? "停止生成" : "发送"}
            >
              {agent.busy ? <Square className="h-3 w-3 fill-current" /> : <ArrowUp className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <p className="pt-2 text-center text-[11px] text-zinc-600">内容由 AI 生成，仅供参考</p>
      </div>
    </div>
  );
}
