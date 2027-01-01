"use client";

import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { mentionLabelFor } from "@/lib/attachments";
import { tokenizeComposerText } from "@/lib/composer-text";
import type { AttachmentKind, MessageAttachment } from "@/lib/types";

export type CaretTrigger = {
  kind: "skill" | "mention";
  query: string;
  rect: { top: number; left: number; bottom: number } | null;
};

export type MentionInsert = {
  id: string;
  label: string;
  kind: AttachmentKind;
};

export type AgentEditorHandle = {
  appendPrompt: (text: string) => void;
  insertSkill: (name: string, title: string) => void;
  insertMention: (item: MentionInsert) => void;
  insertMentions: (items: MentionInsert[]) => void;
  consumeTrigger: (char: "/" | "@") => void;
  serialize: () => string;
  clear: () => void;
  focus: () => void;
};

type SkillOption = { name: string; title?: string };

type AgentEditorProps = {
  initialText: string;
  placeholder: string;
  skills: SkillOption[];
  attachments: MessageAttachment[];
  onChange: (text: string) => void;
  onTrigger?: (trigger: CaretTrigger | null) => void;
  onPasteFiles?: (files: File[]) => void;
  onSubmit: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  onRemoveMention?: (id: string) => void;
  /** 标签文字：默认是「图片1、视频2」这类按类型编号，画布用它显示节点名称。 */
  resolveMentionLabel?: (items: MessageAttachment[], id: string) => string;
  /** 标签左侧图形：默认按类型给图标，画布用它渲染图片缩略图。 */
  renderMentionIcon?: (item: MessageAttachment) => string;
  /** 悬浮标签时的大图预览：返回 HTML 片段，返回 null 表示这个标签不预览。 */
  renderMentionPreview?: (item: MessageAttachment) => string | null;
  /** 给标签追加的类名，画布用它隐藏删除按钮并让标签和文字居中。 */
  mentionChipClass?: string;
};

const EditorSurface = memo(
  forwardRef<HTMLDivElement>(function EditorSurface(_, ref) {
    return (
      <div
        ref={ref}
        contentEditable
        role="textbox"
        aria-multiline="true"
        spellCheck={false}
        suppressContentEditableWarning
        className="tf-editor h-full min-h-[4.5rem] w-full overflow-y-auto bg-transparent pt-1.5 text-[15px] leading-6 text-zinc-100 outline-none"
      />
    );
  }),
);

