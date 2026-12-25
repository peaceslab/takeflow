"use client";

import { useTranslations } from "next-intl";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { NodeBackgroundColorPicker } from "@canvas/components/flow/NodeBackgroundColorPicker";
import { NodeToolbarTagColors } from "@canvas/components/flow/NodeToolbarTagColors";
import {
  Bold,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  type LucideIcon,
} from "lucide-react";
import { useCanvasNodeFollowStyle } from "@canvas/hooks/flow/useCanvasNodeFollowStyle";
import { cn } from "@canvas/lib/utils";
import {
  FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
  FLOW_NODE_TOOLBAR_BUTTON_BASE,
  FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
  FLOW_NODE_TOOLBAR_POSITION_CLASS,
  FLOW_NODE_TOOLBAR_SHELL_CLASS,
} from "@canvas/lib/flow/flowNodeToolbarStyles";
import {
  resolveRichTextContent,
  isTextNodeContentEmpty,
  normalizeTextNodeRichTextDoc,
  type TextNodeRichTextDoc,
} from "@canvas/lib/flow/textNodeRichText";

/** TipTap throws if `view` is read before mount; never access `editor.view` bare. */
function getMountedEditorDom(editor: Editor | null | undefined): HTMLElement | null {
  if (!editor || editor.isDestroyed) return null;
  try {
    return editor.view.dom as HTMLElement;
  } catch {
    return null;
  }
}

export interface TextNodeRichTextSavePayload {
  result: string;
  richText: TextNodeRichTextDoc;
}

export interface TextNodeRichTextSaveOptions {
  fromEditBlur?: boolean;
}

export interface TextNodeRichTextEditorHandle {
  runToolbarCommand: (run: (editor: Editor) => void) => void;
  getEditor: () => Editor | null;
}

export interface TextNodeRichTextEditorProps {
  result: string;
  richText?: unknown;
  isEditing: boolean;
  readOnly?: boolean;
  selected?: boolean;
  placeholder?: string;
  className?: string;
  toolbarContainerRef?: RefObject<HTMLElement | null>;
  onEditorChange?: (editor: Editor | null) => void;
  onRequestEdit?: () => void;
  onSave?: (
    payload: TextNodeRichTextSavePayload,
    options?: TextNodeRichTextSaveOptions,
  ) => void;
  onCancelEdit?: () => void;
}

interface ToolbarButtonProps {
  active?: boolean;
  disabled?: boolean;
  title: string;
  onClick: () => void;
  children: ReactNode;
}

function ToolbarButton({
  active,
  disabled = false,
  title,
  onClick,
  children,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onMouseDown={(event) => {
        if (disabled) return;
        event.preventDefault();
      }}
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      className={cn(
        FLOW_NODE_TOOLBAR_BUTTON_BASE,
        FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
        active && FLOW_NODE_TOOLBAR_ACTIVE_CLASS,
        disabled && !active && "hover:bg-transparent hover:text-white/70",
      )}
    >
      {children}
    </button>
  );
}

type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

const HEADING_TOOLBAR_ITEMS: {
  level: HeadingLevel;
  icon: LucideIcon;
}[] = [
  { level: 1, icon: Heading1 },
  { level: 2, icon: Heading2 },
  { level: 3, icon: Heading3 },
  { level: 4, icon: Heading4 },
  { level: 5, icon: Heading5 },
  { level: 6, icon: Heading6 },
];

export interface TextNodeRichTextToolbarProps {
  editor: Editor | null;
  selected: boolean;
  readOnly?: boolean;
  backgroundColor?: string | null;
  toolbarRef?: RefObject<HTMLDivElement | null>;
  onRunCommand: (run: (editor: Editor) => void) => void;
  onBackgroundColorChange?: (value: string | null) => void;
}

