"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export const AGENT_PANEL_DEFAULT_WIDTH = 400;
export const AGENT_PANEL_MIN_WIDTH = 400;
export const AGENT_PANEL_MAX_WIDTH = 720;
/** 拖宽面板时，画布左侧至少保留的可见宽度 */
const AGENT_PANEL_CANVAS_RESERVE = 360;
/** 浮动面板与视口上、右、下边缘的距离 */
export const AGENT_PANEL_EDGE_GAP = 8;
const WIDTH_STORAGE_KEY = "takeflow:agent-panel-width:v2";
const MODE_STORAGE_KEY = "takeflow:agent-panel-mode:v1";

/** sidebar：贴右侧全高；popup：右下角弹窗，不占顶栏 */
export type AgentPanelMode = "sidebar" | "popup";

export function clampAgentPanelWidth(
  raw: number,
  viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1280,
) {
  const max = Math.min(
    AGENT_PANEL_MAX_WIDTH,
    Math.max(AGENT_PANEL_MIN_WIDTH, viewportWidth - AGENT_PANEL_CANVAS_RESERVE),
  );
  return Math.min(max, Math.max(AGENT_PANEL_MIN_WIDTH, Math.round(raw)));
}

function loadPanelMode(): AgentPanelMode {
  if (typeof window === "undefined") return "sidebar";
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === "popup" ? "popup" : "sidebar";
  } catch {
    return "sidebar";
  }
}

function persistPanelMode(mode: AgentPanelMode) {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    /* ignore */
  }
}

function loadPanelWidth(): number {
  if (typeof window === "undefined") return AGENT_PANEL_DEFAULT_WIDTH;
  try {
    const raw = localStorage.getItem(WIDTH_STORAGE_KEY);
    if (!raw) return AGENT_PANEL_DEFAULT_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return AGENT_PANEL_DEFAULT_WIDTH;
    return clampAgentPanelWidth(parsed);
  } catch {
    return AGENT_PANEL_DEFAULT_WIDTH;
  }
}

export function persistAgentPanelWidth(width: number) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(WIDTH_STORAGE_KEY, String(Math.round(width)));
  } catch {
    /* ignore */
  }
}

interface AgentPanelContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  projectId: string | null;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;
  showAgentEntry: boolean;
  /** ACL unlocked — click opens panel; otherwise entry shows「即将开放」 */
  canOpenAgent: boolean;
  canCreateRun: boolean;
  /** 当前面板宽度（含 localStorage 记忆；关闭时仍保留） */
  panelWidth: number;
  setPanelWidth: (width: number | ((prev: number) => number)) => void;
  panelMode: AgentPanelMode;
  setPanelMode: (mode: AgentPanelMode) => void;
  /** 正在拖动面板边缘调整宽度；期间跟随它定位的元素应关掉过渡 */
  resizing: boolean;
  setResizing: (resizing: boolean) => void;
  /**
   * 侧栏模式展开时，画布右上角工具栏应额外右偏移的像素（= panelWidth + 边距）。
   * 关闭或弹窗模式时为 0。
   */
  topBarRightInset: number;
}

const AgentPanelContext = createContext<AgentPanelContextValue | null>(null);

export function AgentPanelProvider({
  children,
  projectId,
  isReadOnly: _isReadOnly = false,
}: {
  children: ReactNode;
  projectId?: string | null;
  isReadOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [panelWidth, setPanelWidthState] = useState(loadPanelWidth);
  const [panelMode, setPanelModeState] = useState(loadPanelMode);
  const [resizing, setResizing] = useState(false);
  const canvasAccess = {
    showEntry: true,
    canOpenAgent: true,
    canCreateRun: true,
  };

  const setPanelWidth = useCallback(
    (width: number | ((prev: number) => number)) => {
      setPanelWidthState((prev) => {
        const next = typeof width === "function" ? width(prev) : width;
        return clampAgentPanelWidth(next);
      });
    },
    [],
  );

  const setPanelMode = useCallback((mode: AgentPanelMode) => {
    setPanelModeState(mode);
    persistPanelMode(mode);
  }, []);

  const toggle = useCallback(() => setOpen((v) => !v), []);

  const topBarRightInset =
    open && panelMode === "sidebar" ? clampAgentPanelWidth(panelWidth) + AGENT_PANEL_EDGE_GAP : 0;

  const value = useMemo(
    () => ({
      open,
      setOpen,
      toggle,
      projectId: projectId ?? null,
      settingsOpen,
      setSettingsOpen,
      activeConversationId,
      setActiveConversationId,
      showAgentEntry: canvasAccess.showEntry,
      canOpenAgent: canvasAccess.canOpenAgent,
      canCreateRun: canvasAccess.canCreateRun,
      panelWidth,
      setPanelWidth,
      panelMode,
      setPanelMode,
      resizing,
      setResizing,
      topBarRightInset,
    }),
    [
      open,
      toggle,
      projectId,
      settingsOpen,
      activeConversationId,
      canvasAccess.showEntry,
      canvasAccess.canOpenAgent,
      canvasAccess.canCreateRun,
      panelWidth,
      setPanelWidth,
      panelMode,
      setPanelMode,
      resizing,
      topBarRightInset,
    ],
  );

  return (
    <AgentPanelContext.Provider value={value}>{children}</AgentPanelContext.Provider>
  );
}

export function useAgentPanel() {
  const ctx = useContext(AgentPanelContext);
  if (!ctx) {
    throw new Error("useAgentPanel must be used within AgentPanelProvider");
  }
  return ctx;
}

/** Safe for shared toolbars that may render outside the Agent panel tree. */
export function useOptionalAgentPanel() {
  return useContext(AgentPanelContext);
}
