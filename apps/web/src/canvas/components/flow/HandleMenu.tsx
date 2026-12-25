"use client";

import { useTranslations } from "next-intl";
import { FileText, Image, Video, Upload, Music, Globe } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent } from "@canvas/components/ui/popover";
import type { NodeType } from "@canvas/lib/flow/constants";

interface HandleMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  screenPosition: { x: number; y: number };
  options: NodeType[];
  onSelect: (nodeType: NodeType) => void;
}

// 使用 Partial<Record>：未配置的节点类型在菜单中会被跳过
// 图标区与「添加节点」弹窗（NodeMenuPopover）一致：bg-muted + w-5 h-5，图标不设语义色
const optionConfig: Partial<Record<
  NodeType,
  { labelKey: string; descriptionKey: string; icon: React.ReactNode }
>> = {
  textNode: {
    labelKey: "handle.text",
    descriptionKey: "handle.textBody",
    icon: <FileText className="w-5 h-5" />,
  },
  imageNode: {
    labelKey: "handle.image",
    descriptionKey: "handle.imageBody",
    icon: (
      // eslint-disable-next-line jsx-a11y/alt-text -- lucide 图标组件名叫 Image
      <Image className="w-5 h-5" aria-hidden />
    ),
  },
  videoNode: {
    labelKey: "handle.video",
    descriptionKey: "handle.videoBody",
    icon: <Video className="w-5 h-5" />,
  },
  uploadNode: {
    labelKey: "handle.upload",
    descriptionKey: "handle.uploadBody",
    icon: <Upload className="w-5 h-5" />,
  },
  audioNode: {
    labelKey: "handle.audio",
    descriptionKey: "handle.audioBody",
    icon: <Music className="w-5 h-5" />,
  },
  panoramaNode: {
    labelKey: "nodeType.panorama",
    descriptionKey: "handle.panoramaBody",
    icon: <Globe className="w-5 h-5" />,
  },
};

export function HandleMenu({
  open,
  onOpenChange,
  screenPosition,
  options,
  onSelect,
}: HandleMenuProps) {
  const t = useTranslations("flow");
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <div
          style={{
            position: "fixed",
            left: screenPosition.x,
            top: screenPosition.y,
            width: 1,
            height: 1,
            pointerEvents: "none",
            opacity: 0,
          }}
        />
      </PopoverTrigger>
      <PopoverContent
        className="w-auto p-0 border-border/50 bg-background/95 backdrop-blur-sm duration-200"
        side="right"
        align="start"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="p-1 min-w-[200px]">
          {options.map((option) => {
            const config = optionConfig[option];
            // 如果配置不存在，跳过（运行时过滤不支持的节点类型）
            if (!config) return null;
            return (
              <button
                key={option}
                onClick={() => onSelect(option)}
                className="w-full px-4 py-3 flex items-center gap-3 cursor-pointer hover:bg-accent rounded-md transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                  {config.icon}
                </div>
                <div className="flex-1 min-w-0 text-left">
                  <div className="text-sm font-medium">{t(config.labelKey)}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(config.descriptionKey)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
