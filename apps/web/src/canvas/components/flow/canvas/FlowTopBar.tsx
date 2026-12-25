"use client";

import { useTranslations } from "next-intl";

import { TooltipProvider } from "@canvas/components/ui/tooltip";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import { TriangleAlert } from "lucide-react";
import { FlowCanvasMenu } from "@canvas/components/flow/canvas/FlowCanvasMenu";
import { GenerationHistoryPanel } from "@canvas/components/flow/canvas/GenerationHistoryPanel";
import { WorkflowLibraryPanel } from "@canvas/components/workflow-library/WorkflowLibraryPanel";
import type { CanvasRequestScope } from "@canvas/lib/canvasRequestScope";
import { UserAvatar } from "@canvas/app/components/UserAvatar";
import { cn } from "@canvas/lib/utils";
import type React from "react";
import type { FlowPresenceOnlineMember } from "@canvas/hooks/flow/useFlowPresence";
import { useOptionalAgentPanel } from "@canvas/components/flow/agent/AgentPanelContext";
import { TitleTagColorDock } from "@canvas/components/flow/canvas/TitleTagColorDock";
const TOP_BAR_RIGHT_GAP_PX = 24; // right-6

export type FlowTopBarProps = {
  isSaving: boolean;
  /** 自动保存失败：队列不会自动重放，必须由用户点击重试。 */
  saveError?: Error | null;
  onRetrySave?: () => void;
  onBack: () => void;

  titleInputRef: React.RefObject<HTMLInputElement | null>;
  titleValue: string;
  onTitleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onTitleBlur: () => void;
  onTitleKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  isTitleDisabled: boolean;

  isReadOnly?: boolean;
  /** 只读横幅文案；默认「当前只读模式，不支持编辑」 */
  readOnlyBanner?: string;

  /**
   * 其他在线成员（不含自己）。仅在团队画布开启 Presence 的场景下传入；
   * 空数组时本组件整体**不渲染**任何在线相关 UI（即只有自己时不显示）。
   */
  onlineMembers?: FlowPresenceOnlineMember[];

  activeTitleTagId: string | null;
  onActiveTitleTagChange: (id: string | null) => void;
  onClearTitleTags: (nodeIds: string[]) => void;
  onFocusTitleTagNode: (nodeId: string) => void;

  projectId?: string;
  isHistoryOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
  isWorkflowOpen: boolean;
  onWorkflowOpenChange: (open: boolean) => void;
  onInsertWorkflowSnippet: (snippetId: string) => void | Promise<void>;
  insertingWorkflowSnippetId: string | null;
  workflowSnippetRequestScope?: CanvasRequestScope;
  isTeamFlow?: boolean;
};

/**
 * 单个协作者头像。
 *
 * - 复用项目通用的 `UserAvatar`（有图显示头像，无图为深灰底 + 首字母），保证和
 *   账户菜单 / 个人账户里的头像**视觉一致**。头像上传后自动走图片分支。
 * - variant=stacked：顶栏重叠组里使用，ring-2 ring-background 负责在相邻
 *   头像之间做切边，避免深色 / 彩色挤在一起发糊；非首个会叠 `-ml-2` 重叠。
 *   外层 wrapper 单独挂 position: relative + 可选 zIndex，用来控制叠放顺序。
 * - `variant="list"`：Popover 展开的成员列表里使用，细 border 适配弹层浅色背景。
 */
function PeerAvatar({
  member,
  variant,
  nested = false,
  zIndex,
}: {
  member: FlowPresenceOnlineMember;
  variant: "stacked" | "list";
  /** stacked 下非第一个头像才叠加负 margin，形成重叠效果。 */
  nested?: boolean;
  /** 外层 wrapper 的 z-index：stacked 模式下用来实现最左在最上的反向叠放。 */
  zIndex?: number;
}) {
  return (
    <div
      className={cn(
        "relative shrink-0",
        variant === "stacked" && nested && "-ml-2",
      )}
      style={zIndex !== undefined ? { zIndex } : undefined}
    >
      <UserAvatar
        avatarUrl={member.avatarUrl}
        name={member.username}
        email={null}
        size="sm"
        className={
          variant === "stacked"
            ? "ring-2 ring-background"
            : "ring-1 ring-border"
        }
      />
    </div>
  );
}

/**
 * 顶栏协作状态模块：重叠头像组，最后一个圆显示在线人数。
 *
 * - 直接在顶栏平铺 5 个圆（最多 4 个头像 + 1 个数字圆），不再外包胶囊容器。
 * - 头像之间 -ml-2 轻微重叠 + ring-background 切边分隔。
 * - 最后一个数字圆展示在线**总人数**（含所有成员；因 `onlineMembers` 已排除
 *   自己，故展示的是其他协作者人数），用 `bg-foreground/85 text-background`
 *   形成低调但可读的信息 chip。
 * - 点击整组任意位置 → 打开 Popover 查看所有协作者（支持 > 5 人时查看全部）。
 * - `members` 为空时调用方不渲染本组件，所以这里不做空态兜底。
 */
