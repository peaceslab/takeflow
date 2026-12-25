/** Flow 画布节点工具栏（NodeToolbar / TextNodeRichTextToolbar）共享视觉样式 */

export const FLOW_NODE_TOOLBAR_SHELL_CLASS =
  "flex w-max min-w-max flex-nowrap items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.08] bg-[#1c1c1e]/96 px-2 py-1.5 shadow-[0_14px_36px_rgba(0,0,0,0.48)] backdrop-blur-xl";

export const FLOW_NODE_TOOLBAR_COLOR_SHELL_CLASS =
  "flex w-max items-center gap-2.5 rounded-full border border-white/[0.08] bg-[#1c1c1e]/96 px-3.5 py-2 shadow-[0_10px_26px_rgba(0,0,0,0.4)] backdrop-blur-xl";

/** 水平居中由 resolveCanvasNodeFollowStyle 的 transform 负责，避免和反向缩放互相覆盖。 */
export const FLOW_NODE_TOOLBAR_POSITION_CLASS =
  "nodrag nopan nowheel prevent-zoom absolute left-1/2 z-10 bottom-full mb-10";

export const FLOW_NODE_TOOLBAR_TRANSITION_CLASS = "transition-all duration-150";

export const FLOW_NODE_TOOLBAR_VISIBLE_CLASS = "opacity-100 translate-y-0";

export const FLOW_NODE_TOOLBAR_HIDDEN_CLASS =
  "opacity-0 translate-y-1 pointer-events-none";

export const FLOW_NODE_TOOLBAR_BUTTON_BASE =
  "inline-flex shrink-0 items-center justify-center rounded-full text-xs font-medium transition-colors";

export const FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS =
  "size-9 text-white/78 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-white/78";

export const FLOW_NODE_TOOLBAR_TEXT_BUTTON_CLASS = FLOW_NODE_TOOLBAR_ICON_BUTTON_CLASS;

export const FLOW_NODE_TOOLBAR_ACTIVE_CLASS = "bg-white/[0.14] text-white";

export const FLOW_NODE_TOOLBAR_DIVIDER_CLASS = "h-4 w-px bg-white/12";

export const FLOW_NODE_TOOLBAR_ICON_CLASS = "size-[18px] shrink-0";

export const FLOW_NODE_TOOLBAR_TOOLTIP_CLASS =
  "border border-white/10 bg-[#1c1c1e] text-white shadow-lg";