/** 富文本格式工具栏：与 NodeToolbar 相同，absolute 定位在节点标题栏上方 */
export function TextNodeRichTextToolbar({
  editor,
  selected,
  readOnly = false,
  backgroundColor,
  toolbarRef,
  onRunCommand,
  onBackgroundColorChange,
}: TextNodeRichTextToolbarProps) {
  const t = useTranslations("flow");
  const followStyle = useCanvasNodeFollowStyle("bottom");
  const [toolbarVersion, setToolbarVersion] = useState(0);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const bump = () => setToolbarVersion((value) => value + 1);
    editor.on("selectionUpdate", bump);
    editor.on("transaction", bump);
    editor.on("update", bump);
    return () => {
      editor.off("selectionUpdate", bump);
      editor.off("transaction", bump);
      editor.off("update", bump);
    };
  }, [editor]);

  void toolbarVersion;

  const toolbarDisabled = !editor || editor.isDestroyed;

  if (!selected || readOnly) {
    return null;
  }

  return (
    <div
      ref={toolbarRef}
      className={cn(FLOW_NODE_TOOLBAR_POSITION_CLASS, toolbarDisabled && "opacity-60")}
      style={followStyle}
      aria-disabled={toolbarDisabled}
    >
      <div className="flex flex-col items-center gap-1.5">
      <div className={FLOW_NODE_TOOLBAR_SHELL_CLASS}>
      <NodeToolbarTagColors />
      {onBackgroundColorChange ? (
        <NodeBackgroundColorPicker
          value={backgroundColor}
          onChange={onBackgroundColorChange}
          triggerClassName={cn(
            FLOW_NODE_TOOLBAR_BUTTON_BASE,
            FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS,
          )}
        />
      ) : null}
      {HEADING_TOOLBAR_ITEMS.map(({ level, icon: Icon }) => (
        <ToolbarButton
          key={level}
          disabled={toolbarDisabled}
          title={t("editor.heading", { level })}
          active={editor?.isActive("heading", { level }) ?? false}
          onClick={() =>
            onRunCommand((ed) => {
              ed.chain().focus().setHeading({ level }).run();
            })
          }
        >
          <Icon className="size-[18px]" aria-hidden />
        </ToolbarButton>
      ))}
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.body")}
        active={editor?.isActive("paragraph") ?? false}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().setParagraph().run();
          })
        }
      >
        <Pilcrow className="size-[18px]" aria-hidden />
      </ToolbarButton>
      <span className="mx-0.5 h-4 w-px shrink-0 bg-white/15" aria-hidden />
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.bold")}
        active={editor?.isActive("bold") ?? false}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().toggleBold().run();
          })
        }
      >
        <Bold className="size-[18px]" aria-hidden />
      </ToolbarButton>
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.italic")}
        active={editor?.isActive("italic") ?? false}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().toggleItalic().run();
          })
        }
      >
        <Italic className="size-[18px]" aria-hidden />
      </ToolbarButton>
      <span className="mx-0.5 h-4 w-px shrink-0 bg-white/15" aria-hidden />
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.bullet")}
        active={editor?.isActive("bulletList") ?? false}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().toggleBulletList().run();
          })
        }
      >
        <List className="size-[18px]" aria-hidden />
      </ToolbarButton>
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.ordered")}
        active={editor?.isActive("orderedList") ?? false}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().toggleOrderedList().run();
          })
        }
      >
        <ListOrdered className="size-[18px]" aria-hidden />
      </ToolbarButton>
      <ToolbarButton
        disabled={toolbarDisabled}
        title={t("editor.rule")}
        onClick={() =>
          onRunCommand((ed) => {
            ed.chain().focus().setHorizontalRule().run();
          })
        }
      >
        <Minus className="size-[18px]" aria-hidden />
      </ToolbarButton>
      </div>
      </div>
    </div>
  );
}

export const TextNodeRichTextEditor = forwardRef<
  TextNodeRichTextEditorHandle,
  TextNodeRichTextEditorProps
