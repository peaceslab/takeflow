"use client";

import { PopoverContent } from "@canvas/components/ui/popover";
import { GenerationHistoryBrowser } from "@canvas/components/history/GenerationHistoryBrowser";
import { PANEL_WIDTH_CLASSNAME } from "@canvas/components/flow/canvas/panel.constants";
import { cn } from "@canvas/lib/utils";

/** 详情弹窗挂在 body 上；点它会被 Popover 当成外部点击而关掉面板。 */
function keepOpenForNestedDialog(event: {
  preventDefault: () => void;
  target?: EventTarget | null;
  detail?: { originalEvent?: Event };
}) {
  const node = (event.detail?.originalEvent?.target ?? event.target) as HTMLElement | null;
  if (node?.closest?.('[role="dialog"], [role="alertdialog"], [data-radix-dialog-overlay]')) {
    event.preventDefault();
  }
}

export function GenerationHistoryPanel({
  projectId,
  onClose,
}: {
  projectId?: string;
  onClose: () => void;
}) {
  return (
    <PopoverContent
      side="bottom"
      align="start"
      sideOffset={8}
      className={cn(
        "flex max-h-[80vh] flex-col border-none bg-transparent p-0 shadow-none outline-none",
        PANEL_WIDTH_CLASSNAME,
      )}
      onOpenAutoFocus={(event) => event.preventDefault()}
      onPointerDownOutside={keepOpenForNestedDialog}
      onFocusOutside={keepOpenForNestedDialog}
      onInteractOutside={keepOpenForNestedDialog}
    >
      <GenerationHistoryBrowser
        variant="drag"
        currentProjectId={projectId && projectId !== "new" ? projectId : undefined}
        onClose={onClose}
      />
    </PopoverContent>
  );
}
