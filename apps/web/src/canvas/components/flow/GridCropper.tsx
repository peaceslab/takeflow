"use client";

import { useLayoutEffect, useEffect, useRef, useState, type PointerEvent } from "react";
import type { GridCropMode } from "./GridCropToolbar";
import { cn } from "@canvas/lib/utils";

interface GridCropperProps {
  imageUrl: string;
  mode: GridCropMode;
  selected: number[];
  disabled?: boolean;
  onSelectedChange: (selected: number[]) => void;
}

const GRID_LINE_COLOR = "rgba(255, 255, 255, 0.92)";
const SELECTED_FILL = "rgba(255, 255, 255, 0.18)";

function cellIndex(row: number, col: number, cols: number) {
  return row * cols + col;
}

function uniqueSorted(values: number[]) {
  return [...new Set(values)].toSorted((a, b) => a - b);
}

function rectCells(
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number,
  cols: number,
) {
  const rowMin = Math.min(startRow, endRow);
  const rowMax = Math.max(startRow, endRow);
  const colMin = Math.min(startCol, endCol);
  const colMax = Math.max(startCol, endCol);
  const cells: number[] = [];
  for (let row = rowMin; row <= rowMax; row++) {
    for (let col = colMin; col <= colMax; col++) {
      cells.push(cellIndex(row, col, cols));
    }
  }
  return cells;
}

/**
 * 切分选区：1px 细线网格，点选或拖选格子。
 */
export function GridCropper({
  imageUrl,
  mode,
  selected,
  disabled = false,
  onSelectedChange,
}: GridCropperProps) {
  void imageUrl;
  const containerRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selected);
  useLayoutEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(null);
  const dragRef = useRef<{
    startRow: number;
    startCol: number;
    moved: boolean;
  } | null>(null);
  const [dragCells, setDragCells] = useState<number[] | null>(null);
  const rows = Math.max(1, mode.rows);
  const cols = Math.max(1, mode.cols);
  const previewSet = new Set(dragCells ?? selected);

  useEffect(() => {
    const updateSize = () => {
      if (!containerRef.current) return;
      const container = containerRef.current;
      const containerWidth = container.clientWidth;
      const containerHeight = container.clientHeight;
      if (containerWidth === 0 || containerHeight === 0) return;
      setContainerSize({ width: containerWidth, height: containerHeight });
    };

    updateSize();
    const resizeObserver = new ResizeObserver(() => {
      updateSize();
    });
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }
    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  const hitCell = (event: PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    const col = Math.min(cols - 1, Math.max(0, Math.floor(x * cols)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(y * rows)));
    return { row, col };
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const cell = hitCell(event);
    if (!cell) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { startRow: cell.row, startCol: cell.col, moved: false };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || disabled) return;
    const cell = hitCell(event);
    if (!cell) return;
    if (cell.row !== drag.startRow || cell.col !== drag.startCol) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    setDragCells(
      uniqueSorted([
        ...selectedRef.current,
        ...rectCells(drag.startRow, drag.startCol, cell.row, cell.col, cols),
      ]),
    );
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragCells(null);
    if (!drag || disabled) return;
    const current = selectedRef.current;
    const cell = hitCell(event) ?? { row: drag.startRow, col: drag.startCol };
    if (!drag.moved) {
      const index = cellIndex(drag.startRow, drag.startCol, cols);
      onSelectedChange(
        current.includes(index)
          ? current.filter((value) => value !== index)
          : uniqueSorted([...current, index]),
      );
      return;
    }
    onSelectedChange(
      uniqueSorted([
        ...current,
        ...rectCells(drag.startRow, drag.startCol, cell.row, cell.col, cols),
      ]),
    );
  };

  const width = containerSize?.width ?? 0;
  const height = containerSize?.height ?? 0;
  const cellWidth = cols > 0 ? width / cols : 0;
  const cellHeight = rows > 0 ? height / rows : 0;

  return (
    <div
      ref={containerRef}
      className={cn(
        "nodrag nopan nowheel prevent-zoom absolute inset-0 z-40 h-full w-full",
        disabled ? "pointer-events-none" : "cursor-pointer",
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={() => {
        dragRef.current = null;
        setDragCells(null);
      }}
    >
      {containerSize ? (
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full"
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
        >
          {Array.from({ length: rows * cols }).map((_, index) => {
            if (!previewSet.has(index)) return null;
            const row = Math.floor(index / cols);
            const col = index % cols;
            return (
              <rect
                key={`sel-${index}`}
                x={col * cellWidth}
                y={row * cellHeight}
                width={cellWidth}
                height={cellHeight}
                fill={SELECTED_FILL}
                stroke="#ffffff"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          <rect
            x="0.5"
            y="0.5"
            width={Math.max(0, width - 1)}
            height={Math.max(0, height - 1)}
            fill="none"
            stroke={GRID_LINE_COLOR}
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />

          {Array.from({ length: cols - 1 }).map((_, index) => {
            const x = (index + 1) * cellWidth;
            return (
              <line
                key={`v-${index}`}
                x1={x}
                y1={0}
                x2={x}
                y2={height}
                stroke={GRID_LINE_COLOR}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}

          {Array.from({ length: rows - 1 }).map((_, index) => {
            const y = (index + 1) * cellHeight;
            return (
              <line
                key={`h-${index}`}
                x1={0}
                y1={y}
                x2={width}
                y2={y}
                stroke={GRID_LINE_COLOR}
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}
