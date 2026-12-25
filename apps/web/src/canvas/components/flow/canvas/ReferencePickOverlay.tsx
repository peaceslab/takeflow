"use client";

import { useTranslations } from "next-intl";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Crosshair } from "lucide-react";
import { useReactFlow, useStore, ViewportPortal } from "@xyflow/react";
import type { InternalNodeBase } from "@xyflow/system";

import { useFlowContext } from "@canvas/contexts/FlowContext";
import { useProviders } from "@canvas/hooks/api/useProviders";
import { createFlowEdge } from "@canvas/lib/flow/edgeFactory";
import { requestDeleteIncomingEdges } from "@canvas/lib/flow/flowStructuralCommands";
import {
  idsReachableFrom,
  predecessorIdSet,
  referenceNodeLabel,
  referencePickKind,
  resolveVideoReferenceCaps,
  type ReferencePickKind,
} from "@canvas/lib/flow/referencePick";
import { toCreateEdgeCommand } from "@canvas/lib/flow/toCanvasCommands";
import { useReferencePickStore } from "@canvas/stores/referencePickStore";
import { useVideoReferenceCapsStore } from "@canvas/stores/videoReferenceCapsStore";

/**
 * 未选中节点的 z-index 是 0，选中节点是 1000。
 * 命中层夹在中间：能点到其他节点，又不会盖住当前节点伸出的操作区。
 */
const PICK_LAYER_Z_INDEX = 1;

type PickCursorTipApi = {
  show: (clientX: number, clientY: number, label: string) => void;
  hide: () => void;
};

