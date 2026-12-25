"use client";

import { useTranslations } from "next-intl";

import { memo, useState, useCallback, useRef, useEffect } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSimpleBezierPath,
  useReactFlow,
  useStore,
  type EdgeProps,
} from "@xyflow/react";
import { Scissors } from "lucide-react";
import { toDeleteElementsRequest } from "@canvas/lib/flow/flowStructuralCommands";
import { useFlowEdgesVisible } from "@canvas/components/flow/canvas/flowEdgesVisible";
import { cn } from "@canvas/lib/utils";

const HIDE_DELAY_MS = 200;
const SHOW_DELAY_MS = 500;
const EDGE_INTERACTION_WIDTH = 24;
/**
 * 分组内连线的层级等于子节点层级，会盖住默认的连线标签层。
 * 选中节点是 1000，这里再留出余量，让剪刀能接到点击。
 */
const SCISSORS_Z_INDEX = 10000;

function DeletableSimpleBezierEdgeInner(props: EdgeProps) {
  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    ...rest
  } = props;

  // 排除会透传到 DOM 的非标准属性，避免 React 警告（animated、sourceHandleId、pathOptions 等）
  const {
    animated: _a,
    selected,
    selectable: _sel,
    deletable: _d,
    data: _data,
    sourceHandleId: _sh,
    targetHandleId: _th,
    pathOptions: _po,
    ...baseEdgeRest
  } = rest as EdgeProps & {
    animated?: boolean;
    selected?: boolean;
    selectable?: boolean;
    deletable?: boolean;
    data?: unknown;
    sourceHandleId?: string | null;
    targetHandleId?: string | null;
    pathOptions?: unknown;
  };
  void _a;
  void _sel;
  void _d;
  void _data;
  void _sh;
  void _th;
  void _po;
  const edgesVisible = useFlowEdgesVisible();
  const connectedToSelection = useStore((state) => {
    const sourceNode = state.nodeLookup.get(props.source);
    const targetNode = state.nodeLookup.get(props.target);
    return Boolean(sourceNode?.selected || targetNode?.selected);
  });
  const revealed = edgesVisible || connectedToSelection;
  const showSpectrum = Boolean(selected || (!edgesVisible && connectedToSelection));
  const spectrumId = `edge-spectrum-${(id || "edge").replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  const t = useTranslations("flow");
  const { deleteElements, screenToFlowPosition } = useReactFlow();
  const [isHovered, setIsHovered] = useState(false);
  const [showScissors, setShowScissors] = useState(false);
  const [scissorsOpacity, setScissorsOpacity] = useState(0);
  const scissorsRef = useRef<HTMLDivElement | null>(null);
  const lastMouseScreen = useRef<{ x: number; y: number } | null>(null);
  const rafId = useRef<number | null>(null);
  const showTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [path, labelX, labelY] = getSimpleBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const handleMouseEnter = useCallback(
    (e: React.MouseEvent<SVGGElement>) => {
      setIsHovered(true);
      // 记录当前鼠标位置（即使用户不移动，也能在延迟结束时把剪刀放到这里）
      lastMouseScreen.current = { x: e.clientX, y: e.clientY };

      // 清理隐藏定时器，避免刚离开又马上进入导致闪烁
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
      // 进入时先清理之前的显示延时
      if (showTimeoutRef.current) {
        clearTimeout(showTimeoutRef.current);
        showTimeoutRef.current = null;
      }
      // 延迟显示剪刀
      showTimeoutRef.current = setTimeout(() => {
        setShowScissors(true);
        showTimeoutRef.current = null;
      }, SHOW_DELAY_MS);
    },
    [],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGGElement>) => {
      lastMouseScreen.current = { x: e.clientX, y: e.clientY };

      if (rafId.current == null) {
        rafId.current = requestAnimationFrame(() => {
          rafId.current = null;
          if (!scissorsRef.current || !lastMouseScreen.current) return;

          const flowPos = screenToFlowPosition(lastMouseScreen.current);
          scissorsRef.current.style.transform =
            `translate(-50%, -50%) translate(${flowPos.x}px, ${flowPos.y}px)`;
        });
      }
    },
    [screenToFlowPosition],
  );

  const handleMouseLeave = useCallback(() => {
    if (showTimeoutRef.current) {
      clearTimeout(showTimeoutRef.current);
      showTimeoutRef.current = null;
    }
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    // 不在这里立刻 setScissorsOpacity(0)，等延迟结束后再隐藏，避免沿边移动时短暂离开就闪没
    hideTimeoutRef.current = setTimeout(() => {
      setScissorsOpacity(0);
      setIsHovered(false);
      setShowScissors(false);
      hideTimeoutRef.current = null;
    }, HIDE_DELAY_MS);
  }, []);

  const handleScissorsEnter = useCallback(() => {
    // 当鼠标在剪刀上时也视为悬停在线上，保持图标显示
    setIsHovered(true);
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    if (showTimeoutRef.current) {
      clearTimeout(showTimeoutRef.current);
      showTimeoutRef.current = null;
    }
    setShowScissors(true);
    setScissorsOpacity(1);
  }, []);

  const handleDelete = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!id) return;
      void deleteElements(toDeleteElementsRequest({ edgeIds: [id] }));
      setIsHovered(false);
      setShowScissors(false);
      setScissorsOpacity(0);
    },
    [id, deleteElements],
  );

  const showLabel = isHovered && showScissors;

  // showLabel 从 false -> true 时，先用最后一次鼠标位置设置坐标，再显示（opacity）
  useEffect(() => {
    if (!showLabel) return;
    if (!scissorsRef.current || !lastMouseScreen.current) return;

    // 先设置位置（此时 opacity 还是 0，不可见）
    const flowPos = screenToFlowPosition(lastMouseScreen.current);
    scissorsRef.current.style.transform =
      `translate(-50%, -50%) translate(${flowPos.x}px, ${flowPos.y}px)`;

    // 用 requestAnimationFrame 确保 transform 先应用，再显示
    requestAnimationFrame(() => {
      setScissorsOpacity(1);
    });
  }, [showLabel, screenToFlowPosition]);

  return (
    <>
      <g
        className={cn(
          revealed && "flow-edge-revealed",
          isHovered && "react-flow__edge--hovered",
        )}
        onMouseEnter={handleMouseEnter}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        {/* 透明宽路径，稍微扩大 hover 区域，减少细微抖动导致的 leave 触发 */}
        <path
          d={path}
          fill="none"
          stroke="transparent"
          strokeWidth={EDGE_INTERACTION_WIDTH}
          style={{ pointerEvents: "stroke" }}
        />
        <BaseEdge
          path={path}
          labelX={labelX}
          labelY={labelY}
          {...baseEdgeRest}
        />
        {showSpectrum ? (
          <>
            <defs>
              <linearGradient
                id={spectrumId}
                gradientUnits="userSpaceOnUse"
                x1={sourceX}
                y1={sourceY}
                x2={targetX}
                y2={targetY}
              >
                <stop offset="0%" stopColor="#67e8f9" />
                <stop offset="28%" stopColor="#818cf8" />
                <stop offset="55%" stopColor="#e879f9" />
                <stop offset="78%" stopColor="#fb7185" />
                <stop offset="100%" stopColor="#fbbf24" />
              </linearGradient>
            </defs>
            <path
              d={path}
              fill="none"
              stroke={`url(#${spectrumId})`}
              strokeWidth={5}
              strokeLinecap="round"
              pathLength={100}
              className="flow-edge-spectrum-glow"
              style={{
                pointerEvents: "none",
                strokeDasharray: "16 84",
                animation: "flow-edge-spectrum 3.8s linear infinite",
              }}
            />
            <path
              d={path}
              fill="none"
              stroke={`url(#${spectrumId})`}
              strokeWidth={2.4}
              strokeLinecap="round"
              pathLength={100}
              className="flow-edge-spectrum"
              style={{
                pointerEvents: "none",
                strokeDasharray: "16 84",
                animation: "flow-edge-spectrum 3.8s linear infinite",
              }}
            />
          </>
        ) : null}
      </g>
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            ref={scissorsRef}
            role="button"
            tabIndex={0}
            aria-label={t("deleteEdge")}
            className="react-flow__edge-delete-scissors nodrag nopan"
            style={{
              position: "absolute",
              // 初始渲染时不设置具体坐标，由 useEffect / requestAnimationFrame 在需要显示时再写入 transform
              transform: "translate(-50%, -50%)",
              opacity: scissorsOpacity,
              transition: "opacity 0.15s ease-out",
              width: 28,
              height: 28,
              borderRadius: "50%",
              background: "var(--background)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              color: "var(--foreground)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              zIndex: SCISSORS_Z_INDEX,
              pointerEvents: scissorsOpacity > 0 ? "all" : "none",
              boxShadow: "0 1px 4px rgba(0,0,0,0.15)",
            }}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onMouseEnter={handleScissorsEnter}
            onMouseLeave={handleMouseLeave}
            onClick={handleDelete}
          >
            <Scissors size={14} strokeWidth={2.5} />
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export const DeletableSimpleBezierEdge = memo(DeletableSimpleBezierEdgeInner);
DeletableSimpleBezierEdge.displayName = "DeletableSimpleBezierEdge";