function svg(inner: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const ICONS = {
  skill: svg(
    '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',
  ),
  image: svg(
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  ),
  video: svg(
    '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  ),
  audio: svg(
    '<path d="M2 10v3"/><path d="M6 6v11"/><path d="M10 3v18"/><path d="M14 8v7"/><path d="M18 5v13"/><path d="M22 10v3"/>',
  ),
  document: svg(
    '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  ),
};

export function iconForKind(kind: AttachmentKind) {
  if (kind === "image") return ICONS.image;
  if (kind === "video") return ICONS.video;
  if (kind === "audio") return ICONS.audio;
  return ICONS.document;
}

function defaultMentionIcon(item: MessageAttachment) {
  return iconForKind(item.kind);
}

/** 悬浮预览卡片的最大宽度：280px 内容 + 两侧各 6px 内边距，用来把预览夹在输入框内。 */
const PREVIEW_MAX_WIDTH = 292;

function createChip(options: {
  chip: "skill" | "mention";
  className: string;
  icon: string;
  label: string;
  data: Record<string, string>;
  extraClass?: string;
}) {
  const chip = document.createElement("span");
  chip.className = `tf-chip ${options.className}${options.extraClass ? ` ${options.extraClass}` : ""}`;
  chip.contentEditable = "false";
  chip.dataset.chip = options.chip;
  for (const [key, value] of Object.entries(options.data)) {
    chip.setAttribute(`data-${key}`, value);
  }
  const icon = document.createElement("span");
  icon.className = "tf-chip-icon";
  icon.innerHTML = options.icon;
  const label = document.createElement("span");
  label.className = "tf-chip-label";
  label.textContent = options.label;
  const remove = document.createElement("span");
  remove.className = "tf-chip-x";
  remove.dataset.remove = "true";
  remove.setAttribute("role", "button");
  remove.setAttribute("aria-label", "移除");
  remove.textContent = "×";
  chip.append(icon, label, remove);
  return chip;
}

function asChip(node: Node | null) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as HTMLElement;
  return element.dataset.chip ? element : null;
}

function isSpacer(node: Node | null) {
  return Boolean(node && node.nodeType === Node.TEXT_NODE && !(node.textContent || "").replace(/\u200B/g, ""));
}

function siblingChip(from: Node, direction: "previous" | "next") {
  let sibling = direction === "previous" ? from.previousSibling : from.nextSibling;
  while (sibling) {
    const chip = asChip(sibling);
    if (chip) return chip;
    if (isSpacer(sibling)) {
      sibling = direction === "previous" ? sibling.previousSibling : sibling.nextSibling;
      continue;
    }
    return null;
  }
  return null;
}

function adjacentChip(root: HTMLElement, direction: "backward" | "forward") {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || !selection.anchorNode || !root.contains(selection.anchorNode)) return null;
  const node = selection.anchorNode;
  const offset = selection.anchorOffset;
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent || "";
    if (direction === "backward") {
      if (text.slice(0, offset).replace(/\u200B/g, "")) return null;
      return siblingChip(node, "previous");
    }
    if (text.slice(offset).replace(/\u200B/g, "")) return null;
    return siblingChip(node, "next");
  }
  if (node === root) {
    const child = root.childNodes[direction === "backward" ? offset - 1 : offset] || null;
    return asChip(child) || (child ? siblingChip(child, direction === "backward" ? "previous" : "next") : null);
  }
  return null;
}

function placeCaret(node: Node, offset: number) {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const max = node.nodeType === Node.TEXT_NODE ? (node.textContent || "").length : node.childNodes.length;
  range.setStart(node, Math.min(offset, max));
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function discardChip(chip: HTMLElement, root: HTMLElement, onRemoveMention?: (id: string) => void) {
  const mentionId = chip.dataset.chip === "mention" ? chip.dataset.id : "";
  removeChip(chip, root);
  if (mentionId) onRemoveMention?.(mentionId);
}

function removeChip(chip: HTMLElement, root: HTMLElement) {
  const next = chip.nextSibling;
  const previous = chip.previousSibling;
  chip.remove();
  const anchor = isSpacer(next) ? next : isSpacer(previous) ? previous : next || previous;
  if (anchor) placeCaret(anchor, anchor.nodeType === Node.TEXT_NODE ? (anchor.textContent || "").length : 0);
  else {
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
}

function serialize(root: HTMLElement) {
  let out = "";
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += (node.textContent || "").replace(/\u200B/g, "");
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    if (element.dataset.chip === "skill" && element.dataset.name) {
      if (out && !/\s$/.test(out)) out += " ";
      out += `/${element.dataset.name}`;
      return;
    }
    if (element.dataset.chip === "mention" && element.dataset.label) {
      if (out && !/\s$/.test(out)) out += " ";
      out += `@${element.dataset.label}`;
      return;
    }
    if (element.tagName === "BR") {
      out += "\n";
      return;
    }
    const block = element.tagName === "DIV" || element.tagName === "P";
    if (block && out && !out.endsWith("\n")) out += "\n";
    element.childNodes.forEach(walk);
  };
  root.childNodes.forEach(walk);
  return out.replace(/\u00A0/g, " ");
}

function visuallyEmpty(root: HTMLElement) {
  return !root.querySelector("[data-chip]") && !serialize(root).trim();
}

function caretRect() {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return null;
  const range = selection.getRangeAt(0).cloneRange();
  range.collapse(true);
  const rect = range.getClientRects()[0] || range.getBoundingClientRect();
  if (!rect || (!rect.width && !rect.height && !rect.top)) return null;
  return { top: rect.top, left: rect.left, bottom: rect.bottom || rect.top + 20 };
}

function readTrigger(root: HTMLElement): CaretTrigger | null {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || selection.anchorNode?.nodeType !== Node.TEXT_NODE) return null;
  if (!root.contains(selection.anchorNode)) return null;
  const before = (selection.anchorNode.textContent || "").slice(0, selection.anchorOffset).replace(/\u200B/g, "");
  const skill = before.match(/(?:^|\s)\/([a-z0-9-]*)$/);
  const mention = before.match(/(?:^|\s)@([^\s@]*)$/);
  if (!skill && !mention) return null;
  const fallback = root.getBoundingClientRect();
  return {
    kind: skill ? "skill" : "mention",
    query: skill?.[1] ?? mention?.[1] ?? "",
    rect: caretRect() || { top: fallback.top, left: fallback.left, bottom: fallback.bottom },
  };
}

