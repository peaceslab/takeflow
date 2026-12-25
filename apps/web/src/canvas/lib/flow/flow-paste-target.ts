const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const DIRECT_EDITABLE_CHILD_SELECTOR = [
  ":scope > input",
  ":scope > textarea",
  ":scope > select",
  ':scope > [contenteditable]:not([contenteditable="false"])',
  ":scope > .tiptap",
  ":scope > .ProseMirror",
].join(", ");

export function isFlowEditableTarget(target: EventTarget | null): boolean {
  const el = resolveHtmlElement(target);
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function" && el.closest(EDITABLE_SELECTOR)) {
    return true;
  }
  // Tiptap EditorContent 外层不可编辑，真正的编辑器是直接子节点。
  if (typeof el.querySelector === "function" && el.querySelector(DIRECT_EDITABLE_CHILD_SELECTOR)) {
    return true;
  }
  const tag = el.tagName?.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

function resolveHtmlElement(target: EventTarget | null): HTMLElement | null {
  if (!target) return null;
  if (typeof HTMLElement !== "undefined" && target instanceof HTMLElement) {
    return target;
  }
  const node = target as Partial<HTMLElement> & { parentElement?: HTMLElement | null };
  if (typeof node.closest === "function" || typeof node.tagName === "string") {
    return node as HTMLElement;
  }
  return node.parentElement ?? null;
}
