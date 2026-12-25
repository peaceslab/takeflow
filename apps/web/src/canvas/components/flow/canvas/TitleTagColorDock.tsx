"use client";

import { useTranslations } from "next-intl";

import { useEffect, useMemo, useRef, useState } from "react";
import { useNodes, type Node } from "@xyflow/react";
import {
  FileText,
  Globe,
  Image as ImageIcon,
  Music,
  Square,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { AudioWaveform } from "@canvas/components/flow/AudioWaveform";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import {
  TITLE_TAG_COLORS,
  orderTitleTagColors,
  readTitleTagColorId,
  type TitleTagColorId,
} from "@canvas/lib/flow/titleTagColor";
import { NODE_TYPES, getNodeTypeDefaultName, type NodeType } from "@canvas/lib/flow/constants";
import { parseMediaObjects } from "@canvas/lib/result-parser";
import { cn } from "@canvas/lib/utils";

const IMAGE_NODE_TYPES = new Set([
  "imageNode",
  "processedImageNode",
  "panoramaNode",
]);
const VIDEO_NODE_TYPES = new Set(["videoNode", "processedVideoNode"]);
const AUDIO_NODE_TYPES = new Set(["audioNode", "processedAudioNode"]);

type MediaKind = "image" | "video" | "audio";

function colorById(id: string) {
  return TITLE_TAG_COLORS.find((item) => item.id === id) ?? null;
}

function readTagId(raw: unknown): TitleTagColorId | null {
  return readTitleTagColorId(raw);
}

function nodeTypeLabel(
  type: string | undefined,
  groupLabel: string,
  nodeLabel: string,
): string {
  if (type && type in NODE_TYPES) return getNodeTypeDefaultName(type as NodeType);
  if (type === "groupNode") return groupLabel;
  return nodeLabel;
}

function NodeTypeGlyph({
  type,
  uploadedFileType,
}: {
  type: string | undefined;
  uploadedFileType?: string;
}) {
  const resolved =
    type === "uploadNode" && uploadedFileType === "video"
      ? "videoNode"
      : type === "uploadNode" && uploadedFileType === "audio"
        ? "audioNode"
        : type === "uploadNode" && uploadedFileType === "image"
          ? "imageNode"
          : type;
  const className = "h-4 w-4 text-white/70";
  if (resolved === "videoNode" || resolved === "processedVideoNode") {
    return <Video className={className} aria-hidden />;
  }
  if (resolved === "audioNode" || resolved === "processedAudioNode") {
    return <Music className={className} aria-hidden />;
  }
  if (resolved === "textNode" || resolved === "reversePromptNode") {
    return <FileText className={className} aria-hidden />;
  }
  if (resolved === "panoramaNode") {
    return <Globe className={className} aria-hidden />;
  }
  if (resolved === "groupNode") {
    return <Square className={className} aria-hidden />;
  }
  if (type === "uploadNode") {
    return <Upload className={className} aria-hidden />;
  }
  return <ImageIcon className={className} aria-hidden />;
}

function nodePreview(node: Node): { kind: MediaKind; url: string } | null {
  const data = node.data ?? {};
  const uploadedFileType =
    typeof data.uploadedFileType === "string" ? data.uploadedFileType : undefined;
  const url = parseMediaObjects(
    typeof data.result === "string" ? data.result : undefined,
  )[0]?.url;
  if (!url) return null;
  if (node.type === "uploadNode") {
    if (uploadedFileType === "video") return { kind: "video", url };
    if (uploadedFileType === "audio") return { kind: "audio", url };
    if (uploadedFileType === "image") return { kind: "image", url };
    return null;
  }
  if (IMAGE_NODE_TYPES.has(node.type ?? "")) return { kind: "image", url };
  if (VIDEO_NODE_TYPES.has(node.type ?? "")) return { kind: "video", url };
  if (AUDIO_NODE_TYPES.has(node.type ?? "")) return { kind: "audio", url };
  return null;
}

function PreviewThumb({ node }: { node: Node }) {
  const preview = nodePreview(node);
  const uploadedFileType =
    typeof node.data?.uploadedFileType === "string"
      ? node.data.uploadedFileType
      : undefined;
  const [broken, setBroken] = useState(false);
  if (!preview || broken) {
    return (
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white/5">
        <NodeTypeGlyph type={node.type} uploadedFileType={uploadedFileType} />
      </span>
    );
  }
  if (preview.kind === "image") {
    return (
      <img
        src={preview.url}
        alt=""
        className="h-10 w-10 shrink-0 rounded-md object-cover"
        onError={() => setBroken(true)}
      />
    );
  }
  if (preview.kind === "video") {
    return (
      <video
        src={preview.url}
        muted
        playsInline
        preload="metadata"
        className="h-10 w-10 shrink-0 rounded-md object-cover"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-white/5">
      <AudioWaveform
        src={preview.url}
        showPlayerControls={false}
        barColor="#e4e4e7"
        className="pointer-events-none"
      />
    </span>
  );
}

export function TitleTagColorDock({
  activeId,
  onActiveChange,
  onClearNodes,
  onFocusNode,
  readOnly = false,
}: {
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  onClearNodes: (nodeIds: string[]) => void;
  onFocusNode: (nodeId: string) => void;
  readOnly?: boolean;
}) {
  const t = useTranslations("flow");
  const nodes = useNodes();
  const [hovered, setHovered] = useState(false);
  const [hoveredDotId, setHoveredDotId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const order = useMemo(() => orderTitleTagColors(nodes), [nodes]);
  const visual = useMemo(() => [...order].reverse(), [order]);
  const spread = hovered || activeId != null;
  const active = activeId ? colorById(activeId) : null;
  const matched = useMemo(
    () =>
      activeId
        ? nodes.filter((node) => readTagId(node.data?.titleTagColor) === activeId)
        : [],
    [nodes, activeId],
  );

  useEffect(() => {
    if (activeId && matched.length === 0) onActiveChange(null);
  }, [activeId, matched.length, onActiveChange]);

  useEffect(() => {
    if (!hovered) return;
    const collapseIfOutside = (event: PointerEvent) => {
      const bar = barRef.current;
      const target = event.target;
      if (bar && target instanceof Node && bar.contains(target)) return;
      setHovered(false);
      setHoveredDotId(null);
    };
    document.addEventListener("pointermove", collapseIfOutside);
    return () => document.removeEventListener("pointermove", collapseIfOutside);
  }, [hovered]);

  useEffect(() => {
    if (!activeId) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root || root.contains(event.target as globalThis.Node)) return;
      onActiveChange(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onActiveChange(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeId, onActiveChange]);

  if (visual.length === 0) return null;

  const clearActiveColor = () => {
    if (!activeId || readOnly || matched.length === 0) return;
    onClearNodes(matched.map((node) => node.id));
    onActiveChange(null);
  };

  return (
    <div
      ref={rootRef}
      className="relative"
    >
      <div
        ref={barRef}
        className="flex h-10 items-center rounded-lg border border-[#ffffff0a] bg-[#202022] px-2 shadow-md"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => {
          setHovered(false);
          setHoveredDotId(null);
        }}
      >
        {visual.map((id, index) => {
          const color = colorById(id);
          if (!color) return null;
          const selected = activeId === id;
          const hot = selected || hoveredDotId === id;
          return (
            <Tooltip key={id} open={hoveredDotId === id && activeId == null}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t("tag.count", { color: t(`tagColor.${color.id}`), count: nodes.filter((node) => readTagId(node.data?.titleTagColor) === id).length })}
                  aria-pressed={selected}
                  className={cn(
                    "relative flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-[margin,background-color] duration-200 ease-out",
                    hot && "bg-white/20",
                  )}
                  style={{
                    marginLeft: index === 0 ? 0 : spread ? 4 : -18,
                    zIndex: visual.length - index,
                  }}
                  onPointerEnter={() => setHoveredDotId(id)}
                  onPointerLeave={() =>
                    setHoveredDotId((current) => (current === id ? null : current))
                  }
                  onClick={() => onActiveChange(selected ? null : id)}
                >
                  <span
                    className={cn(
                      "h-5 w-5 rounded-full",
                      !spread && "ring-2 ring-[#202022]",
                    )}
                    style={{ backgroundColor: color.color }}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="pointer-events-none">
                <p>{t(`tagColor.${color.id}`)}</p>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      {active ? (
        <div className="absolute top-full left-0 z-50 mt-3 w-72 overflow-hidden rounded-xl border border-white/10 bg-zinc-900 shadow-lg">
          <div className="flex items-center justify-between px-3 py-2.5">
            <p className="text-sm font-medium text-foreground">
              {t(`tagColor.${active.id}`)} {matched.length}
            </p>
            {readOnly ? null : (
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/5 hover:text-foreground"
                aria-label={t("tag.clear", { label: t(`tagColor.${active.id}`) })}
                onClick={clearActiveColor}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
          <ul className="max-h-80 overflow-y-auto px-2 pb-2">
            {matched.map((node) => {
              const name =
                typeof node.data?.name === "string" && node.data.name.trim()
                  ? node.data.name.trim()
                  : nodeTypeLabel(node.type, t("tag.group"), t("tag.node"));
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-left hover:bg-white/5"
                    onClick={() => onFocusNode(node.id)}
                  >
                    <PreviewThumb node={node} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm text-foreground">
                        {name}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {nodeTypeLabel(node.type, t("tag.group"), t("tag.node"))}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