function OnlinePresenceStack({
  members,
}: {
  members: FlowPresenceOnlineMember[];
}) {
  const t = useTranslations("flow");
  const MAX_AVATARS = 10;
  const visible = members.slice(0, MAX_AVATARS);
  const total = members.length;
  const ariaLabel = t("top.collaborators", { total });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className={cn(
            "flex items-center rounded-full cursor-pointer select-none",
            "outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          )}
        >
          {visible.map((m, idx) => (
            <PeerAvatar
              key={m.userId}
              member={m}
              variant="stacked"
              nested={idx > 0}
              zIndex={visible.length - idx + 1}
            />
          ))}
          <div
            className={cn(
              "relative w-8 h-8 rounded-full ring-2 ring-background shrink-0",
              "flex items-center justify-center tabular-nums",
              "bg-foreground/20 text-foreground text-sm font-semibold",
              visible.length > 0 && "-ml-2",
            )}
            style={{ zIndex: 1 }}
            aria-hidden
          >
            {total}
          </div>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} className="w-60 p-2">
        <div className="flex items-center justify-between px-2 pt-1 pb-2">
          <span className="text-xs text-muted-foreground">{t("top.collaborating")}</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("top.people", { total })}
          </span>
        </div>
        <ul className="flex flex-col gap-0.5 max-h-72 overflow-auto">
          {members.map((m) => (
            <li
              key={m.userId}
              className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent"
            >
              <PeerAvatar member={m} variant="list" />
              <span className="text-sm truncate flex-1" title={m.username}>
                {m.username}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function FlowTopBar({
  isSaving,
  saveError = null,
  onRetrySave,
  onBack,
  titleInputRef,
  titleValue,
  onTitleChange,
  onTitleBlur,
  onTitleKeyDown,
  isTitleDisabled,
  isReadOnly = false,
  readOnlyBanner,
  onlineMembers,
  activeTitleTagId,
  onActiveTitleTagChange,
  onClearTitleTags,
  onFocusTitleTagNode,
  projectId,
  isHistoryOpen,
  onHistoryOpenChange,
  isWorkflowOpen,
  onWorkflowOpenChange,
  onInsertWorkflowSnippet,
  insertingWorkflowSnippetId,
  workflowSnippetRequestScope,
  isTeamFlow = false,
}: FlowTopBarProps) {
  const t = useTranslations("flow");
  const resolvedReadOnlyBanner = readOnlyBanner ?? t("top.readOnly");
  const hasOnline = Array.isArray(onlineMembers) && onlineMembers.length > 0;
  const agentPanel = useOptionalAgentPanel();
  const rightOffsetPx = TOP_BAR_RIGHT_GAP_PX + (agentPanel?.topBarRightInset ?? 0);

  return (
    <>
      <div className="fixed flex top-0 z-10 max-w-full px-4 py-3 bg-transparent">
        <Popover
          open={isHistoryOpen || isWorkflowOpen}
          onOpenChange={(open) => {
            if (!open) {
              onHistoryOpenChange(false);
              onWorkflowOpenChange(false);
            }
          }}
        >
          <PopoverAnchor asChild>
            <div className="pointer-events-auto flex items-center gap-3">
              <FlowCanvasMenu
                projectId={projectId}
                onBack={onBack}
                onOpenHistory={() => {
                  onWorkflowOpenChange(false);
                  onHistoryOpenChange(true);
                }}
                onOpenWorkflow={() => {
                  onHistoryOpenChange(false);
                  onWorkflowOpenChange(true);
                }}
              />

              <input
                ref={titleInputRef}
                type="text"
                value={titleValue}
                onChange={onTitleChange}
                onBlur={onTitleBlur}
                onKeyDown={onTitleKeyDown}
                className="text-base font-semibold bg-transparent border-none outline-none w-full max-w-md focus:outline-none focus:ring-0 mt-1.5"
                placeholder={t("top.projectName")}
                disabled={isTitleDisabled}
              />
            </div>
          </PopoverAnchor>
          {isHistoryOpen ? (
            <GenerationHistoryPanel projectId={projectId} onClose={() => onHistoryOpenChange(false)} />
          ) : isWorkflowOpen ? (
            <WorkflowLibraryPanel
              open
              onInsertToCanvas={onInsertWorkflowSnippet}
              insertingSnippetId={insertingWorkflowSnippetId}
              snippetRequestScope={workflowSnippetRequestScope}
              isTeamFlow={isTeamFlow}
            />
          ) : null}
        </Popover>
      </div>

      {isReadOnly ? (
        <div className="pointer-events-none fixed top-5 left-1/2 z-30 -translate-x-1/2 rounded-md bg-[#232323]/95 px-8 py-3 text-sm font-medium tracking-wide text-[#8f8f8f] shadow-lg">
          {resolvedReadOnlyBanner}
        </div>
      ) : null}

      {!isSaving && !saveError && !isReadOnly && <span className="pointer-events-none fixed right-6 top-4 z-10 hidden text-xs text-zinc-500 md:block">本机自动保存</span>}
      {isSaving && (
        <div
          className="fixed top-4 z-30 text-xs text-muted-foreground bg-background/80 px-2 py-1 rounded"
          style={{ right: Math.max(16, rightOffsetPx - 8) }}
        >
          {t("top.saving")}
        </div>
      )}

      {!isSaving && saveError ? (
        <button
          type="button"
          onClick={onRetrySave}
          title={saveError.message}
          className="fixed top-4 z-30 flex items-center gap-1 rounded bg-destructive/10 px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/20 cursor-pointer"
          style={{ right: Math.max(16, rightOffsetPx - 8) }}
        >
          <TriangleAlert className="w-3 h-3" />
          {t("top.saveFailed")}
        </button>
      ) : null}

      <TooltipProvider>
        <div
          className={`fixed top-6 z-20 pointer-events-auto flex items-center gap-3 ${
            agentPanel?.resizing ? "" : "transition-[right] duration-300 ease-out"
          }`}
          style={{ right: rightOffsetPx }}
        >
          <TitleTagColorDock
            activeId={activeTitleTagId}
            onActiveChange={onActiveTitleTagChange}
            onClearNodes={onClearTitleTags}
            onFocusNode={onFocusTitleTagNode}
            readOnly={isReadOnly}
          />

          {hasOnline && <OnlinePresenceStack members={onlineMembers!} />}
        </div>
      </TooltipProvider>
    </>
  );
}