function consumeTrigger(root: HTMLElement, char: "/" | "@") {
  const selection = window.getSelection();
  if (!selection?.isCollapsed || selection.anchorNode?.nodeType !== Node.TEXT_NODE) return;
  if (!root.contains(selection.anchorNode)) return;
  const node = selection.anchorNode as Text;
  const offset = selection.anchorOffset;
  const raw = node.data.slice(0, offset);
  const stripped = raw.replace(/\u200B/g, "");
  const pattern = char === "/" ? /(?:^|\s)\/[a-z0-9-]*$/ : /(?:^|\s)@[^\s@]*$/;
  if (!pattern.test(stripped)) return;
  const rawIndex = raw.lastIndexOf(char);
  if (rawIndex < 0) return;
  node.deleteData(rawIndex, offset - rawIndex);
  placeCaret(node, rawIndex);
}

function insertChip(root: HTMLElement, chip: HTMLElement) {
  const selection = window.getSelection();
  const spacer = document.createTextNode("\u200B");
  const fragment = document.createDocumentFragment();
  fragment.append(chip, spacer);
  if (!selection?.rangeCount || !selection.anchorNode || !root.contains(selection.anchorNode)) {
    root.append(fragment);
  } else {
    const range = selection.getRangeAt(0);
    range.deleteContents();
    range.insertNode(fragment);
  }
  placeCaret(spacer, 1);
}