>(function TextNodeRichTextEditor(
  {
    result,
    richText,
    isEditing,
    readOnly = false,
    selected = false,
    placeholder,
    className,
    toolbarContainerRef,
    onEditorChange,
    onRequestEdit,
    onSave,
    onCancelEdit,
  },
  ref,
) {
  const t = useTranslations("flow");
  const resolvedPlaceholder = placeholder ?? t("textNode.emptyOutput");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const editSnapshotRef = useRef<TextNodeRichTextDoc | null>(null);
  const tiptapEditorRef = useRef<Editor | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isEditingRef = useRef(isEditing);
  const readOnlyRef = useRef(readOnly);
  const onSaveRef = useRef(onSave);
  const onCancelEditRef = useRef(onCancelEdit);
  const onRequestEditRef = useRef(onRequestEdit);
  const pendingToolbarCommandRef = useRef<((editor: Editor) => void) | null>(null);
  const pendingFocusPosRef = useRef<number | null>(null);
  const [contentEmptyVersion, setContentEmptyVersion] = useState(0);
  const [hasVerticalOverflow, setHasVerticalOverflow] = useState(false);

  useEffect(() => {
    isEditingRef.current = isEditing;
    readOnlyRef.current = readOnly;
    onSaveRef.current = onSave;
    onCancelEditRef.current = onCancelEdit;
    onRequestEditRef.current = onRequestEdit;
  }, [isEditing, readOnly, onSave, onCancelEdit, onRequestEdit]);

  const initialContent = useMemo(
    () => resolveRichTextContent(result, richText),
    [result, richText],
  );

  const updateVerticalOverflow = useCallback(() => {
    const scrollEl = scrollContainerRef.current;
    const editorEl = getMountedEditorDom(tiptapEditorRef.current);
    if (!scrollEl || !editorEl) return;

    setHasVerticalOverflow(editorEl.scrollHeight > scrollEl.clientHeight + 1);
  }, []);

  const saveAndExit = useCallback(() => {
    const currentEditor = tiptapEditorRef.current;
    if (!currentEditor || currentEditor.isDestroyed) return;
    if (!isEditingRef.current || readOnlyRef.current) return;
    const normalizedRichText = normalizeTextNodeRichTextDoc(
      currentEditor.getJSON() as TextNodeRichTextDoc,
    );
    currentEditor.commands.setContent(normalizedRichText, { emitUpdate: false });

    onSaveRef.current?.(
      {
        result: currentEditor.getText(),
        richText: normalizedRichText,
      },
      { fromEditBlur: true },
    );
  }, []);

  const ensureEditorDocHasBlock = useCallback((currentEditor: Editor) => {
    if (currentEditor.isEmpty || currentEditor.state.doc.childCount === 0) {
      currentEditor.commands.setContent(
        { type: "doc", content: [{ type: "paragraph" }] },
        { emitUpdate: false },
      );
    }
  }, []);

  const executeToolbarCommand = useCallback(
    (currentEditor: Editor, run: (editor: Editor) => void) => {
      ensureEditorDocHasBlock(currentEditor);
      if (!currentEditor.isFocused) {
        currentEditor.chain().focus("end").run();
      }
      run(currentEditor);
      setContentEmptyVersion((value) => value + 1);
    },
    [ensureEditorDocHasBlock],
  );

  const runToolbarCommand = useCallback(
    (run: (editor: Editor) => void) => {
      const currentEditor = tiptapEditorRef.current;
      if (!currentEditor || currentEditor.isDestroyed || readOnlyRef.current) return;

      if (!isEditingRef.current) {
        pendingFocusPosRef.current = null;
        pendingToolbarCommandRef.current = run;
        onRequestEditRef.current?.();
        return;
      }

      executeToolbarCommand(currentEditor, run);
    },
    [executeToolbarCommand],
  );

  useImperativeHandle(
    ref,
    () => ({
      runToolbarCommand,
      getEditor: () => tiptapEditorRef.current,
    }),
    [runToolbarCommand],
  );

  const editor = useEditor({
    editable: isEditing && !readOnly,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        blockquote: false,
        codeBlock: false,
        strike: false,
        code: false,
        trailingNode: false,
      }),
    ],
    content: initialContent,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "min-h-full focus:outline-none",
      },
      handleKeyDown: (_view, event) => {
        if (!isEditingRef.current || readOnlyRef.current) return false;
        if (event.key === "Escape") {
          event.preventDefault();
          const snapshot = editSnapshotRef.current;
          const currentEditor = tiptapEditorRef.current;
          if (snapshot && currentEditor && !currentEditor.isDestroyed) {
            currentEditor.commands.setContent(snapshot, { emitUpdate: false });
          }
          onCancelEditRef.current?.();
          return true;
        }
        return false;
      },
    },
    onBlur: () => {
      if (!isEditingRef.current || readOnlyRef.current) return;
      window.setTimeout(() => {
        const active = document.activeElement;
        if (wrapperRef.current?.contains(active)) return;
        if (toolbarContainerRef?.current?.contains(active)) return;
        saveAndExit();
      }, 0);
    },
  });

  useEffect(() => {
    tiptapEditorRef.current = editor;
    onEditorChange?.(editor);
  }, [editor, onEditorChange]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const update = () => {
      setContentEmptyVersion((value) => value + 1);
      requestAnimationFrame(updateVerticalOverflow);
    };
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    editor.on("update", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
      editor.off("update", update);
    };
  }, [editor, updateVerticalOverflow]);

  useEffect(() => {
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;

    const resizeObserver = new ResizeObserver(() => {
      updateVerticalOverflow();
    });
    resizeObserver.observe(scrollEl);
    const editorDom = getMountedEditorDom(editor);
    if (editorDom) {
      resizeObserver.observe(editorDom);
    }

    updateVerticalOverflow();
    return () => resizeObserver.disconnect();
  }, [editor, selected, isEditing, updateVerticalOverflow]);

  void contentEmptyVersion;
  const showPlaceholder =
    editor && !editor.isDestroyed && (isEditing || selected)
      ? isTextNodeContentEmpty(editor.getText(), editor.getJSON())
      : isTextNodeContentEmpty(result, richText);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setEditable(isEditing && !readOnly);
  }, [editor, isEditing, readOnly]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isEditing) return;
    const content = resolveRichTextContent(result, richText);
    editor.commands.setContent(content, { emitUpdate: false });
    requestAnimationFrame(updateVerticalOverflow);
  }, [editor, result, richText, isEditing, updateVerticalOverflow]);

  useEffect(() => {
    requestAnimationFrame(updateVerticalOverflow);
  }, [selected, isEditing, updateVerticalOverflow]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || !isEditing || readOnly) return;
    editSnapshotRef.current = resolveRichTextContent(result, richText);
    queueMicrotask(() => {
      const pendingPos = pendingFocusPosRef.current;
      pendingFocusPosRef.current = null;

      if (typeof pendingPos === "number" && pendingPos >= 0) {
        editor.chain().focus(pendingPos).run();
      } else {
        editor.commands.focus("end");
      }

      const pending = pendingToolbarCommandRef.current;
      if (pending) {
        pendingToolbarCommandRef.current = null;
        executeToolbarCommand(editor, pending);
      }
    });
  }, [editor, isEditing, readOnly, result, richText, executeToolbarCommand]);

  return (
    <div
      ref={wrapperRef}
      className={cn(
        "text-node-rich-editor relative h-full min-h-0 w-full",
        isEditing
          ? "cursor-text nodrag nopan nowheel prevent-zoom"
          : "cursor-grab active:cursor-grabbing",
        !selected && !isEditing ? "pointer-events-none" : "",
        className,
      )}
      onDoubleClick={(event) => {
        if (readOnly || isEditing) return;
        event.stopPropagation();

        const currentEditor = tiptapEditorRef.current;
        if (currentEditor && !currentEditor.isDestroyed) {
          try {
            const coords = currentEditor.view.posAtCoords({
              left: event.clientX,
              top: event.clientY,
            });
            pendingFocusPosRef.current =
              coords && typeof coords.pos === "number" ? coords.pos : null;
          } catch {
            pendingFocusPosRef.current = null;
          }
        } else {
          pendingFocusPosRef.current = null;
        }

        onRequestEdit?.();
      }}
    >
      {showPlaceholder ? (
        <div className="text-node-rich-placeholder" aria-hidden>
          {resolvedPlaceholder}
        </div>
      ) : null}
      <div
        ref={scrollContainerRef}
        className={cn(
          "relative z-2 h-full min-h-0 w-full text-(--popover-foreground) prevent-zoom",
          (selected || isEditing) && hasVerticalOverflow
            ? "overflow-y-auto overscroll-contain"
            : "overflow-hidden overscroll-none",
          isEditing ? "caret-auto" : "caret-transparent",
        )}
      >
        <EditorContent editor={editor} className="h-full min-h-0 w-full" />
      </div>
    </div>
  );
});
