"use client";

import { AssistantIcon, SkillsIcon } from "./workspace-icons";
import { QuickStart } from "./quick-start";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import {
  IconCheck,
  IconChevron,
  IconImage,
  IconSend,
  IconStop,
  IconVideo,
} from "./icons";
import { AgentApprovalLog, AgentApprovalPicker } from "./agent-approval";
import { AgentInquiryLog, AgentInquiryPicker } from "./agent-inquiry";
import { AgentEditor, type AgentEditorHandle, type CaretTrigger } from "./agent-editor";
import { AttachmentStrip, MessageAttachments } from "./attachment-strip";
import { ComposerTokenText } from "./composer-token-text";
import { ChatModelGuide, ChatParamsBar } from "./chat-params-bar";
import { CrescentSpinner } from "./crescent-spinner";
import { GeneratedImage } from "./generated-image";
import { ImageDetail } from "./image-detail";
import { ImageCountPicker, ImageModelGuide, ImageParamsBar } from "./image-params-bar";
import { videoConstraintError,specForVideoModel,allowedResolutions } from "@/lib/video-models";
import { VideoModelGuide, VideoParamsBar } from "./video-params-bar";
import { MarkdownContent } from "./markdown-content";
import { MessageMeta } from "./message-meta";
import {
  allowedAttachmentKinds,
  attachmentAccept,
  filesToAttachments,
  mentionLabelFor,
  mentionPreviewHtml,
} from "@/lib/attachments";
import { AssetMentionItems, useAssetMentions } from "@canvas/components/assets/AssetMentionMenu";
import { AgentAttachmentMenu } from "@canvas/components/flow/agent/AgentAttachmentMenu";
import { assetToAttachment } from "@canvas/lib/assets/assetAttachment";
import { uploadFileAndLoadAsset } from "@canvas/lib/assets/assetUpload";
import type { Asset } from "@canvas/types/asset";
import { previewMaxHeight } from "@/lib/image-models";
import { skillNamesInText } from "@/lib/agent-skill-text";
import { loadComposerSkills, USER_SKILLS_CHANGED_EVENT, type ListedSkill } from "@/lib/listed-skills";
import { STUDIO_MODE, type StudioKind } from "@/lib/studio";
import { useWorkspace } from "@/lib/workspace-context";
import type { CreateMode, MessageAttachment } from "@/lib/types";

const MODES: {
  id: CreateMode;
  label: string;
  hint: string;
  extra: string;
  Icon: ComponentType<{ className?: string }>;
}[] = [
  {
    id: "agent",
    label: "Agent 模式",
    hint: "输入想法、脚本或上传参考，支持 / 使用技能，@ 引用附件",
    extra: "自动",
    Icon: AssistantIcon,
  },
  {
    id: "image",
    label: "图片生成",
    hint: "描述你想生成的画面，可附参考图",
    extra: "1:1 · 1K",
    Icon: IconImage,
  },
  {
    id: "video",
    label: "视频生成",
    hint: "描述镜头、运动和时长，可上传参考图",
    extra: "文生 / 参考图",
    Icon: IconVideo,
  },
];

const HomeCanvasView = dynamic(
  () => import("@canvas/home-canvas-entry").then((mod) => mod.HomeCanvasView),
  { ssr: false, loading: () => <div className="mt-10 h-[168px] w-full" /> },
);

const STUDIO_OPTIONS: { id: StudioKind; description: string; soon?: boolean }[] = [
  { id: "agent", description: "对话、技能，按需调用生图和生视频" },
  { id: "image", description: "文生图，或上传参考图生图" },
  { id: "video", description: "根据模型能力使用文字、图片、视频和音频" },
];

function modeInfo(id: CreateMode) {
  return MODES.find((item) => item.id === id) ?? MODES[0];
}

