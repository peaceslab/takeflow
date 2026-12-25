/**
 * React Flow 画布 Delete/Backspace：业务全屏弹窗打开时必须禁用，
 * 避免与弹窗内快捷键（如导演删模型）抢同一按键。
 */

export const FLOW_CANVAS_DELETE_KEY_CODES = ["Backspace", "Delete"] as const;

/** 提示词编辑器根节点。选中节点后 Edge 会把焦点送进这里，Chrome 不会。 */
export const FLOW_PROMPT_EDITOR_ATTR = "data-flow-prompt-editor";

/** 用户点击、Tab，或代码主动 focus 之后打在编辑器根上，避免被当成 Edge 自动聚焦。 */
export const FLOW_PROMPT_EDITOR_ARMED_ATTR = "data-flow-prompt-armed";

export function armFlowPromptEditor(from: EventTarget | null | undefined): void {
  if (!(from instanceof Element)) return;
  const root = from.closest(`[${FLOW_PROMPT_EDITOR_ATTR}]`);
  root?.setAttribute(FLOW_PROMPT_EDITOR_ARMED_ATTR, "");
}

export function disarmFlowPromptEditor(from: EventTarget | null | undefined): void {
  if (!(from instanceof Element)) return;
  const root = from.closest(`[${FLOW_PROMPT_EDITOR_ATTR}]`);
  root?.removeAttribute(FLOW_PROMPT_EDITOR_ARMED_ATTR);
}

export function isFlowPromptEditorDomArmed(target: EventTarget | null | undefined): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest(`[${FLOW_PROMPT_EDITOR_ARMED_ATTR}]`);
}

/**
 * Delete / Backspace，兼容 Edge 旧内核的 `key === "Del"`，
 * 以及 key 为 Process / Unidentified 时仍带 Delete/Backspace 的 code 或 keyCode。
 */
export function isFlowCanvasDeleteKey(event: {
  key?: string;
  code?: string;
  keyCode?: number;
}): boolean {
  if (event.key === "Delete" || event.key === "Del" || event.key === "Backspace") {
    return true;
  }
  if (event.code === "Delete" || event.code === "Backspace") return true;
  const keyUnreliable =
    event.key == null ||
    event.key === "" ||
    event.key === "Unidentified" ||
    event.key === "Process";
  return keyUnreliable && (event.keyCode === 46 || event.keyCode === 8);
}

/**
 * 焦点在提示词里，但用户这次并没有点进提示词（也没有用 Tab 进去）。
 * Edge 在节点选中、编辑器刚挂载时会自动把焦点放进来，Delete 因此删不掉节点。
 */
export function shouldReclaimCanvasDeleteFromPrompt(args: {
  promptEditorArmed: boolean;
  focusInsidePromptEditor: boolean;
}): boolean {
  return args.focusInsidePromptEditor && !args.promptEditorArmed;
}

/**
 * 返回传给 React Flow 的 `deleteKeyCode`。
 * 画笔/裁剪模式时返回 null（禁用节点删除）。
 */
export function resolveFlowCanvasDeleteKeyCode(args: {
  hasAnyNodeInDrawingOrCropMode: boolean;
}): string[] | null {
  if (args.hasAnyNodeInDrawingOrCropMode) {
    return null;
  }
  return [...FLOW_CANVAS_DELETE_KEY_CODES];
}
