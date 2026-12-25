"use client";

import { useTranslations } from "next-intl";

import { CircleHelp, X } from "lucide-react";
import Image from "next/image";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@canvas/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@canvas/components/ui/tooltip";
import { useState, useMemo, useCallback } from "react";
import { TrackpadIcon } from "@canvas/components/icons";
import { cn } from "@canvas/lib/utils";

const KEY_MAP: Record<string, string> = {
  Space: "Space",
  Control: "Ctrl",
  Meta: "⌘",
  Shift: "⇧",
  Alt: "⌥",
  Backspace: "⌫",
  Delete: "⌫",
  Enter: "↵",
  Escape: "Esc",
  "0": "0",
  Z: "Z",
  C: "C",
  V: "V",
  "+": "+",
  "-": "-",
};

const IMAGE_PATHS = {
  ZOOM: "/images/zoom.gif",
  DOUBLE_CLICK: "/images/double-click.gif",
} as const;

const KeyBadge = ({ children }: { children: React.ReactNode }) => {
  return (
    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-muted px-1.5 text-[11px] font-medium text-foreground">
      {children}
    </span>
  );
};

const KeyCombo = ({ keys }: { keys: React.ReactNode[] }) => {
  return (
    <div className="flex items-center gap-0.5">
      {keys.map((key, index) => (
        <div key={index} className="flex items-center gap-0.5">
          {index > 0 && <span className="text-[11px] text-muted-foreground">+</span>}
          {typeof key === "string" ? <KeyBadge>{key}</KeyBadge> : key}
        </div>
      ))}
    </div>
  );
};

interface ShortcutRowProps {
  label: string;
  keyboard?: React.ReactNode;
  trackpadIcon?: React.ReactNode;
  disabled?: boolean;
}

const ShortcutRow = ({
  label,
  keyboard,
  trackpadIcon,
  disabled = false,
}: ShortcutRowProps) => {
  return (
    <div
      className={cn(
        "flex items-center justify-between py-1",
        disabled && "opacity-40",
      )}
    >
      <span className="text-xs text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        {keyboard && <div className="flex items-center gap-1">{keyboard}</div>}
        {trackpadIcon && (
          <div className="relative flex h-5 w-5 items-center justify-center">
            {trackpadIcon}
          </div>
        )}
      </div>
    </div>
  );
};

