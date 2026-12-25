"use client";

/**
 * 基于 Tiptap 的提示词编辑器
 *
 * - 支持多行输入：Enter / Shift+Enter / Ctrl+Enter 统一插入硬换行（不新建段落）
 * - 发送由父组件发送按钮触发（不再用 Enter 提交）
 * - enableSlashMenu=true 时接入 Tiptap Suggestion，可把 /关键词 原地替换为选中的文本
 * - enableAtMenu=true 时支持 @ 提及：插入内联 chip，引用前置节点媒体
 */

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from "react";
import type { CSSProperties } from "react";
import { EditorContent, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import { Extension, Node, type Editor } from "@tiptap/core";
import { armFlowPromptEditor } from "@canvas/lib/flow/flowCanvasDeleteKey";
import { promptPlainTextFromDoc } from "@canvas/lib/flow/promptPlainText";
import { resolveAtMentionChipAction } from "@canvas/lib/flow/atMentionSync";
import { NodeSelection, PluginKey, TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Suggestion from "@tiptap/suggestion";
import { cn } from "@canvas/lib/utils";
import { MentionChip } from "./MentionChip";

// ─── 公共类型 ─────────────────────────────────────────────────────────────────

export interface AtMentionSource {
  type: "image" | "video" | "audio";
  url: string;
  /** 提交标签，如图1、视频2、音频1；序列化后仍是 @图1 */
  label: string;
  /** 弹窗与输入框展示的前置节点名称；缺省时回退到 label */
  displayLabel?: string;
  /** 前置节点 ID：换第一张结果时用来更新缩略图而不是删掉 chip */
  nodeId?: string;
}

export interface PromptEditorHandle {
  focus: (position?: "start" | "end" | "all") => void;
  /** 与 onChange 同源；发送时应用此读取，避免受控 state 尚未提交导致丢字 */
  getPlainText: () => string;
}

export interface PromptEditorProps {
  value: string;
  onChange: (value: string) => void;
  /**
   * 外部程序化回写触发器：
   * - 仅当 token 变化时，才尝试把 value 回写到编辑器
   * - 用于“模板填充/外部清空/远端回填”等显式动作
   * - 不传则不做 value -> editor 的常态同步（保持输入链路稳定）
   */
  externalSyncToken?: string | number;
  /**
   * 原生键盘事件回调（在 Enter 硬换行处理之后触发）。
   * 返回 true 表示事件已处理，阻止 Tiptap 默认行为。
   * 预留扩展用；发送任务请走父组件发送按钮，勿用 Enter 提交。
   */
  onNativeKeyDown?: (e: KeyboardEvent) => boolean | undefined;
  onBlur?: (value: string) => void;
  placeholder?: string;
  /** 纯文本最大字数（含 @ chip 展开后的 label 文本） */
  maxLength?: number;
  className?: string;
  style?: React.CSSProperties;
  readOnly?: boolean;

  // ── / 指令 ─────────────────────────────────────────────────────────────────
  enableSlashMenu?: boolean;
  onSlashOpen?: (
    /** 删除 / 及其后的关键词；传入 text 时在同一事务里插入到原位置 */
    replaceTrigger: (text?: string) => void,
  ) => void;
  /** 用户在 / 后继续输入时回调，用于外部过滤列表 */
  onSlashUpdate?: (query: string) => void;
  onSlashClose?: () => void;
  onSlashArrowDown?: () => void;
  onSlashArrowUp?: () => void;
  onSlashEnter?: () => void;
  /** 当前 / 菜单是否真正可见（防止 Popover 外部关闭后键盘误拦截） */
  slashMenuOpen?: boolean;

  // ── @ 提及 ─────────────────────────────────────────────────────────────────
  enableAtMenu?: boolean;
  /**
   * 用于内容恢复：将纯文本中的 @label 还原为 atMention chip。
   * 通常传入 NodeOperationPanel 的 atMenuSources。
   */
  mentionSources?: AtMentionSource[];
  onAtOpen?: (
    /** 调用时传入选中的 source，原子性地删除 @ 并插入 chip；不传则仅删除 @ */
    insertTrigger: (source?: AtMentionSource) => void,
    clientRect: (() => DOMRect | null) | null,
  ) => void;
  /** 用户在 @ 后继续输入时回调，用于外部过滤列表 */
  onAtUpdate?: (query: string) => void;
  onAtClose?: () => void;
  onAtArrowDown?: () => void;
  onAtArrowUp?: () => void;
  onAtEnter?: () => void;
  /** 当前 @ 菜单是否真正可见（同 slashMenuOpen 的用途） */
  atMenuOpen?: boolean;
}

// ─── 工具函数 ─────────────────────────────────────────────────────────────────

function escapeHtml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 父级用定高容器 + 100% 高度链时，编辑器随容器伸缩（如 NodeOperationPanel 的 re-resizable） */
function fillsParentHeight(style?: CSSProperties | null): boolean {
  if (!style) return false;
  return (
    style.height === "100%" ||
    style.maxHeight === "100%" ||
    (typeof style.height === "string" && style.height.endsWith("%"))
  );
}

function textToHtml(text: string): string {
  if (!text) return "";
  return text
    .split("\n")
    // 空行用 <p></p>（真正空段落）而非 <p><br></p>：
    // Tiptap 会把 <br> 解析为 hardBreak 节点，getPlainText 经 leafFunc 再吐出一个 "\n"，
    // 导致放大/还原回写往返时空行指数级膨胀（每次切换空段落翻倍）。
    // 空段落由 ProseMirror 视图层补 trailingBreak <br> 供光标定位，模型中不含 hardBreak，往返稳定。
    .map((line) => `<p>${line === "" ? "" : escapeHtml(line)}</p>`)
    .join("");
}

/**
 * 将纯文本（含 @label 模式）转为 Tiptap 可解析的 HTML。
 * @label 模式若能在 sources 中找到对应条目，则生成 atMention span，
 * 否则作为普通文本输出。
 */
function textToHtmlWithMentions(
  text: string,
  sources: AtMentionSource[],
): string {
  if (!text) return "";
  if (sources.length === 0) return textToHtml(text);

  const labelMap = new Map<string, AtMentionSource>(
    sources.map((s) => [`@${s.label}`, s]),
  );

  const labelPatterns = sources
    // 长标签优先，避免 @图1 抢先匹配 @图10 的前缀
    .slice()
    .sort((a, b) => b.label.length - a.label.length)
    .map((s) => escapeRegex(`@${s.label}`))
    .join("|");
  const mentionRegex = new RegExp(`(${labelPatterns})`, "g");

  return text
    .split("\n")
    .map((line) => {
      // 空行用 <p></p> 而非 <p><br></p>，避免 <br> 被 Tiptap 解析为 hardBreak 节点、
      // getPlainText 再吐 "\n" 造成放大/还原往返时空行指数膨胀。详见 textToHtml 注释。
      if (line === "") return "<p></p>";
      const parts = line.split(mentionRegex);
      const htmlParts = parts.map((part) => {
        const source = labelMap.get(part);
        if (source) {
          return (
            `<span data-at-mention=""` +
            ` data-type="${escapeAttr(source.type)}"` +
            ` data-url="${escapeAttr(source.url)}"` +
            ` data-label="${escapeAttr(source.label)}"` +
            (source.displayLabel
              ? ` data-display-label="${escapeAttr(source.displayLabel)}"`
              : "") +
            (source.nodeId
              ? ` data-node-id="${escapeAttr(source.nodeId)}"`
              : "") +
            `>` +
            `@${escapeHtml(source.label)}</span>`
          );
        }
        return escapeHtml(part);
      });
      return `<p>${htmlParts.join("")}</p>`;
    })
    .join("");
}

// ─── MentionNode（模块级常量，只初始化一次） ──────────────────────────────────

const MentionNode = Node.create({
  name: "atMention",
  group: "inline",
  inline: true,
  // 设为不可选中：方向键经过 mention 时直接移动光标，
  // 避免先选中 chip 再二次按键才移动的“需要按两下”问题。
  selectable: false,
  atom: true, // 作为一个整体处理（不可拆分编辑）

  addAttributes() {
    return {
      type: {
        default: "image",
        parseHTML: (el) => el.getAttribute("data-type") ?? "image",
        renderHTML: (attrs) => ({ "data-type": attrs.type }),
      },
      url: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-url") ?? "",
        renderHTML: (attrs) => ({ "data-url": attrs.url }),
      },
      label: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-label") ?? "",
        renderHTML: (attrs) => ({ "data-label": attrs.label }),
      },
      displayLabel: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-display-label") ?? "",
        renderHTML: (attrs) =>
          attrs.displayLabel
            ? { "data-display-label": attrs.displayLabel }
            : {},
      },
      nodeId: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-node-id") ?? "",
        renderHTML: (attrs) =>
          attrs.nodeId ? { "data-node-id": attrs.nodeId } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-at-mention]" }];
  },

  renderHTML({ node }) {
    return [
      "span",
      {
        "data-at-mention": "",
        "data-type": node.attrs.type as string,
        "data-url": node.attrs.url as string,
        "data-label": node.attrs.label as string,
        ...(node.attrs.displayLabel
          ? { "data-display-label": node.attrs.displayLabel as string }
          : {}),
        ...(node.attrs.nodeId
          ? { "data-node-id": node.attrs.nodeId as string }
          : {}),
      },
      `@${node.attrs.label as string}`,
    ];
  },

  // 序列化为纯文本时仍是 @图1 / @视频2 / @音频1，不用节点名称
  renderText({ node }) {
    return `@${node.attrs.label as string}`;
  },

  addNodeView() {
    return ReactNodeViewRenderer(MentionChip);
  },
});