function focusEditor(root: HTMLElement, saved: Range | null) {
  root.focus();
  const selection = window.getSelection();
  if (!selection) return;
  if (saved) {
    try {
      if (root.contains(saved.startContainer)) {
        selection.removeAllRanges();
        selection.addRange(saved);
        return;
      }
    } catch {
      // 旧选区已经失效时，把光标放到末尾。
    }
  }
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function appendText(root: HTMLElement, text: string) {
  const lines = text.split("\n");
  lines.forEach((line, index) => {
    if (index > 0) root.append(document.createElement("br"));
    if (line) root.append(document.createTextNode(line));
  });
}

export const AgentEditor = forwardRef<AgentEditorHandle, AgentEditorProps>(function AgentEditor(
  {
    initialText,
    placeholder,
    skills,
    attachments,
    onChange,
    onTrigger,
    onPasteFiles,
    onSubmit,
    onKeyDown,
    onRemoveMention,
    resolveMentionLabel,
    renderMentionIcon,
    renderMentionPreview,
    mentionChipClass,
  },
  ref,
) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const savedRange = useRef<Range | null>(null);
  const previewId = useRef<string | null>(null);
  const propsRef = useRef({ onChange, onTrigger, onPasteFiles, onSubmit, onKeyDown, onRemoveMention });
  const skillsRef = useRef(skills);
  const attachmentsRef = useRef(attachments);
  const mentionRef = useRef<{
    label: (items: MessageAttachment[], id: string) => string;
    icon: (item: MessageAttachment) => string;
    preview?: (item: MessageAttachment) => string | null;
    chipClass?: string;
  }>({
    label: resolveMentionLabel ?? mentionLabelFor,
    icon: renderMentionIcon ?? defaultMentionIcon,
    preview: renderMentionPreview,
    chipClass: mentionChipClass,
  });
  const seeded = useRef(false);
  const [empty, setEmpty] = useState(!initialText.trim());
  const [preview, setPreview] = useState<{ html: string; top: number; left: number } | null>(null);
  propsRef.current = { onChange, onTrigger, onPasteFiles, onSubmit, onKeyDown, onRemoveMention };
  skillsRef.current = skills;
  attachmentsRef.current = attachments;
  mentionRef.current = {
    label: resolveMentionLabel ?? mentionLabelFor,
    icon: renderMentionIcon ?? defaultMentionIcon,
    preview: renderMentionPreview,
    chipClass: mentionChipClass,
  };

  const emit = useCallback(() => {
    const root = surfaceRef.current;
    if (!root) return;
    if (visuallyEmpty(root)) root.replaceChildren();
    const text = serialize(root);
    setEmpty(!text.trim() && !root.querySelector("[data-chip]"));
    propsRef.current.onChange(text);
    propsRef.current.onTrigger?.(readTrigger(root));
  }, []);

  const remember = useCallback(() => {
    const root = surfaceRef.current;
    const selection = window.getSelection();
    if (!root || !selection?.rangeCount || !selection.anchorNode || !root.contains(selection.anchorNode)) return;
    savedRange.current = selection.getRangeAt(0).cloneRange();
  }, []);

  const insertSkill = useCallback(
    (name: string, title: string) => {
      const root = surfaceRef.current;
      if (!root) return;
      focusEditor(root, savedRange.current);
      consumeTrigger(root, "/");
      insertChip(
        root,
        createChip({
          chip: "skill",
          className: "tf-chip-skill",
          icon: ICONS.skill,
          label: title || name,
          data: { name },
        }),
      );
      emit();
      remember();
    },
    [emit, remember],
  );

  const insertMentions = useCallback(
    (items: MentionInsert[]) => {
      const root = surfaceRef.current;
      if (!root || items.length === 0) return;
      focusEditor(root, savedRange.current);
      consumeTrigger(root, "@");
      for (const item of items) {
        const source = attachmentsRef.current.find((entry) => entry.id === item.id);
        insertChip(
          root,
          createChip({
            chip: "mention",
            className: "tf-chip-mention",
            icon: mentionRef.current.icon(
              source ?? { id: item.id, kind: item.kind, name: item.label, mime: "", dataUrl: "" },
            ),
            label: item.label,
            data: { id: item.id, label: item.label, kind: item.kind },
            extraClass: mentionRef.current.chipClass,
          }),
        );
      }
      emit();
      remember();
    },
    [emit, remember],
  );

  useImperativeHandle(
    ref,
    () => ({
      appendPrompt: (text) => {
        const root = surfaceRef.current;
        if (!root) return;
        appendText(root, (root.textContent ? " " : "") + text);
        savedRange.current = null;
        focusEditor(root, null);
        emit();
      },
      insertSkill,
      insertMention: (item) => insertMentions([item]),
      insertMentions,
      consumeTrigger: (char) => {
        const root = surfaceRef.current;
        if (!root) return;
        focusEditor(root, savedRange.current);
        consumeTrigger(root, char);
        emit();
      },
      serialize: () => (surfaceRef.current ? serialize(surfaceRef.current) : ""),
      clear: () => {
        surfaceRef.current?.replaceChildren();
        setEmpty(true);
        propsRef.current.onChange("");
        propsRef.current.onTrigger?.(null);
      },
      focus: () => {
        const root = surfaceRef.current;
        if (!root) return;
        focusEditor(root, savedRange.current);
      },
    }),
    [emit, insertMentions, insertSkill],
  );

  useLayoutEffect(() => {
    const root = surfaceRef.current;
    if (!root || seeded.current) return;
    seeded.current = true;
    if (!initialText) return;
    const tokens = tokenizeComposerText(initialText);
    for (const token of tokens) {
      if (token.type === "text") {
        appendText(root, token.text);
        continue;
      }
      if (token.type === "skill") {
        const title = skillsRef.current.find((item) => item.name === token.name)?.title || token.name;
        root.append(
          createChip({
            chip: "skill",
            className: "tf-chip-skill",
            icon: ICONS.skill,
            label: title,
            data: { name: token.name },
          }),
          document.createTextNode("\u200B"),
        );
        continue;
      }
      const match = attachmentsRef.current.find(
        (item) => mentionRef.current.label(attachmentsRef.current, item.id) === token.label,
      );
      if (!match) {
        appendText(root, `@${token.label}`);
        continue;
      }
      const label = mentionRef.current.label(attachmentsRef.current, match.id);
      root.append(
        createChip({
          chip: "mention",
          className: "tf-chip-mention",
          icon: mentionRef.current.icon(match),
          label,
          data: { id: match.id, label, kind: match.kind },
          extraClass: mentionRef.current.chipClass,
        }),
        document.createTextNode("\u200B"),
      );
    }
  }, [initialText]);

  useEffect(() => {
    const root = surfaceRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>('[data-chip="skill"]').forEach((chip) => {
      const name = chip.dataset.name || "";
      const title = skills.find((item) => item.name === name)?.title || name;
      const label = chip.querySelector(".tf-chip-label");
      if (label && label.textContent !== title) label.textContent = title;
    });
  }, [skills]);

  useEffect(() => {
    const root = surfaceRef.current;
    if (!root) return;
    let changed = false;
    root.querySelectorAll<HTMLElement>('[data-chip="mention"]').forEach((chip) => {
      const id = chip.dataset.id || "";
      const item = attachments.find((entry) => entry.id === id);
      if (!item) {
        chip.remove();
        changed = true;
        return;
      }
      const label = mentionRef.current.label(attachments, id);
      const labelNode = chip.querySelector(".tf-chip-label");
      if (label && labelNode && labelNode.textContent !== label) {
        labelNode.textContent = label;
        chip.dataset.label = label;
        changed = true;
      }
      if (chip.dataset.kind !== item.kind) {
        chip.dataset.kind = item.kind;
        const icon = chip.querySelector(".tf-chip-icon");
        if (icon) icon.innerHTML = mentionRef.current.icon(item);
        changed = true;
      }
    });
    if (changed) emit();
  }, [attachments, emit]);

  useEffect(() => {
    const root = surfaceRef.current;
    if (!root) return;

    const onInput = () => emit();
    const onSelectionChange = () => remember();
    const clearPreview = () => {
      if (previewId.current == null) return;
      previewId.current = null;
      setPreview(null);
    };
    const chipUnder = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return null;
      const chip = target.closest('[data-chip="mention"]');
      return chip instanceof HTMLElement && root.contains(chip) ? chip : null;
    };
    const onPreviewOver = (event: MouseEvent) => {
      const render = mentionRef.current.preview;
      if (!render) return;
      const chip = chipUnder(event);
      if (!chip) return;
      const id = chip.dataset.id || "";
      if (previewId.current === id) return;
      const item = attachmentsRef.current.find((entry) => entry.id === id);
      const html = item ? render(item) : null;
      if (!html) return;
      const base = wrapperRef.current?.getBoundingClientRect();
      const rect = chip.getBoundingClientRect();
      const left = Math.max(0, Math.min(rect.left - (base?.left ?? 0), (base?.width ?? 0) - PREVIEW_MAX_WIDTH));
      previewId.current = id;
      setPreview({ html, top: rect.top - (base?.top ?? 0) - 8, left });
    };
    const onPreviewOut = (event: MouseEvent) => {
      const id = previewId.current;
      if (id == null) return;
      const related = event.relatedTarget;
      const stillInside = related instanceof Element && related.closest('[data-chip="mention"]')?.getAttribute("data-id") === id;
      if (stillInside) return;
      clearPreview();
    };
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const remove = target.closest("[data-remove]");
      if (!remove || !root.contains(remove)) return;
      event.preventDefault();
      const chip = remove.closest("[data-chip]");
      if (!(chip instanceof HTMLElement)) return;
      clearPreview();
      discardChip(chip, root, propsRef.current.onRemoveMention);
      emit();
    };
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length > 0) {
        if (!propsRef.current.onPasteFiles) return;
        event.preventDefault();
        propsRef.current.onPasteFiles(files);
        return;
      }
      const text = event.clipboardData?.getData("text/plain");
      if (text == null) return;
      event.preventDefault();
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      range.deleteContents();
      const lines = text.replace(/\r\n/g, "\n").split("\n");
      const fragment = document.createDocumentFragment();
      let last: Node | null = null;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index];
        if (index > 0) {
          const br = document.createElement("br");
          fragment.append(br);
          last = br;
        }
        if (line) {
          const textNode = document.createTextNode(line);
          fragment.append(textNode);
          last = textNode;
        }
      }
      range.insertNode(fragment);
      if (last) placeCaret(last, last.nodeType === Node.TEXT_NODE ? (last.textContent || "").length : 0);
      emit();
    };
    const onKey = (event: KeyboardEvent) => {
      propsRef.current.onKeyDown?.(event);
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Backspace" && surfaceRef.current) {
        const chip = adjacentChip(surfaceRef.current, "backward");
        if (chip) {
          event.preventDefault();
          clearPreview();
          discardChip(chip, surfaceRef.current, propsRef.current.onRemoveMention);
          emit();
          return;
        }
      }
      if (event.key === "Delete" && surfaceRef.current) {
        const chip = adjacentChip(surfaceRef.current, "forward");
        if (chip) {
          event.preventDefault();
          clearPreview();
          discardChip(chip, surfaceRef.current, propsRef.current.onRemoveMention);
          emit();
          return;
        }
      }
      if (event.key === " " && surfaceRef.current) {
        const trigger = readTrigger(surfaceRef.current);
        if (trigger?.kind === "skill" && trigger.query) {
          const exact = skillsRef.current.find((item) => item.name === trigger.query);
          if (exact) {
            event.preventDefault();
            insertSkill(exact.name, exact.title || exact.name);
            return;
          }
        }
        if (trigger?.kind === "mention" && trigger.query) {
          const matches = attachmentsRef.current.filter((item) => {
            const label = mentionRef.current.label(attachmentsRef.current, item.id);
            return label === trigger.query || item.name === trigger.query;
          });
          if (matches.length === 1) {
            event.preventDefault();
            const item = matches[0];
            insertMentions([
              {
                id: item.id,
                label: mentionRef.current.label(attachmentsRef.current, item.id),
                kind: item.kind,
              },
            ]);
          }
        }
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        propsRef.current.onSubmit();
      }
    };

    root.addEventListener("input", onInput);
    root.addEventListener("mousedown", onMouseDown);
    root.addEventListener("mouseover", onPreviewOver);
    root.addEventListener("mouseout", onPreviewOut);
    root.addEventListener("mouseleave", clearPreview);
    root.addEventListener("paste", onPaste);
    root.addEventListener("keydown", onKey);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      root.removeEventListener("input", onInput);
      root.removeEventListener("mousedown", onMouseDown);
      root.removeEventListener("mouseover", onPreviewOver);
      root.removeEventListener("mouseout", onPreviewOut);
      root.removeEventListener("mouseleave", clearPreview);
      root.removeEventListener("paste", onPaste);
      root.removeEventListener("keydown", onKey);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [emit, insertMentions, insertSkill, remember]);

  return (
    <div ref={wrapperRef} className="relative min-h-[4.5rem] flex-1 self-stretch">
      {empty ? (
        <span className="pointer-events-none absolute inset-x-0 top-1.5 line-clamp-2 text-[15px] leading-6 text-zinc-500">
          {placeholder}
        </span>
      ) : null}
      <EditorSurface ref={surfaceRef} />
      {preview ? (
        <div
          className="pointer-events-none absolute z-30 -translate-y-full rounded-xl border border-white/15 bg-[#0d0d0d] p-1.5 shadow-[0_18px_44px_rgba(0,0,0,0.7)]"
          style={{ top: preview.top, left: preview.left }}
          dangerouslySetInnerHTML={{ __html: preview.html }}
        />
      ) : null}
    </div>
  );
});