export function FlowKeyboardHelp({
  canUndo = false,
  canRedo = false,
}: {
  canUndo?: boolean;
  canRedo?: boolean;
}) {
  const t = useTranslations("flow");
  const [open, setOpen] = useState(false);

  const isMac = useMemo(() => {
    if (typeof window === "undefined") return false;
    return (
      /Mac|iPhone|iPad|iPod/.test(navigator.platform) ||
      /Mac/.test(navigator.userAgent)
    );
  }, []);

  const formatKey = useCallback(
    (key: string): string => {
      if (key === "Meta") {
        return isMac ? "⌘" : "Ctrl";
      }
      if (key === "Control") {
        return isMac ? "⌘" : "Ctrl";
      }
      if (key === "Backspace" || key === "Delete") {
        return isMac ? "⌫" : "Backspace";
      }
      if (key === "Shift") {
        return isMac ? "⇧" : "Shift";
      }
      return KEY_MAP[key] || key;
    },
    [isMac],
  );

  const createKeyCombo = useCallback(
    (keys: string[]) => {
      return (
        <KeyCombo
          keys={keys.map((key, index) => (
            <KeyBadge key={index}>{formatKey(key)}</KeyBadge>
          ))}
        />
      );
    },
    [formatKey],
  );

  const zoomShortcuts = useMemo(() => {
    const primaryKey = isMac ? "Meta" : "Control";
    const primaryKeyDisplay = formatKey(primaryKey);
    return {
      zoomIn: createKeyCombo([primaryKey, "+"]),
      zoomOut: createKeyCombo([primaryKey, "-"]),
      keyboardWithTrackpad: (
        <KeyCombo
          keys={[
            <KeyBadge key="cmd">{primaryKeyDisplay}</KeyBadge>,
            <TrackpadIcon key="trackpad" className="h-5 w-5 p-0.5" />,
          ]}
        />
      ),
    };
  }, [isMac, createKeyCombo, formatKey]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/10 hover:text-zinc-100"
              aria-label={t("kbd.help")}
            >
              <CircleHelp className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p>{t("kbd.help")}</p>
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="top"
        align="start"
        className="relative w-[400px] rounded-xl border border-white/10 bg-[#242424] p-0 shadow-xl"
        sideOffset={8}
      >
        <button
          onClick={() => setOpen(false)}
          className="absolute top-2.5 right-2.5 flex h-5 w-5 items-center justify-center rounded-md transition-colors hover:bg-muted"
          aria-label={t("close")}
        >
          <X className="h-3.5 w-3.5 text-muted-foreground" />
        </button>

        <div className="px-4 py-3.5">
          <div className="flex gap-5">
            <div className="flex-1 space-y-3.5">
              <div>
                <h3 className="mb-1.5 text-xs font-medium text-zinc-200">
                  {t("kbd.zoom")}
                </h3>
                <div>
                  <ShortcutRow
                    label={t("kbd.zoomIn")}
                    keyboard={zoomShortcuts.zoomIn}
                  />
                  <ShortcutRow
                    label={t("kbd.zoomOut")}
                    keyboard={zoomShortcuts.zoomOut}
                  />
                  <ShortcutRow
                    label={t("kbd.keyboard")}
                    keyboard={zoomShortcuts.keyboardWithTrackpad}
                  />
                  <ShortcutRow
                    label={t("kbd.trackpad")}
                    trackpadIcon={
                      <Image
                        src={IMAGE_PATHS.ZOOM}
                        alt={t("kbd.trackpad")}
                        width={20}
                        height={20}
                        className="object-contain"
                        unoptimized
                      />
                    }
                  />
                </div>
              </div>

              <div>
                <h3 className="mb-1.5 text-xs font-medium text-zinc-200">{t("kbd.pan")}</h3>
                <div>
                  <ShortcutRow
                    label={t("kbd.keyboard")}
                    keyboard={
                      <KeyCombo
                        keys={[
                          <KeyBadge key="space">
                            {formatKey("Space")}
                          </KeyBadge>,
                          <TrackpadIcon
                            key="trackpad"
                            className="h-5 w-5 p-0.5"
                          />,
                        ]}
                      />
                    }
                  />
                  <ShortcutRow
                    label={t("kbd.trackpad")}
                    trackpadIcon={
                      <Image
                        src={IMAGE_PATHS.DOUBLE_CLICK}
                        alt={t("kbd.trackpad")}
                        width={20}
                        height={20}
                        className="object-contain"
                        unoptimized
                      />
                    }
                  />
                </div>
              </div>
            </div>

            <div className="flex-1">
              <h3 className="mb-1.5 text-xs font-medium text-zinc-200">{t("kbd.other")}</h3>
              <div>
                <ShortcutRow
                  label={t("kbd.delete")}
                  keyboard={<KeyBadge>{formatKey("Backspace")}</KeyBadge>}
                />
                <ShortcutRow
                  label={t("kbd.undo")}
                  keyboard={createKeyCombo([isMac ? "Meta" : "Control", "Z"])}
                  disabled={!canUndo}
                />
                <ShortcutRow
                  label={t("kbd.redo")}
                  keyboard={createKeyCombo([
                    "Shift",
                    isMac ? "Meta" : "Control",
                    "Z",
                  ])}
                  disabled={!canRedo}
                />
                <ShortcutRow
                  label={t("kbd.copy")}
                  keyboard={createKeyCombo([isMac ? "Meta" : "Control", "C"])}
                />
                <ShortcutRow
                  label={t("kbd.paste")}
                  keyboard={createKeyCombo([isMac ? "Meta" : "Control", "V"])}
                />
              </div>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