function ReferencePickCursorTip({ apiRef }: { apiRef: RefObject<PickCursorTipApi | null> }) {
  const [tip, setTip] = useState<{ x: number; y: number; label: string } | null>(null);

  useEffect(() => {
    apiRef.current = {
      show(clientX, clientY, label) {
        setTip({ x: clientX + 14, y: clientY + 18, label });
      },
      hide() {
        setTip(null);
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  if (!tip || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="pointer-events-none fixed z-[80] max-w-64 truncate rounded-lg bg-neutral-950 px-3 py-1.5 text-sm text-white shadow-lg"
      style={{ left: tip.x, top: tip.y }}
    >
      {tip.label}
    </div>,
    document.body,
  );
}

function nodeBox(internal: InternalNodeBase): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null {
  const abs = internal.internals.positionAbsolute;
  if (!abs) return null;
  const width = internal.measured.width ?? internal.width ?? 0;
  const height = internal.measured.height ?? internal.height ?? 0;
  if (!width || !height) return null;
  return { x: abs.x, y: abs.y, width, height };
}

export function ReferencePickBanner() {
  const t = useTranslations("flow");
  const anchorNodeId = useReferencePickStore((state) => state.anchorNodeId);
  const exit = useReferencePickStore((state) => state.exit);

  useEffect(() => {
    if (!anchorNodeId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target &&
        (target.isContentEditable ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      // 模型、比例等浮层开着时，这一下 Esc 只关浮层。
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
      event.preventDefault();
      exit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [anchorNodeId, exit]);

  if (!anchorNodeId) return null;

  return (
    <div className="pointer-events-auto fixed top-5 left-1/2 z-40 flex -translate-x-1/2 items-center overflow-hidden rounded-lg bg-blue-500 text-sm text-white shadow-lg">
      <div className="flex items-center gap-2 px-3 py-1.5">
        <span>{t("pick.banner")}</span>
        <Crosshair className="size-4" />
      </div>
      <button
        type="button"
        className="border-l border-white/30 px-3 py-1.5 hover:bg-blue-600"
        onClick={exit}
      >
        {t("pick.exit")}
      </button>
    </div>
  );
}

export function ReferencePickLayer() {
  const t = useTranslations("flow");
  const anchorNodeId = useReferencePickStore((state) => state.anchorNodeId);
  const exit = useReferencePickStore((state) => state.exit);
  const nodeLookup = useStore((state) => state.nodeLookup);
  const edges = useStore((state) => state.edges);
  const { data: providers = [] } = useProviders();
  const liveVideoCaps = useVideoReferenceCapsStore((state) =>
    anchorNodeId ? state.byNodeId[anchorNodeId] : undefined,
  );
  const { deleteElements, getEdges } = useReactFlow();
  const { dispatchCommand, projectId } = useFlowContext();
  const tipApiRef = useRef<PickCursorTipApi | null>(null);
  const [cancelNodeId, setCancelNodeId] = useState<string | null>(null);
  const [cancelScopeId, setCancelScopeId] = useState(anchorNodeId);
  if (cancelScopeId !== anchorNodeId) {
    setCancelScopeId(anchorNodeId);
    setCancelNodeId(null);
  }

  const hideTip = () => tipApiRef.current?.hide();

  const showTip = (clientX: number, clientY: number, label: string) => {
    tipApiRef.current?.show(clientX, clientY, label);
  };

  useEffect(() => {
    if (!anchorNodeId) return;
    if (nodeLookup.size > 0 && !nodeLookup.has(anchorNodeId)) exit();
  }, [anchorNodeId, exit, nodeLookup]);

  const boxes = useMemo(() => {
    if (!anchorNodeId) return [];
    const anchor = nodeLookup.get(anchorNodeId)?.internals.userNode;
    if (!anchor) return [];
    const predecessors = predecessorIdSet(edges, anchorNodeId);
    const reachable = idsReachableFrom(anchorNodeId, edges);
    const videoCaps = liveVideoCaps ?? resolveVideoReferenceCaps(anchor, providers);
    const next: {
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      kind: ReferencePickKind;
      label: string;
    }[] = [];
    for (const internal of nodeLookup.values()) {
      const userNode = internal.internals.userNode;
      const box = nodeBox(internal);
      if (!box) continue;
      const kind = referencePickKind(userNode, anchor, reachable, predecessors, videoCaps);
      if (!kind) continue;
      next.push({
        ...box,
        id: userNode.id,
        kind,
        label:
          kind === "disabled" ? t("pick.disabled") : referenceNodeLabel(userNode),
      });
    }
    return next;
  }, [anchorNodeId, edges, liveVideoCaps, nodeLookup, providers, t]);

  if (!anchorNodeId) return null;

  const connect = (sourceId: string) => {
    if (!dispatchCommand) return;
    const source = nodeLookup.get(sourceId)?.internals.userNode;
    const anchor = nodeLookup.get(anchorNodeId)?.internals.userNode;
    if (!source || !anchor) return;
    const currentEdges = getEdges();
    const kind = referencePickKind(
      source,
      anchor,
      idsReachableFrom(anchorNodeId, currentEdges),
      predecessorIdSet(currentEdges, anchorNodeId),
      liveVideoCaps ?? resolveVideoReferenceCaps(anchor, providers),
    );
    if (kind !== "candidate") return;
    const edge = createFlowEdge(sourceId, anchorNodeId);
    dispatchCommand(toCreateEdgeCommand(projectId, edge, "user"));
    hideTip();
    // 点击后指针还在节点上，不会再触发 pointerenter，直接显示取消选择。
    setCancelNodeId(sourceId);
  };

  const disconnect = (sourceId: string, clientX: number, clientY: number) => {
    const currentEdges = getEdges();
    requestDeleteIncomingEdges({
      deleteElements,
      edges: currentEdges,
      sourceNodeId: sourceId,
      targetNodeId: anchorNodeId,
    });
    setCancelNodeId((current) => (current === sourceId ? null : current));

    const remaining = currentEdges.filter(
      (edge) => !(edge.source === sourceId && edge.target === anchorNodeId),
    );
    const source = nodeLookup.get(sourceId)?.internals.userNode;
    const anchor = nodeLookup.get(anchorNodeId)?.internals.userNode;
    const kind =
      source && anchor
        ? referencePickKind(
            source,
            anchor,
            idsReachableFrom(anchorNodeId, remaining),
            predecessorIdSet(remaining, anchorNodeId),
            liveVideoCaps ?? resolveVideoReferenceCaps(anchor, providers),
          )
        : null;
    if (kind === "candidate" && source) {
      showTip(clientX, clientY, t("pick.select", { label: referenceNodeLabel(source) }));
      return;
    }
    if (kind === "disabled") {
      showTip(clientX, clientY, t("pick.disabled"));
      return;
    }
    hideTip();
  };

  return (
    <>
      <ViewportPortal>
        {boxes.map((box) =>
          box.kind === "disabled" ? (
            <div
              key={box.id}
              className="nodrag nopan pointer-events-auto absolute cursor-not-allowed rounded-lg bg-black/40"
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                zIndex: PICK_LAYER_Z_INDEX,
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={(event) => {
                showTip(event.clientX, event.clientY, box.label);
              }}
              onPointerMove={(event) => {
                showTip(event.clientX, event.clientY, box.label);
              }}
              onPointerLeave={() => hideTip()}
              onClick={(event) => event.stopPropagation()}
            />
          ) : box.kind === "predecessor" ? (
            <div
              key={box.id}
              className="nodrag nopan pointer-events-auto absolute cursor-pointer rounded-lg bg-black/40"
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                zIndex: PICK_LAYER_Z_INDEX,
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={() => setCancelNodeId(box.id)}
              onPointerLeave={() => {
                setCancelNodeId((current) =>
                  current === box.id ? null : current,
                );
                hideTip();
              }}
              onClick={(event) => {
                event.stopPropagation();
                disconnect(box.id, event.clientX, event.clientY);
              }}
            >
              {cancelNodeId === box.id ? (
                <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-neutral-950 px-3 py-1.5 text-sm whitespace-nowrap text-white shadow-lg">
                  {t("pick.cancel")}
                </div>
              ) : null}
            </div>
          ) : (
            <div
              key={box.id}
              className="nodrag nopan pointer-events-auto absolute cursor-pointer"
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                zIndex: PICK_LAYER_Z_INDEX,
              }}
              onPointerDown={(event) => event.stopPropagation()}
              onPointerEnter={(event) => {
                showTip(event.clientX, event.clientY, t("pick.select", { label: box.label }));
              }}
              onPointerMove={(event) => {
                showTip(event.clientX, event.clientY, t("pick.select", { label: box.label }));
              }}
              onPointerLeave={() => hideTip()}
              onClick={(event) => {
                event.stopPropagation();
                connect(box.id);
              }}
            />
          ),
        )}
      </ViewportPortal>
      <ReferencePickCursorTip apiRef={tipApiRef} />
    </>
  );
}