function StudioPicker({
  studio,
  onSelect,
}: {
  studio: StudioKind;
  onSelect: (kind: StudioKind) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = modeInfo(STUDIO_MODE[studio]);
  const CurrentIcon = current.Icon;

  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-200 hover:bg-white/8"
      >
        <CurrentIcon className="size-4 text-blue-200" />
        <span>{current.label}</span>
        <IconChevron className="text-zinc-500" />
      </button>
      {open ? (
        <div className="absolute left-0 top-10 z-30 w-72 overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]">
          {STUDIO_OPTIONS.map((option) => {
            const item = modeInfo(STUDIO_MODE[option.id]);
            const Icon = item.Icon;
            const active = option.id === studio;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setOpen(false);
                  if (!active) onSelect(option.id);
                }}
                className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/8 ${
                  active ? "bg-white/10" : ""
                }`}
              >
                <Icon className="mt-0.5 size-4 shrink-0 text-zinc-300" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm text-zinc-100">
                    {item.label}
                    {option.soon ? (
                      <span className="rounded-full bg-white/8 px-1.5 text-[10px] leading-4 text-zinc-400">
                        即将接入
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-zinc-500">{option.description}</span>
                </span>
                {active ? <IconCheck className="mt-0.5 size-4 shrink-0 text-sky-300" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function floatingMenuStyle(rect: { top: number; left: number; bottom: number } | null): CSSProperties {
  const width = 320;
  if (!rect || typeof window === "undefined") return { position: "fixed", left: 16, bottom: 24, width };
  let left = rect.left;
  if (left + width > window.innerWidth - 12) left = Math.max(12, window.innerWidth - width - 12);
  const estimated = 280;
  const below = window.innerHeight - rect.bottom;
  const top = below < estimated && rect.top > estimated ? Math.max(8, rect.top - estimated - 8) : rect.bottom + 8;
  return { position: "fixed", left, top, width, zIndex: 80 };
}

function SendButton({
  disabled,
  stopping,
  onClick,
}: {
  disabled: boolean;
  stopping?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={stopping ? "停止生成" : "发送"}
      className="grid h-10 w-10 place-items-center rounded-full bg-white text-zinc-950 disabled:bg-white/12 disabled:text-zinc-500"
    >
      {stopping ? <IconStop className="size-5" /> : <IconSend className="size-5" />}
    </button>
  );
}

const subscribeNothing = () => () => {};

export function Composer() {
  const {
    view,
    studio,
    mode,
    videoParams,
    sendMessage,
    answerInquiry,
    cancelInquiry,
    respondToApproval,
    agentBusy,
    stopAgent,
    activeConversation,
    reportImagePixels,
    regenerateImage,
    regenerateVideo,
    openStudio,
  } = useWorkspace();
  const [draft, setDraft] = useState("");
  const [skills, setSkills] = useState<ListedSkill[]>([]);
  const [skillsStatus, setSkillsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [skillMenu, setSkillMenu] = useState<"slash" | "button" | null>(null);
  const [caretTrigger, setCaretTrigger] = useState<CaretTrigger | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [attachments, setAttachments] = useState<MessageAttachment[]>([]);
  const [attachError, setAttachError] = useState("");
  const [detail, setDetail] = useState<{ messageId: string; index: number } | null>(null);
  const [homeTab, setHomeTab] = useState<"generate" | "canvas">("generate");
  const menuReady = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const [attachmentMode, setAttachmentMode] = useState(mode);
  if (attachmentMode !== mode) {
    setAttachmentMode(mode);
    const allowed = allowedAttachmentKinds(mode);
    setAttachments((list) => list.filter((item) => allowed.includes(item.kind)));
  }
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<AgentEditorHandle>(null);
  const isHome = view === "home";
  const current = modeInfo(mode);
  const CurrentIcon = current.Icon;
  const conversationId = activeConversation?.id;

  useLayoutEffect(() => {
    if (isHome || !conversationId) return;
    const node = scrollRef.current;
    if (!node) return;

    const jump = () => {
      node.scrollTop = node.scrollHeight;
    };
    jump();
    const frames = [requestAnimationFrame(() => requestAnimationFrame(jump))];
    const timers = [50, 300, 800].map((ms) => window.setTimeout(jump, ms));
    return () => {
      frames.forEach((id) => cancelAnimationFrame(id));
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [conversationId, isHome]);

  useEffect(() => {
    if (studio !== "agent") return;
    let cancelled = false;
    const refresh = () => {
      void loadComposerSkills()
        .then((items) => {
          if (cancelled) return;
          setSkills(items);
          setSkillsStatus("ready");
        })
        .catch(() => {
          if (cancelled) return;
          setSkills([]);
          setSkillsStatus("error");
        });
    };
    refresh();
    window.addEventListener(USER_SKILLS_CHANGED_EVENT, refresh);
    return () => {
      cancelled = true;
      window.removeEventListener(USER_SKILLS_CHANGED_EVENT, refresh);
    };
  }, [studio]);

  function videoError(items:MessageAttachment[], submitting=false){
    if(mode!=="video")return;
    const spec=specForVideoModel(videoParams.model,videoParams.channel);
    const counts={
      imageCount:items.filter(item=>item.kind==="image").length,
      videoCount:items.filter(item=>item.kind==="video").length,
      audioCount:items.filter(item=>item.kind==="audio").length,
    };
    if(!submitting && allowedResolutions(spec,counts).length)return;
    return videoConstraintError(spec,{...counts,resolution:videoParams.resolution,duration:videoParams.duration});
  }

  async function addFiles(fileList: FileList | File[]) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    const existingIds = new Set(attachments.map((item) => item.id));
    const result = await filesToAttachments(files, mode, attachments);
    const error=videoError(result.items);
    if(error){setAttachError(error);return}
    setAttachments(result.items);
    setAttachError(result.error || "");
    if (studio === "agent") {
      const added = result.items
        .filter((item) => !existingIds.has(item.id))
        .map((item) => ({
          id: item.id,
          label: mentionLabelFor(result.items, item.id),
          kind: item.kind,
        }))
        .filter((item) => item.label);
      if (added.length) editorRef.current?.insertMentions(added);
    }
  }

  function submit() {
    if (studio === "agent" && agentBusy) {
      stopAgent();
      return;
    }
    const text = studio === "agent" ? editorRef.current?.serialize() ?? draft : draft;
    if (!text.trim() && attachments.length === 0) return;
    const error=videoError(attachments,true);
    if(error){setAttachError(error);return}
    sendMessage(text, { attachments });
    setDraft("");
    editorRef.current?.clear();
    setAttachments([]);
    setAttachError("");
    setSkillMenu(null);
    setCaretTrigger(null);
  }

  const skillQuery = skillMenu === "button" ? "" : caretTrigger?.kind === "skill" ? caretTrigger.query : "";
  const mentionQuery = caretTrigger?.kind === "mention" ? caretTrigger.query : "";
  const skillEmptyLabel =
    skillsStatus === "loading"
      ? "正在读取技能…"
      : skillsStatus === "error"
        ? "技能列表加载失败"
        : "没有匹配的技能";
  const visibleSkills = skills.filter((item) => {
    if (!skillQuery) return true;
    const query = skillQuery.toLowerCase();
    return item.name.includes(query) || (item.title || "").toLowerCase().includes(query);
  });
  const { items: visibleMentions } = useAssetMentions(
    mentionQuery,
    studio === "agent" && caretTrigger?.kind === "mention",
  );

  function insertSkill(name: string) {
    const title = skills.find((item) => item.name === name)?.title || name;
    editorRef.current?.insertSkill(name, title);
    setSkillMenu(null);
    setCaretTrigger(null);
    setActiveIndex(0);
  }

  function insertAssetMention(asset: Asset) {
    const item = assetToAttachment(asset);
    const next = attachments.some((entry) => entry.id === item.id)
      ? attachments
      : [...attachments, item];
    if (next !== attachments) setAttachments(next);
    const label = mentionLabelFor(next, item.id);
    if (!label) return;
    editorRef.current?.insertMention({ id: item.id, label, kind: item.kind });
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
    const count = mentionOpen ? visibleMentions.length : visibleSkills.length;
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
        const asset = visibleMentions[index];
        if (asset) insertAssetMention(asset);
        return;
      }
      const skill = visibleSkills[index];
      if (skill) insertSkill(skill.name);
    }
  }

  useEffect(() => {
    if (!skillMenu && caretTrigger?.kind !== "mention" && caretTrigger?.kind !== "skill") return;
    function onDown(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-composer-menu]") || target.closest("[data-skill-button]")) return;
      setSkillMenu(null);
      setCaretTrigger(null);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [skillMenu, caretTrigger]);

  const canSend = studio !== "voice" && Boolean(draft.trim() || attachments.length);
  const videoImageCount = attachments.filter((item) => item.kind === "image").length;
  const pendingInquiry = [...(activeConversation?.messages || [])]
    .reverse()
    .find(
      (item) =>
        item.role === "assistant" &&
        item.inquiry?.status === "pending" &&
        activeConversation?.messages.at(-1)?.id === item.id,
    );
  const pendingApproval = pendingInquiry
    ? undefined
    : [...(activeConversation?.messages || [])]
        .reverse()
        .find(
          (item) =>
            item.role === "assistant" &&
            item.approval?.status === "pending" &&
            activeConversation?.messages.at(-1)?.id === item.id,
        );

  const bar = (
    <div className="relative mx-auto w-full max-w-[1200px]">
      <div
        className="flex min-h-[160px] flex-col overflow-visible rounded-[28px] bg-[#2a2a2e] px-3.5 pb-2.5 pt-3"
        onDragOver={(event) => {
          event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          void addFiles(event.dataTransfer.files);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept={attachmentAccept(mode)}
          multiple
          hidden
          onChange={(event) => {
            void addFiles(event.target.files || []);
            event.target.value = "";
          }}
        />
        <div className="mb-2 px-1">
          <AttachmentStrip
            items={attachments}
            onAdd={() => fileRef.current?.click()}
            onRemove={(id) => {
              setAttachments((list) => list.filter((item) => item.id !== id));
              setAttachError("");
            }}
          />
        </div>
        <div className="flex min-h-[56px] flex-1 items-start gap-3">
          {studio === "agent" ? (
            <AgentEditor
              ref={editorRef}
              initialText={draft}
              placeholder={current.hint}
              skills={skills}
              attachments={attachments}
              onChange={setDraft}
              onTrigger={(trigger) => {
                setCaretTrigger(trigger);
                setActiveIndex(0);
                if (trigger?.kind === "skill") setSkillMenu("slash");
                else setSkillMenu((value) => (value === "slash" ? null : value));
              }}
              onPasteFiles={(files) => void addFiles(files)}
              onSubmit={submit}
              onKeyDown={onEditorKeyDown}
              onRemoveMention={(id) => {
                setAttachments((list) => list.filter((item) => item.id !== id));
                setAttachError("");
              }}
              renderMentionPreview={mentionPreviewHtml}
              mentionChipClass="tf-chip-static"
            />
          ) : (
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onPaste={(event) => {
                const files = Array.from(event.clipboardData.files);
                if (files.length === 0) return;
                event.preventDefault();
                void addFiles(files);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              rows={3}
              placeholder={current.hint}
              className="h-full min-h-0 flex-1 resize-none overflow-y-auto bg-transparent pt-1.5 text-[15px] leading-6 text-zinc-100 outline-none placeholder:text-zinc-500"
            />
          )}
        </div>
        {attachError ? <p className="mt-1 px-1 text-[11px] text-amber-300">{attachError}</p> : null}

        <div className="mt-2 flex flex-wrap items-center gap-1">
          {isHome ? (
            <StudioPicker studio={studio} onSelect={openStudio} />
          ) : (
            <div className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-200">
              <CurrentIcon className="text-sky-300" />
              <span>{current.label}</span>
            </div>
          )}
          {studio === "voice" ? (
            <span className="px-1 text-[12px] text-amber-300">音频克隆还没接入，暂时不能生成</span>
          ) : null}
          {studio === "agent" ? <ChatParamsBar upward={!isHome} showEmptyHint={!isHome} /> : null}
          {studio === "agent" ? (
            <AgentAttachmentMenu
              disabled={agentBusy}
              onUploadFile={async (file) => {
                try {
                  const asset = await uploadFileAndLoadAsset(file, undefined);
                  insertAssetMention(asset);
                } catch {
                  setAttachError("上传到资产库失败，请重试");
                }
              }}
              onSelectAsset={insertAssetMention}
            />
          ) : null}
          {studio === "image" ? <ImageParamsBar upward={!isHome} showEmptyHint={!isHome} /> : null}
          {studio === "video" ? (
            <VideoParamsBar upward={!isHome} imageCount={videoImageCount} videoCount={attachments.filter(item=>item.kind==="video").length} audioCount={attachments.filter(item=>item.kind==="audio").length} showEmptyHint={!isHome} />
          ) : null}
          {studio === "agent" ? (
            <div className="relative">
              {skillMenu === "button" ? (
                <div
                  data-composer-menu
                  className="absolute bottom-10 left-0 z-30 w-[320px] overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
                >
                  <p className="px-3 py-2 text-[11px] tracking-wide text-zinc-500">已有技能</p>
                  <div className="tf-scroll-hide max-h-64 overflow-y-auto">
                    {visibleSkills.length === 0 ? (
                      <p className="px-3 py-2 text-sm text-zinc-500">{skillEmptyLabel}</p>
                    ) : (
                      visibleSkills.map((item, index) => (
                        <button
                          key={item.name}
                          type="button"
                          data-menu-active={index === activeIndex ? "true" : undefined}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => insertSkill(item.name)}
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
                </div>
              ) : null}
              <button
                type="button"
                data-skill-button
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setCaretTrigger(null);
                  setActiveIndex(0);
                  setSkillMenu((value) => (value === "button" ? null : "button"));
                }}
                className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[13px] text-zinc-400 hover:bg-white/8 hover:text-zinc-200"
              >
                <SkillsIcon />
                <span>技能</span>
                {skillNamesInText(draft).length > 0 ? (
                  <span className="rounded-full bg-white/8 px-1.5 text-[10px] leading-4 text-zinc-400">
                    {skillNamesInText(draft).length}
                  </span>
                ) : null}
              </button>
            </div>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {studio === "image" ? <ImageCountPicker upward={!isHome} /> : null}
            <SendButton
              disabled={studio === "agent" && agentBusy ? false : !canSend}
              stopping={studio === "agent" && agentBusy}
              onClick={submit}
            />
          </div>
        </div>
      </div>
      {menuReady && skillMenu === "slash" && caretTrigger?.kind === "skill"
        ? createPortal(
            <div
              data-composer-menu
              style={floatingMenuStyle(caretTrigger.rect)}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
            >
              <p className="px-3 py-2 text-[11px] tracking-wide text-zinc-500">已有技能</p>
              <div className="tf-scroll-hide max-h-64 overflow-y-auto">
                {visibleSkills.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-zinc-500">{skillEmptyLabel}</p>
                ) : (
                  visibleSkills.map((item, index) => (
                    <button
                      key={item.name}
                      type="button"
                      data-menu-active={index === activeIndex ? "true" : undefined}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => insertSkill(item.name)}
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
      {menuReady && caretTrigger?.kind === "mention"
        ? createPortal(
            <div
              data-composer-menu
              style={floatingMenuStyle(caretTrigger.rect)}
              className="overflow-hidden rounded-2xl border border-white/10 bg-[#222226] p-1.5 shadow-[0_20px_60px_rgba(0,0,0,0.55)]"
            >
              <p className="px-3 py-2 text-[11px] tracking-wide text-zinc-500">引用素材</p>
              <div className="tf-scroll-hide max-h-64 overflow-y-auto">
                {visibleMentions.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-zinc-500">资产库还没匹配的素材</p>
                ) : (
                  <AssetMentionItems
                    items={visibleMentions}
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

  if (isHome) {
    const canvasTab = homeTab === "canvas";
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 md:px-6">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center pt-[7vh] md:pt-[11vh]">
          <h1 className="text-center text-xl md:text-[28px] font-medium tracking-tight text-zinc-100">
            {canvasTab
              ? "打开画布，开始创作"
              : studio === "image"
                ? "描述你想生成的画面"
                : studio === "video"
                  ? "描述镜头、运动和时长"
                  : studio === "voice"
                    ? "用一段声音样本克隆音色"
                    : "今天想创作什么？"}
          </h1>
          <div className="mt-6 inline-flex rounded-full bg-white/10 p-1" role="tablist" aria-label="创作方式">
            <button
              type="button"
              role="tab"
              aria-selected={!canvasTab}
              onClick={() => setHomeTab("generate")}
              className={`h-8 min-w-[72px] rounded-full px-4 text-[13px] ${
                canvasTab ? "text-zinc-300 hover:text-zinc-100" : "tf-tab-spectrum"
              }`}
            >
              生成
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={canvasTab}
              onClick={() => setHomeTab("canvas")}
              className={`h-8 min-w-[72px] rounded-full px-4 text-[13px] ${
                canvasTab ? "tf-tab-spectrum" : "text-zinc-300 hover:text-zinc-100"
              }`}
            >
              画布
            </button>
          </div>
          {canvasTab ? (
            <HomeCanvasView />
          ) : (
            <div className="mt-7 w-full">
              {bar}
              {studio === "agent" ? (
                <ChatModelGuide />
              ) : studio === "image" ? (
                <ImageModelGuide />
              ) : studio === "video" ? (
                <VideoModelGuide />
              ) : null}
            </div>
          )}
          <QuickStart />
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scrollRef} className="tf-scroll absolute inset-0 overflow-y-auto">
        <div
          className={`mx-auto flex w-full max-w-[1200px] flex-col gap-8 px-6 pt-10 ${
            pendingInquiry || pendingApproval ? "pb-[520px]" : "pb-[280px]"
          }`}
        >
          {activeConversation?.messages.map((message) =>
            message.hidden ? null : (
            <div
              key={message.id}
              className={
                message.role === "user"
                  ? "ml-auto max-w-[80%] rounded-2xl bg-white/10 px-4 py-3 text-sm leading-7 text-zinc-100"
                  : "w-full text-sm leading-7 text-zinc-300"
              }
            >
              {message.role === "user" ? <MessageAttachments items={message.attachments} /> : null}
              {message.role === "assistant" &&
              message.jobStatus === "processing" &&
              !message.images?.length &&
              !message.videos?.length ? (
                <div className="flex items-center gap-2 text-sm text-zinc-400">
                  <CrescentSpinner size={18} className="text-zinc-200" />
                  <span>{message.content || "正在生成…"}</span>
                </div>
              ) : message.content &&
              (message.role === "assistant" || !message.images?.length) &&
              !(
                message.inquiry &&
                (message.inquiry.status === "pending" || /正在发起询问/.test(message.content))
              ) &&
              !(
                message.approval?.status === "pending" &&
                /准备生成图片|正在生成图片/.test(message.content)
              ) ? (
                message.role === "assistant" &&
                message.jobStatus !== "failed" &&
                (message.mode === "agent" || studio === "agent") ? (
                  <MarkdownContent>{message.content}</MarkdownContent>
                ) : message.role === "user" ? (
                  <ComposerTokenText text={message.content} skills={skills} />
                ) : (
                  <p className="whitespace-pre-wrap">{message.content}</p>
                )
              ) : null}
              {message.inquiry && message.inquiry.status !== "pending" ? (
                <AgentInquiryLog inquiry={message.inquiry} />
              ) : null}
              {message.approval && message.approval.status !== "pending" ? (
                <AgentApprovalLog approval={message.approval} />
              ) : null}
              {message.videos?.length ? (
                <div className="mt-3 flex flex-col gap-3">
                  {message.videos.map((src) => (
                    <div key={src} className="max-w-full">
                      <video
                        src={src}
                        controls
                        className="max-h-[420px] max-w-full rounded-2xl bg-black"
                      />
                      <button
                        type="button"
                        onClick={() => regenerateVideo(message.id)}
                        className="mt-2 text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        重新生成
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
              {message.images?.length ? (
                <div className="mt-3 flex gap-3">
                  {message.images.map((src) => (
                    <GeneratedImage
                      key={src}
                      src={src}
                      fill={(message.images?.length || 0) > 1}
                      maxHeight={previewMaxHeight(message.imageRatio, message.imageActualSize)}
                      onPixels={(size) => reportImagePixels(message.id, size)}
                      onRegenerate={() => regenerateImage(message.id)}
                      onOpen={() =>
                        setDetail({
                          messageId: message.id,
                          index: message.images?.indexOf(src) || 0,
                        })
                      }
                    />
                  ))}
                </div>
              ) : null}
              {message.role === "assistant" ? <MessageMeta message={message} /> : null}
            </div>
          ))}
        </div>
      </div>
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-7 ${
          attachments.length || pendingInquiry || pendingApproval ? "pt-4" : ""
        }`}
      >
        <div className="pointer-events-auto mx-auto w-full max-w-[1200px]">
          {pendingInquiry?.inquiry ? (
            <div className="mb-3">
              <AgentInquiryPicker
                key={pendingInquiry.id}
                inquiry={pendingInquiry.inquiry}
                onSubmit={(answers) => answerInquiry(pendingInquiry.id, answers)}
                onCancel={() => cancelInquiry(pendingInquiry.id)}
              />
            </div>
          ) : null}
          {pendingApproval?.approval ? (
            <div className="mb-3">
              <AgentApprovalPicker
                approval={pendingApproval.approval}
                onConfirm={(input) =>
                  respondToApproval(pendingApproval.id, {
                    approved: true,
                    jobs: input.jobs,
                    ratio: input.ratio,
                    resolution: input.resolution,
                    quality: input.quality,
                    duration: input.duration,
                  })
                }
                onCancel={() => respondToApproval(pendingApproval.id, { approved: false })}
              />
            </div>
          ) : null}
          {bar}
        </div>
      </div>
      {detail && activeConversation ? (
        <ImageDetail
          images={
            activeConversation.messages.find((item) => item.id === detail.messageId)?.images || []
          }
          index={detail.index}
          message={
            activeConversation.messages.find((item) => item.id === detail.messageId) ||
            activeConversation.messages[0]
          }
          prompt={
            [...activeConversation.messages]
              .slice(
                0,
                activeConversation.messages.findIndex((item) => item.id === detail.messageId),
              )
              .reverse()
              .find((item) => item.role === "user")?.content
          }
          onClose={() => setDetail(null)}
          onIndex={(index) => setDetail({ ...detail, index })}
          onRegenerate={() => regenerateImage(detail.messageId)}
        />
      ) : null}
    </div>
  );
}