// ─── 组件 ─────────────────────────────────────────────────────────────────────

export const PromptEditor = forwardRef<PromptEditorHandle, PromptEditorProps>(
  (
    {
      value,
      onChange,
      externalSyncToken,
      onNativeKeyDown,
      onBlur,
      placeholder,
      maxLength,
      className,
      style,
      readOnly = false,
      enableSlashMenu,
      onSlashOpen,
      onSlashUpdate,
      onSlashClose,
      onSlashArrowDown,
      onSlashArrowUp,
      onSlashEnter,
      slashMenuOpen,
      enableAtMenu,
      mentionSources,
      onAtOpen,
      onAtUpdate,
      onAtClose,
      onAtArrowDown,
      onAtArrowUp,
      onAtEnter,
      atMenuOpen,
    },
    ref,
  ) => {
    // 用 ref 持有 onNativeKeyDown，避免 useEditor 初始化时闭包捕获旧值
    const onNativeKeyDownRef = useRef(onNativeKeyDown);
    onNativeKeyDownRef.current = onNativeKeyDown;

    // 用 ref 持有 onChange，避免异步回调（compositionend / setTimeout）读到旧闭包
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    const valueRef = useRef(value);
    valueRef.current = value;

    const mentionSourcesRef = useRef(mentionSources);
    mentionSourcesRef.current = mentionSources;

    const maxLengthRef = useRef(maxLength);
    maxLengthRef.current = maxLength;

    const placeholderRef = useRef(placeholder);
    placeholderRef.current = placeholder;

    const emitPlainTextChangeRef = useRef<(ed: Editor) => void>(() => {});
    emitPlainTextChangeRef.current = (ed: Editor) => {
      let text = getPlainText(ed);
      const limit = maxLengthRef.current;
      if (limit != null) {
        // 按 Unicode 码点截断，避免把 emoji 等代理对从中间切坏
        const chars = Array.from(text);
        if (chars.length > limit) {
          text = chars.slice(0, limit).join("");
          ed.commands.setContent(
            textToHtmlWithMentions(text, mentionSourcesRef.current ?? []),
            { emitUpdate: false },
          );
        }
      }
      onChangeRef.current(text);
    };

    // 记录外部回写 token（事件驱动），token 变化才执行一次回写
    const externalSyncTokenRef = useRef(externalSyncToken);
    externalSyncTokenRef.current = externalSyncToken;

    // 记录最近一次已应用的 token，防止重复 setContent
    const lastAppliedExternalSyncTokenRef = useRef<string | number | undefined>(
      undefined,
    );
    // IME 组合期间外部触发回写时先挂起，compositionend 后再执行
    const pendingExternalSyncRef = useRef(false);
    // 用 ref 包装回写函数，便于在不同 effect/回调中安全调用（避免依赖膨胀）
    const applyExternalSyncIfNeededRef = useRef<() => void>(() => {});

    // 手动跟踪 IME 组合状态（比 event.isComposing 更可靠，兼容各浏览器/输入法）
    // 注意：ProseMirror 内部拦截 compositionstart/end，不转发给 handleDOMEvents，
    // 必须用 useEffect 直接在 DOM 元素上绑定监听，否则此 ref 永远不会被更新。
    const composingRef = useRef(false);

    // 用 ref 持有最新回调，避免 Suggestion 扩展创建时闭包过期
    const slashCbRef = useRef({
      onSlashOpen,
      onSlashUpdate,
      onSlashClose,
      onSlashArrowDown,
      onSlashArrowUp,
      onSlashEnter,
      slashMenuOpen,
    });
    slashCbRef.current = {
      onSlashOpen,
      onSlashUpdate,
      onSlashClose,
      onSlashArrowDown,
      onSlashArrowUp,
      onSlashEnter,
      slashMenuOpen,
    };

    const atCbRef = useRef({
      onAtOpen,
      onAtUpdate,
      onAtClose,
      onAtArrowDown,
      onAtArrowUp,
      onAtEnter,
      atMenuOpen,
    });
    atCbRef.current = {
      onAtOpen,
      onAtUpdate,
      onAtClose,
      onAtArrowDown,
      onAtArrowUp,
      onAtEnter,
      atMenuOpen,
    };

    // ── / 指令 Suggestion 扩展（只创建一次，通过 ref 获取最新回调） ────────────
    const slashExtension = useMemo(
      () =>
        Extension.create({
          name: "slashCommand",
          addProseMirrorPlugins() {
            return [
              Suggestion({
                editor: this.editor,
                pluginKey: new PluginKey("slashSuggestion"),
                char: "/",
                allowSpaces: false,
                startOfLine: false,
                allowedPrefixes: null,
                decorationClass: "",
                decorationEmptyClass: "",
                command({ editor, range, props: cmdProps }) {
                  const text = (cmdProps as { text?: string } | undefined)?.text;
                  armFlowPromptEditor(editor.view.dom);
                  const chain = editor.chain().focus().deleteRange(range);
                  if (text) {
                    // 按节点插入：字符串会被当成 HTML 解析，换行也需要 hardBreak 才能保留
                    chain.insertContent(
                      text.split("\n").flatMap((line, index) => [
                        ...(index > 0 ? [{ type: "hardBreak" }] : []),
                        ...(line ? [{ type: "text", text: line }] : []),
                      ]),
                    );
                  }
                  chain.run();
                },
                items: () => [],
                render: () => {
                  let latestProps: {
                    command: (props: unknown) => void;
                  } | null = null;

                  return {
                    onStart(props) {
                      latestProps = props;
                      const replaceTrigger = (text?: string) => {
                        latestProps?.command({ text });
                      };
                      slashCbRef.current.onSlashOpen?.(replaceTrigger);
                      slashCbRef.current.onSlashUpdate?.(props.query);
                    },
                    onUpdate(props) {
                      latestProps = props;
                      slashCbRef.current.onSlashUpdate?.(props.query);
                    },
                    onKeyDown({ event }) {
                      if (!slashCbRef.current.slashMenuOpen) return false;
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        slashCbRef.current.onSlashArrowDown?.();
                        return true;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        slashCbRef.current.onSlashArrowUp?.();
                        return true;
                      }
                      if (event.key === "Enter") {
                        event.preventDefault();
                        slashCbRef.current.onSlashEnter?.();
                        return true;
                      }
                      if (event.key === "Escape") {
                        slashCbRef.current.onSlashClose?.();
                        return true;
                      }
                      return false;
                    },
                    onExit() {
                      latestProps = null;
                      slashCbRef.current.onSlashClose?.();
                    },
                  };
                },
              }),
            ];
          },
        }),
      [],
    );

    // ── @ 提及 Suggestion 扩展 ──────────────────────────────────────────────
    const atMentionExtension = useMemo(
      () =>
        Extension.create({
          name: "atMentionCommand",
          addProseMirrorPlugins() {
            return [
              Suggestion({
                editor: this.editor,
                pluginKey: new PluginKey("atMentionSuggestion"),
                char: "@",
                allowSpaces: false,
                startOfLine: false,
                allowedPrefixes: null,
                decorationClass: "",
                decorationEmptyClass: "",
                command({ editor, range, props: cmdProps }) {
                  // 原子事务：删除 @ 触发字符，并可选地在同一 transaction 中插入 chip
                  const source = (
                    cmdProps as { source?: AtMentionSource } | undefined
                  )?.source;
                  armFlowPromptEditor(editor.view.dom);
                  const chain = editor.chain().focus().deleteRange(range);
                  if (source) {
                    chain.insertContent({
                      type: "atMention",
                      attrs: {
                        type: source.type,
                        url: source.url,
                        label: source.label,
                        displayLabel: source.displayLabel ?? "",
                        nodeId: source.nodeId ?? "",
                      },
                    });
                  }
                  chain.run();
                },
                items: () => [],
                render: () => {
                  let latestProps: {
                    command: (props: unknown) => void;
                    clientRect?: (() => DOMRect | null) | null;
                  } | null = null;

                  return {
                    onStart(props) {
                      latestProps = props;
                      // insertTrigger 原子性地删除 @ 并插入 chip（如果传了 source）
                      const insertTrigger = (source?: AtMentionSource) => {
                        latestProps?.command({ source });
                      };
                      atCbRef.current.onAtOpen?.(
                        insertTrigger,
                        props.clientRect ?? null,
                      );
                      // 通报初始 query（通常为 ""）
                      atCbRef.current.onAtUpdate?.(props.query);
                    },
                    onUpdate(props) {
                      latestProps = props;
                      // 每次用户在 @ 后继续输入时通报最新 query
                      atCbRef.current.onAtUpdate?.(props.query);
                    },
                    onKeyDown({ event }) {
                      if (!atCbRef.current.atMenuOpen) return false;
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        atCbRef.current.onAtArrowDown?.();
                        return true;
                      }
                      if (event.key === "ArrowUp") {
                        event.preventDefault();
                        atCbRef.current.onAtArrowUp?.();
                        return true;
                      }
                      if (event.key === "Enter") {
                        event.preventDefault();
                        atCbRef.current.onAtEnter?.();
                        return true;
                      }
                      if (event.key === "Escape") {
                        // 清除 @ 及已输入的 query，再关闭弹窗
                        latestProps?.command({});
                        atCbRef.current.onAtClose?.();
                        return true;
                      }
                      return false;
                    },
                    onExit() {
                      latestProps = null;
                      atCbRef.current.onAtClose?.();
                    },
                  };
                },
              }),
            ];
          },
        }),
      [],
    );

    // ── Tiptap 编辑器 ───────────────────────────────────────────────────────
    const editor = useEditor({
      editable: !readOnly,
      extensions: [
        StarterKit.configure({
          heading: false,
          blockquote: false,
          codeBlock: false,
          bold: false,
          italic: false,
          strike: false,
          code: false,
          bulletList: false,
          orderedList: false,
          listItem: false,
          horizontalRule: false,
        }),
        Placeholder.configure({
          placeholder: () => placeholderRef.current ?? "",
          emptyEditorClass:
            "before:content-[attr(data-placeholder)] before:text-muted-foreground before:float-left before:h-0 before:pointer-events-none",
        }),
        ...(enableSlashMenu ? [slashExtension] : []),
        ...(enableAtMenu ? [MentionNode, atMentionExtension] : []),
      ],
      content: textToHtmlWithMentions(value, mentionSources ?? []),
      editorProps: {
        attributes: {
          class: "focus:outline-none min-h-full",
        },
        handleKeyDown(view, event) {
          if (readOnly) return false;
          // 三重 IME 检测：view.composing（ProseMirror）、event.isComposing（DOM）、composingRef（手动 DOM 监听）
          // 任意一个为 true 均视为 IME 组合进行中，不拦截任何按键
          if (view.composing || event.isComposing || composingRef.current) {
            return false;
          }

          // mention 边界光标修复：
          // 默认行为在 atMention 前后按方向键时，可能先进入“不可见选择态”再第二次移动，
          // 这里显式把光标一次性跳到 mention 另一侧，保证一次按键就有可见反馈。
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            const { state, dispatch } = view;
            const { selection, doc } = state;

            // 如果当前是 mention 的 NodeSelection，直接切到其左右侧的 TextSelection
            if (
              selection instanceof NodeSelection &&
              selection.node.type.name === "atMention"
            ) {
              event.preventDefault();
              const targetPos =
                event.key === "ArrowRight"
                  ? Math.min(selection.to, doc.content.size)
                  : Math.max(selection.from - 1, 0);
              dispatch(
                state.tr
                  .setSelection(TextSelection.create(doc, targetPos))
                  .scrollIntoView(),
              );
              return true;
            }

            // 普通光标时，如果相邻节点是 mention，直接跨过该节点
            if (selection.empty) {
              const pos = selection.from;
              if (event.key === "ArrowRight") {
                const nextNode = doc.nodeAt(pos);
                if (nextNode?.type.name === "atMention") {
                  event.preventDefault();
                  const targetPos = Math.min(
                    pos + nextNode.nodeSize,
                    doc.content.size,
                  );
                  dispatch(
                    state.tr
                      .setSelection(TextSelection.create(doc, targetPos))
                      .scrollIntoView(),
                  );
                  return true;
                }
              } else if (pos > 0) {
                const prevNode = doc.nodeAt(pos - 1);
                if (prevNode?.type.name === "atMention") {
                  event.preventDefault();
                  const targetPos = Math.max(pos - prevNode.nodeSize, 0);
                  dispatch(
                    state.tr
                      .setSelection(TextSelection.create(doc, targetPos))
                      .scrollIntoView(),
                  );
                  return true;
                }
              }
            }
          }

          // 如果 / 或 @ 菜单打开，不拦截 Enter / 箭头 / Escape：
          // editorProps.handleKeyDown 在 Tiptap v3 中比 Suggestion 插件先执行，
          // 必须主动放行，让 Suggestion 的 onKeyDown 处理导航与选择
          if (
            (slashCbRef.current.slashMenuOpen || atCbRef.current.atMenuOpen) &&
            (event.key === "Enter" ||
              event.key === "ArrowDown" ||
              event.key === "ArrowUp" ||
              event.key === "Escape")
          ) {
            return false;
          }

          // Enter / Shift+Enter / Ctrl+Enter / Cmd+Enter → 统一插入硬换行（与 Shift/Ctrl+Enter 相同，不新建段落）
          if (event.key === "Enter") {
            event.preventDefault();
            const { state, dispatch } = view;
            const hardBreak = state.schema.nodes.hardBreak;
            if (hardBreak) {
              dispatch(
                state.tr
                  .replaceSelectionWith(hardBreak.create())
                  .scrollIntoView(),
              );
            }
            return true;
          }

          // 委托给父组件的键盘处理（通过 ref 取最新值，避免闭包过期）
          const handled = onNativeKeyDownRef.current?.(event);
          if (handled) return true;

          return false;
        },
      },
      onUpdate({ editor: ed }) {
        if (readOnly) return;
        // 始终同步纯文本给父组件，便于 canGenerate / 发送按钮等依赖 prompt 的 UI 随输入更新。
        // IME 期间用 composingRef + 下方同步 effect 里对 view.composing / composingRef 的检测避免 setContent 打断输入；
        // 若再在 onUpdate 里跳过 onChange，父 value 会滞后，操作区发送按钮会一直禁用。
        emitPlainTextChangeRef.current(ed);
      },
      immediatelyRender: false,
    });

    useEffect(() => {
      editor?.setEditable(!readOnly);
    }, [editor, readOnly]);

    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
    }, [editor, placeholder]);

    // 外部程序化回写入口：
    // 仅响应 externalSyncToken 变化，且在非 IME 组合期将 value 同步到编辑器文档
    applyExternalSyncIfNeededRef.current = () => {
      if (!editor || editor.isDestroyed) return;
      const token = externalSyncTokenRef.current;
      if (token === undefined) return;
      if (Object.is(lastAppliedExternalSyncTokenRef.current, token)) return;

      if (editor.view.composing || composingRef.current) {
        pendingExternalSyncRef.current = true;
        return;
      }

      let nextValue = valueRef.current;
      const limit = maxLengthRef.current;
      if (limit != null) {
        const chars = Array.from(nextValue);
        if (chars.length > limit) nextValue = chars.slice(0, limit).join("");
      }
      const current = getPlainText(editor);
      if (current !== nextValue) {
        editor.commands.setContent(
          textToHtmlWithMentions(nextValue, mentionSourcesRef.current ?? []),
          { emitUpdate: false },
        );
      }
      lastAppliedExternalSyncTokenRef.current = token;
      pendingExternalSyncRef.current = false;
    };

    // 直接在 editor DOM 元素上监听 composition 事件，更新 composingRef
    // handleDOMEvents 不转发 composition 事件（ProseMirror 内部拦截），只能用此方式
    useEffect(() => {
      if (!editor) return;
      const dom = editor.view.dom;
      const onStart = () => {
        composingRef.current = true;
      };
      const onEnd = () => {
        // 延迟重置：部分浏览器 compositionend 先于对应 keydown 触发
        setTimeout(() => {
          composingRef.current = false;
          // 组合上屏后立刻把全文同步给父组件，避免受控 value 仍停在旧值（如 ""）导致同步 effect 用 setContent 清空正文
          if (editor && !editor.isDestroyed && !editor.view.composing) {
            emitPlainTextChangeRef.current(editor);
          }
          if (pendingExternalSyncRef.current) {
            applyExternalSyncIfNeededRef.current();
          }
        }, 0);
      };
      dom.addEventListener("compositionstart", onStart);
      dom.addEventListener("compositionend", onEnd);
      return () => {
        dom.removeEventListener("compositionstart", onStart);
        dom.removeEventListener("compositionend", onEnd);
      };
    }, [editor]);

    // 当 mentionSources 变化时（如前置节点拖拽重排序、换第一张结果），
    // 优先用节点 ID 更新 chip 的 url/label；没有 nodeId 时回退到 URL。
    // 必须用 setTimeout(0) 把 dispatch 推到下一个事件循环 tick：
    // Tiptap 的 ReactNodeViewRenderer 在 ProseMirror dispatch 时会调用 flushSync，
    // 而 useEffect 在 useDeferredValue 触发的渲染周期内执行，直接 dispatch 会产生
    // "flushSync was called from inside a lifecycle method" 错误。
    useEffect(() => {
      if (!editor || editor.isDestroyed) return;
      if (!mentionSources || mentionSources.length === 0) return;

      const id = setTimeout(() => {
        if (!editor || editor.isDestroyed) return;
        if (editor.view.composing || composingRef.current) return;

        const urlConsumeIndex = new Map<string, number>();
        const usedSourceIndexes = new Set<number>();
        const actions: Array<
          | { kind: "delete"; pos: number; nodeSize: number }
          | {
              kind: "update";
              pos: number;
              attrs: Record<string, unknown>;
            }
        > = [];
        const { tr } = editor.state;

        editor.state.doc.descendants((node, pos) => {
          if (node.type.name === "atMention") {
            const action = resolveAtMentionChipAction(
              {
                type: String(node.attrs.type ?? ""),
                url: String(node.attrs.url ?? ""),
                label: String(node.attrs.label ?? ""),
                displayLabel: String(node.attrs.displayLabel ?? ""),
                nodeId: (node.attrs.nodeId as string | undefined) || undefined,
              },
              mentionSources,
              urlConsumeIndex,
              usedSourceIndexes,
            );
            if (action.kind === "delete") {
              actions.push({
                kind: "delete",
                pos,
                nodeSize: node.nodeSize,
              });
              return;
            }
            if (action.kind === "update") {
              actions.push({
                kind: "update",
                pos,
                attrs: {
                  ...node.attrs,
                  url: action.attrs.url,
                  label: action.attrs.label,
                  displayLabel: action.attrs.displayLabel ?? "",
                  type: action.attrs.type,
                  nodeId: action.attrs.nodeId,
                },
              });
            }
          }
        });

        // 倒序应用，避免前面的删除影响后续节点位置
        for (let i = actions.length - 1; i >= 0; i -= 1) {
          const action = actions[i];
          if (action.kind === "delete") {
            tr.delete(action.pos, action.pos + action.nodeSize);
          } else {
            tr.setNodeMarkup(action.pos, undefined, action.attrs);
          }
        }

        // dispatch 后 onUpdate 会触发 onChange，自动把变更同步给父组件的 value
        if (actions.length > 0) {
          editor.view.dispatch(tr);
        }
      }, 0);

      return () => clearTimeout(id);
    }, [mentionSources, editor]);

    // 外部程序化回写（事件驱动）：
    // 仅当 externalSyncToken 发生变化时触发一次，避免常态 value 同步打断输入。
    // 与 mentionSources 同步相同：必须把 setContent/dispatch 推到下一个 tick，
    // 否则 Tiptap ReactNodeViewRenderer 会在 React 生命周期内 flushSync。
    useEffect(() => {
      const id = setTimeout(() => {
        applyExternalSyncIfNeededRef.current();
      }, 0);
      return () => clearTimeout(id);
    }, [externalSyncToken, editor]);

    // 暴露给父组件的编辑器能力：
    // - focus：用于选择 slash/@ 后把焦点还给编辑器
    // - getPlainText：发送瞬间读取最新文案，避免 state 一拍延迟
    useImperativeHandle(ref, () => ({
      /** 不传 position 时仅恢复焦点，不移动光标（避免 @ 插入 chip 后被拉到文末） */
      focus: (position?: "start" | "end" | "all") => {
        armFlowPromptEditor(editor?.view?.dom);
        if (position) {
          editor?.commands.focus(position);
        } else {
          editor?.commands.focus();
        }
      },
      getPlainText: () => getPlainText(editor),
    }));

    /** 父级用固定高度容器 + height/maxHeight 100% 撑满时，不再写死 120px，由外层（如 re-resizable）决定可视高度 */
    const editorSurfaceStyle = useMemo(() => {
      const s = style ?? {};
      if (fillsParentHeight(s)) {
        return {
          ...s,
          // minHeight 必须在 spread 之后：父级若传入 minHeight 会阻止 flex 子项收缩，导致只裁切不能滚
          minHeight: 0,
          overflowY: "auto" as const,
        };
      }
      return {
        maxHeight: "120px",
        ...s,
      };
    }, [style]);

    return (
      <div data-flow-prompt-editor="" className="contents">
        <EditorContent
          editor={editor}
          className={cn(
            "text-sm nodrag nopan nowheel prevent-zoom w-full cursor-text",
            "overflow-y-auto",
            readOnly && "cursor-text select-text",
            "[&_.tiptap]:focus:outline-none",
            // 段落允许在任意位置断行（含连续中文长串），避免撑开父容器
            "[&_.tiptap_p]:my-0 [&_.tiptap_p]:leading-6 [&_.tiptap_p]:wrap-anywhere",
            // 定高时让 ProseMirror 根至少铺满可视区，否则空白处点击落在外层 div 上无法聚焦出光标
            fillsParentHeight(style) && "h-full min-h-0 [&_.tiptap]:min-h-full",
            className,
          )}
          style={editorSurfaceStyle}
          onBlur={() => {
            if (!editor || editor.isDestroyed) return;
            if (readOnly) return;
            // 失焦时再同步一次纯文本，确保父层持久化拿到最终值（含 mention/hardBreak）
            onBlur?.(getPlainText(editor));
          }}
        />
      </div>
    );
  },
);

PromptEditor.displayName = "PromptEditor";

// ─── 工具：提取包含 atMention / hardBreak 的纯文本（见 lib/flow/promptPlainText） ─

function getPlainText(editor: Editor | null): string {
  if (!editor || editor.isDestroyed) return "";
  return promptPlainTextFromDoc(editor.state.doc);
}
